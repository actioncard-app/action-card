import { useUpdateBlocker, duringWrite } from '../lib/update';
import { loadRenewals, saveRenewals, allowedStages, type RenewalItem } from '../lib/renewals';
import { coreLimited } from '../lib/limits';
import { isNative, hasDeferredReminders, scheduleDeadlineReminders, scheduleFollowUpReminder, scheduleRenewalReminders } from '../lib/native';
import { isCardDone } from '../lib/saved';
import { tv11 } from '../lib/v11-copy';
import { formatDate, formatDateShort } from '../lib/templates';
// Pro extras around saved cards: backup export (Pro), restore (always free) and the all-cards PDF (Pro).
import { useRef, useState } from 'react';
import { useT, useLang } from '../lib/i18n';
import { loadSettings, type Settings } from '../lib/settings';
import type { SavedCard } from '../lib/types';
import { listCards, addRestoredCards } from '../lib/db';
import { BackupParseError, exportMessage, exportBackup, mergeSettings, newCards, newRenewals, parseBackup, type BackupFile } from '../lib/backup';
import { Paywall, usePro } from './ProPanel';
import { PRO_ENABLED } from '../lib/pro';
import { IconDownload, IconStar } from './Icons';

/** "All cards as one PDF" (Pro). Without Pro the button opens the paywall. */
export function BundleButton(props: { cards: SavedCard[]; selected?: SavedCard[] }) {
  return PRO_ENABLED ? <BundleButtonInner {...props} /> : null; // build flag: Pro hidden (see src/lib/pro.ts)
}

function BundleButtonInner({ cards, selected }: { cards: SavedCard[]; selected?: SavedCard[] }) {
  const t = useT();
  const ul = useLang();
  const { owned } = usePro();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const list = selected ?? cards;
  let renewals: RenewalItem[] | null;
  try { renewals = selected ? [] : loadRenewals(); } catch { renewals = null; }
  const go = async () => {
    if (!owned) { setOpen(true); return; }
    setMsg(null);
    const { exportBundlePdf } = await import('../lib/pdf');
    if (!renewals) return setMsg(t('renewal_read_error'));
    const result = await exportBundlePdf(list, ul, renewals);
    setMsg(exportMessage(result, t('bundle_done', { n: list.length }), t));
  };
  return (
    <>
      <button className="btn secondary small" onClick={() => go().catch(() => setMsg(tv11(ul, 'storage_error')))} disabled={!list.length && !renewals?.length} data-testid="bundle-btn">
        {owned ? <IconDownload size={18} /> : <IconStar size={18} />} {t('bundle_selected', { n: list.length })}{!!renewals?.length && ' + ' + renewals.length + ' ' + tv11(ul, 'renewals_title')}
        {!owned && <span className="pill pro-pill">Pro</span>}
      </button>
      {msg && <p className="small muted" role="status" data-testid="bundle-msg">{msg}</p>}
      {open && <Paywall onClose={() => setOpen(false)} />}
    </>
  );
}

/** "Back up all cards" (Pro). Without Pro the button opens the paywall. */
export function BackupButton() {
  return PRO_ENABLED ? <BackupButtonInner /> : null; // build flag: Pro hidden (see src/lib/pro.ts)
}

function BackupButtonInner() {
  const t = useT();
  const ul = useLang();
  const { owned } = usePro();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const go = async () => {
    if (!owned) { setOpen(true); return; }
    setMsg(null);
    const cards = await listCards();
    const result = await exportBackup(cards, loadSettings());
    setMsg(exportMessage(result, t('backup_done', { n: cards.length }), t));
  };
  return (
    <>
      <button className="btn secondary small" onClick={() => go().catch(() => setMsg(tv11(ul, 'storage_error')))} data-testid="backup-btn">
        {owned ? <IconDownload size={18} /> : <IconStar size={18} />} {t('backup_export')}
        {!owned && <span className="pill pro-pill">Pro</span>}
      </button>
      {msg && <p className="small muted" role="status" data-testid="backup-msg">{msg}</p>}
      {open && <Paywall onClose={() => setOpen(false)} />}
    </>
  );
}

