import { useEffect, useState } from 'react';
import type { UiLangCode } from '../lib/types';
import {
  disableAppLock,
  enableAppLock,
  isValidPasscode,
  loadAppLock,
  updateAppLockOptions,
  verifyPasscode,
  type AppLockConfig,
} from '../lib/applock';
import { checkBiometricAvailable, tryBiometricUnlock } from '../lib/native';
import { tv11 } from '../lib/v11-copy';
import { IconLock } from './Icons';
import { useT } from '../lib/i18n';

export function LockScreen({
  config,
  userLanguage,
  onUnlock, onReset,
}: {
  config: AppLockConfig;
  userLanguage: UiLangCode;
  onUnlock: () => void; onReset: () => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [bioAvail, setBioAvail] = useState('none');
  const [retryAt, setRetryAt] = useState(config.retryAt ?? 0);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!retryAt) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 250);
    const timer = setTimeout(() => setRetryAt(0), Math.max(0, retryAt - Date.now()));
    return () => { clearTimeout(timer); clearInterval(tick); };
  }, [retryAt]);

  useEffect(() => {
    let active = true;
    checkBiometricAvailable().then((res) => {
      if (!active) return;
      setBioAvail(res.available ? res.biometryType : 'none');
      if (res.available && config.biometrics) {
        tryBiometricUnlock(tv11(userLanguage, 'lock_screen_title')).then((ok) => {
          if (active && ok) onUnlock();
        });
      }
    });
    return () => { active = false; };
  }, [config.biometrics, userLanguage, onUnlock]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || retryAt || config.unreadable) return;
    setBusy(true);
    const ok = await verifyPasscode(code).catch(() => null);
    setBusy(false);
    if (ok === null) { setErr('Cannot access privacy lock storage.'); return; }
    setRetryAt(loadAppLock().retryAt ?? 0);
    if (ok) {
      setCode('');
      setErr(null);
      onUnlock();
    } else {
      setErr(tv11(userLanguage, 'lock_wrong'));
      setCode('');
    }
  };

  return (
    <div className="lock-overlay" role="dialog" aria-modal="true" data-testid="lock-screen" onKeyDown={e => {
      if (e.key !== 'Tab') return;
      const controls = [...e.currentTarget.querySelectorAll<HTMLElement>('input:enabled, button:enabled')];
      e.preventDefault();
      controls[(controls.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
    }}>
      <form className="lock-card" onSubmit={submit}>
        <div className="lock-ic" aria-hidden><IconLock size={28} /></div>
        <h2>{tv11(userLanguage, 'lock_screen_title')}</h2>
        <p className="small muted">{tv11(userLanguage, 'lock_screen_sub', { n: config.digits })}</p>
        <input
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={config.digits}
          autoComplete="off"
          className="lock-input"
          value={code}
          onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, config.digits)); setErr(null); }}
          placeholder={'•'.repeat(config.digits)}
          aria-label={tv11(userLanguage, 'lock_screen_title')}
          data-testid="lock-code-input"
          autoFocus
        />
        {config.unreadable && <p role="alert">Cannot read privacy lock. Retry after checking storage or reset this device’s LetterScan data.</p>}
        {!!retryAt && <p role="status" data-testid="lock-wait">{tv11(userLanguage, 'lock_wait', { n: Math.max(1, Math.ceil((retryAt - now) / 1000)) })}</p>}
        {err && <div className="alert error small" role="alert" data-testid="lock-error">{err}</div>}
        <button type="submit" className="btn primary" disabled={config.unreadable || busy || !!retryAt || code.length !== config.digits} data-testid="lock-unlock-btn">
          {tv11(userLanguage, 'lock_unlock')}
        </button>
        {bioAvail !== 'none' && config.biometrics && (
          <button
            type="button"
            className="btn ghost small"
            onClick={async () => {
              if (await tryBiometricUnlock(tv11(userLanguage, 'lock_screen_title'))) onUnlock();
            }}
            data-testid="lock-faceid-btn"
          >
            {bioAvail === 'touchId' ? 'Touch ID' : 'Face ID'}
          </button>
        )}
        <button type="button" className="btn ghost small" disabled={busy} data-testid="forgot-pin" onClick={async () => {
          if (!confirm(tv11(userLanguage, 'reset_confirm'))) return;
          setBusy(true);
          try { await onReset(); } catch { setErr('Reset failed. Check storage and retry.'); setBusy(false); }
        }}>{tv11(userLanguage, 'reset_pin')}</button>
      </form>
    </div>
  );
}

export function PrivacyLockPanel({
  userLanguage,
  cfg, onLockChange,
  onLockNow,
}: {
  userLanguage: UiLangCode;
  cfg: AppLockConfig; onLockChange: (cfg: AppLockConfig) => void;
  onLockNow: () => void;
}) {
  const t = useT();
  const storageError = () => setErr('Cannot update privacy lock. Check device storage.');
  const update = (patch: Parameters<typeof updateAppLockOptions>[0]) => {
    try { onLockChange(updateAppLockOptions(patch)); setErr(null); } catch { storageError(); }
  };
  const [mode, setMode] = useState<'idle' | 'setup' | 'disable'>('idle');
  const [digits, setDigits] = useState<4 | 6>(4);
  const [pin1, setPin1] = useState('');
  const [pin2, setPin2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [bioInfo, setBioInfo] = useState<{ available: boolean; biometryType: string }>({ available: false, biometryType: 'none' });

  useEffect(() => {
    checkBiometricAvailable().then(setBioInfo).catch(() => {});
  }, []);

  const finishSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidPasscode(pin1, digits)) {
      setErr(tv11(userLanguage, 'lock_setup_short', { n: digits }));
      return;
    }
    if (pin1 !== pin2) {
      setErr(tv11(userLanguage, 'lock_mismatch'));
      return;
    }
    const next = await enableAppLock(pin1, { biometrics: false, lockOnBackground: true }).catch(() => null);
    if (!next) return storageError();
    onLockChange(next);
    setMode('idle');
    setPin1('');
    setPin2('');
    setErr(null);
  };

  const finishDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await verifyPasscode(pin1).catch(() => null);
    if (ok === null) return storageError();
    if (!ok) {
      setErr(tv11(userLanguage, 'lock_wrong'));
      return;
    }
    try { onLockChange(disableAppLock()); } catch { return storageError(); }
    setMode('idle');
    setPin1('');
    setErr(null);
  };

  return (
    <section className="panel" data-testid="applock-panel">
      <div className="panel-head">
        <span className="panel-ic" aria-hidden><IconLock /></span>
        <div className="panel-title">{tv11(userLanguage, 'lock_title')}</div>
      </div>
      <p className="small muted">{tv11(userLanguage, 'lock_sub')}</p>

      {!cfg.enabled && mode === 'idle' && (
        <button className="btn small secondary" onClick={() => { setMode('setup'); setErr(null); }} data-testid="applock-setup-btn">
          {tv11(userLanguage, 'lock_enable')}
        </button>
      )}

      {mode === 'setup' && (
        <form className="v11-form" onSubmit={finishSetup} data-testid="applock-setup-form">
          <div className="chip-row" style={{ marginBottom: 8 }}>
            <button type="button" className={`pill-btn ${digits === 4 ? 'active' : ''}`} onClick={() => { setDigits(4); setPin1(''); setPin2(''); }}>
              {tv11(userLanguage, 'lock_digits_4')}
            </button>
            <button type="button" className={`pill-btn ${digits === 6 ? 'active' : ''}`} onClick={() => { setDigits(6); setPin1(''); setPin2(''); }}>
              {tv11(userLanguage, 'lock_digits_6')}
            </button>
          </div>
          <label className="v11-field">
            <span className="small muted">{tv11(userLanguage, 'lock_enter_new')}</span>
            <input type="password" inputMode="numeric" maxLength={digits} value={pin1} onChange={(e) => setPin1(e.target.value.replace(/\D/g, '').slice(0, digits))} data-testid="applock-pin1" />
          </label>
          <label className="v11-field" style={{ marginTop: 8 }}>
            <span className="small muted">{tv11(userLanguage, 'lock_confirm_new')}</span>
            <input type="password" inputMode="numeric" maxLength={digits} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, digits))} data-testid="applock-pin2" />
          </label>
          {err && <div className="alert error small" role="alert" style={{ marginTop: 8 }}>{err}</div>}
          <div className="row-btns" style={{ marginTop: 10 }}>
            <button type="submit" className="btn small primary" data-testid="applock-save-btn">{tv11(userLanguage, 'lock_save_passcode')}</button>
            <button type="button" className="btn small ghost" onClick={() => { setMode('idle'); setPin1(''); setPin2(''); setErr(null); }}>{t('cancel')}</button>
          </div>
        </form>
      )}

      {cfg.enabled && mode === 'idle' && (
        <div className="applock-controls" data-testid="applock-enabled">
          <label className="toggle-row small">
            <input
              type="checkbox"
              checked={cfg.lockOnBackground}
              onChange={e => update({ lockOnBackground: e.target.checked })}
            />
            <span>{tv11(userLanguage, 'lock_bg')}</span>
          </label>
          {err && <p role="alert">{err}</p>}
          {bioInfo.available && <label className="toggle-row small" style={{ marginTop: 6 }}>
            <input
              type="checkbox"
              checked={cfg.biometrics}
              onChange={e => update({ biometrics: e.target.checked })}
              data-testid="applock-bio-toggle"
            />
            <span>{bioInfo.biometryType === 'touchId' ? 'Touch ID' : 'Face ID'}</span>
          </label>}
          <div className="row-btns" style={{ marginTop: 10 }}>
            <button className="btn small secondary" onClick={onLockNow} data-testid="applock-now-btn">{tv11(userLanguage, 'lock_now')}</button>
            <button className="btn small ghost" onClick={() => { setMode('disable'); setPin1(''); setErr(null); }} data-testid="applock-disable-btn">{tv11(userLanguage, 'lock_disable')}</button>
          </div>
        </div>
      )}

      {mode === 'disable' && (
        <form className="v11-form" onSubmit={finishDisable} data-testid="applock-disable-form">
          <label className="v11-field">
            <span className="small muted">{tv11(userLanguage, 'lock_enter_current')}</span>
            <input type="password" inputMode="numeric" maxLength={cfg.digits} value={pin1} onChange={(e) => setPin1(e.target.value.replace(/\D/g, '').slice(0, cfg.digits))} data-testid="applock-current-pin" />
          </label>
          {err && <div className="alert error small" role="alert" style={{ marginTop: 8 }}>{err}</div>}
          <div className="row-btns" style={{ marginTop: 10 }}>
            <button type="submit" className="btn small danger" data-testid="applock-confirm-disable">{tv11(userLanguage, 'lock_disable')}</button>
            <button type="button" className="btn small ghost" onClick={() => { setMode('idle'); setPin1(''); setErr(null); }}>{t('cancel')}</button>
          </div>
        </form>
      )}
    </section>
  );
}