/** Restore: always free. Shows what the file holds, adds only cards that are not here yet, never deletes. */
export function RestoreBox({ settings, onChange, onRestored }: { settings: Settings; onChange: (s: Settings) => void; onRestored?: () => void }) {
  const t = useT();
  const ul = useLang();
  const { owned } = usePro();
  const [renewals, setRenewals] = useState<RenewalItem[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<BackupFile | null>(null);
  useUpdateBlocker(busy || !!file);
  const [fresh, setFresh] = useState<SavedCard[]>([]);
  const [withSettings, setWithSettings] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const pick = async (f: File | undefined) => {
    setFile(null); setMsg(null);
    if (!f || busy) return;
    setBusy(true);
    try {
      const b = parseBackup(await f.text());
      const have = (await listCards()).map((c) => c.id);
      setRenewals(newRenewals(b, loadRenewals()));
      setFile(b); setFresh(newCards(b, have));
    } catch (e) {
      setMsg({ text: t(e instanceof BackupParseError ? e.code : 'err_backup_json'), err: true });
    } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  const apply = async () => {
    if (!file || busy) return;
    setBusy(true);
    try {
      const cards = newCards(file, (await listCards()).map(c => c.id));
      const existing = loadRenewals();
      const added = newRenewals(file, existing);
      if (added.length) saveRenewals([...existing, ...added]);
      try { await addRestoredCards(cards); }
      catch (error) {
        // The card transaction rolled back. Undo only this import's renewals.
        if (added.length) {
          const ids = new Set(added.map(r => r.id));
          saveRenewals(loadRenewals().filter(r => !ids.has(r.id)));
        }
        throw error;
      }
      if (withSettings) onChange(mergeSettings(settings, file));
      const alerts: Promise<number>[] = [];
      for (const { card } of cards) {
        if (isCardDone(card)) continue;
        const reminder = card.deadlineReminder;
        if (reminder && reminder.iso === card.deadline.value) {
          alerts.push(scheduleDeadlineReminders(card, card.title || 'LetterScan',
            t('rem_soon', { date: formatDate(reminder.iso, card.userLanguage) }), t('rem_today'),
            coreLimited(owned) ? [3, 0] : reminder.days));
        }
        if (card.followUpIso) alerts.push(scheduleFollowUpReminder(card.id, card.followUpIso,
          card.title || 'LetterScan', tv11(ul, 'followup_set', { date: formatDateShort(card.followUpIso, ul) })));
      }
      for (const r of added) {
        const days = allowedStages(r.reminderDays, coreLimited(owned));
        if (r.status === 'active' && days.length) alerts.push(scheduleRenewalReminders(r.id, r.actByDate, days, r.title,
          () => tv11(ul, 'renewal_actby') + ' ' + formatDateShort(r.actByDate, ul)));
      }
      const counts = await Promise.all(alerts.map(a => a.catch(() => 0)));
      const summary = cards.length || added.length ? t('restore_done', { n: cards.length }) : t('restore_nothing_new');
      setMsg({ text: [summary, tv11(ul, 'renewals_title') + ' + ' + added.length,
        counts.includes(0) && !hasDeferredReminders() ? (isNative() ? t('rem_none') : tv11(ul, 'web_reminder')) : ''].join(' ') });
      setFile(null); setFresh([]); onRestored?.();
    } catch { setMsg({ text: t('restore_incomplete'), err: true }); }
    finally { setBusy(false); }
  };
  return (
    <div className="restore" data-testid="restore-box">
      <button className="btn ghost small" disabled={busy} onClick={() => input.current?.click()} data-testid="restore-btn">{t('restore_btn')}</button>
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => pick(e.target.files?.[0])} data-testid="restore-input" />
      <p className="small muted">{t('restore_help')}</p>
      {file && (
        <div className="restore-preview" data-testid="restore-preview">
          <p className="small" data-testid="restore-found">{t('restore_found', { n: file.cards.length, m: fresh.length })} · {tv11(ul, 'renewals_title')} +{renewals.length}</p>
          <label className="switch small"><input type="checkbox" checked={withSettings} onChange={(e) => setWithSettings(e.target.checked)} data-testid="restore-settings" /><span>{t('restore_settings_too')}</span></label>
          <div className="row-btns">
            <button className="btn small primary" disabled={busy} onClick={() => duringWrite(apply)} data-testid="restore-apply">{fresh.length ? t('restore_add', { n: fresh.length }) : t('restore_btn')}</button>
            <button className="btn small ghost" disabled={busy} onClick={() => { setFile(null); setFresh([]); }}>{t('cancel')}</button>
          </div>
        </div>
      )}
      {msg && <p className={`small ${msg.err ? 'warn-text' : 'muted'}`} role={msg.err ? 'alert' : 'status'} data-testid={msg.err ? 'restore-error' : 'restore-msg'}>{msg.text}</p>}
    </div>
  );
}
