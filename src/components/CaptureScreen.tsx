import type { Settings } from '../lib/settings';
import { LANGS, LANG_NAMES, EXTRA_LANGS, UI_LANG_NAMES, type ReadLang } from '../lib/types';
import { useEffect, useRef, useState } from 'react';
import { IconCamera, IconImage, IconShield, IconDoc, IconSpark, IconCheck } from './Icons';
import { introSeen, makeSampleFile, setIntroSeen } from '../lib/sample';
import { useT, useLang } from '../lib/i18n';
import { isNative, nativePhoto } from '../lib/native';
import { cameraErrorText } from '../lib/scan-errors';
import { coreLimited, FREE_SCANS, resetDate, scansLeft } from '../lib/limits';
import { usePro } from './ProPanel';

interface Props { settings: Settings; onSettings: (s: Settings) => void; onFile: (f: File, sample?: boolean) => void; error: string | null; onLimit?: () => void }

export default function CaptureScreen({ settings, onSettings, onFile, error, onLimit }: Props) {
  const t = useT();
  const ul = useLang();
  const { owned } = usePro();
  const limited = coreLimited(owned);
  const left = limited ? scansLeft() : null;
  const reset = limited ? resetDate() : null;
  const resetTxt = reset ? reset.toLocaleDateString(ul, { day: 'numeric', month: 'long' }) : '';
  const cameraInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  // Ignore double taps and enforce the scan limit before opening either picker.
  const lastOpen = useRef(0);
  // an error (unreadable file, picture that won't open) is shown right under the buttons and scrolled into view
  const [sampleErr, setSampleErr] = useState<string | null>(null);
  const errRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error || sampleErr) errRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [error, sampleErr]);
  const openPicker = (camera: boolean) => {
    if (left === 0) { onLimit?.(); return; }
    const now = Date.now();
    if (now - lastOpen.current < 1200) return;
    lastOpen.current = now;
    if (camera && isNative()) {
      nativePhoto('camera').then(f => { if (f) onFile(f); }).catch(err => setSampleErr(cameraErrorText(err, t)));
    } else {
      (camera ? cameraInput : uploadInput).current?.click();
    }
  };
  const [intro, setIntro] = useState(() => !introSeen());
  const close = () => { setIntroSeen(true); setIntro(false); };
  const trySample = async () => {
    setSampleErr(null);
    try { const f = await makeSampleFile(); close(); onFile(f, true); } catch (e) { setSampleErr(t('sample_err', { msg: (e as Error)?.message ?? String(e) })); }
  };
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) onFile(f);
  };
  return (
    <div className="capture screen">
      <p className="eyebrow">{t('eyebrow')}</p>
      <h1>{t('headline')}</h1>
      <p className="tagline" data-testid="tagline">{t('tagline')}</p>
      <p className="lead">{t('lead')}</p>

      {intro && (
        <section className="intro" data-testid="intro" aria-labelledby="intro-title">
          <h2 id="intro-title" className="intro-title">{t('intro_title')}</h2>
          <ol className="intro-steps">
            <li><span className="intro-ic" aria-hidden><IconCamera size={18} /></span>{t('intro_1')}</li>
            <li><span className="intro-ic" aria-hidden><IconSpark size={18} /></span>{t('intro_2')}</li>
            <li><span className="intro-ic" aria-hidden><IconCheck size={18} /></span>{t('intro_3')}</li>
          </ol>
          <div className="intro-actions">
            <button className="btn secondary" onClick={trySample} data-testid="try-sample"><IconDoc size={18} /> {t('try_sample')}</button>
            <button className="btn ghost" onClick={close} data-testid="intro-close">{t('got_it')}</button>
          </div>
          <p className="small muted">{t('sample_hint')}</p>
          {sampleErr && <div className="alert error" role="alert">{sampleErr}</div>}
        </section>
      )}

      {/* free scans left, shown BEFORE a scan (above the buttons); at 0 the reason and the Pro option are shown here,
          and the buttons open the paywall instead of the camera or picker */}
      {left !== null && left > 0 && <p className="small scans-left" role="status" data-testid="scans-left" data-left={left}>{t('core_scans_left', { n: left, m: FREE_SCANS })}{reset && <> · <span data-testid="scans-reset">{t('core_resets', { date: resetTxt })}</span></>}</p>}
      {left === 0 && (
        <div className="alert info scans-none" role="status" data-testid="scans-left" data-left={0}>
          <strong>{t('core_scans_left', { n: 0, m: FREE_SCANS })}{reset && <> · <span data-testid="scans-reset">{t('core_resets', { date: resetTxt })}</span></>}</strong>
          <p className="small" data-testid="scans-none-body">{t('core_limit_body', { m: FREE_SCANS, date: resetTxt })}</p>
          <button className="btn primary block" onClick={() => onLimit?.()} data-testid="scans-left-pro">{t('pro_open')}</button>
        </div>
      )}

      <div className="capture-actions">
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" onChange={pick} hidden />
        <button type="button" className="btn primary big" data-testid="camera-btn" onClick={() => openPicker(true)}>
          <span className="btn-ic" aria-hidden><IconCamera size={26} /></span>
          <span className="btn-txt"><span>{t('take_photo')}</span><small>{t('opens_camera')}</small></span>
        </button>
        {/* One picker for photos, screenshots and PDFs. On iOS the system sheet offers Photo Library, Take Photo and
            Choose File (Files/iCloud), with no photo-library permission needed. iOS hands over library photos as JPEG
            (HEIC is not listed in accept); HEIC from Files is decoded by WebKit and converted in normalizeImage. */}
        <input ref={uploadInput} type="file" accept="image/*,application/pdf,.pdf" onChange={pick} hidden data-testid="file-input" />
        <button type="button" className="btn secondary big" data-testid="upload-btn" onClick={() => openPicker(false)}>
          <span className="btn-ic" aria-hidden><IconImage size={26} /></span>
          <span className="btn-txt"><span>{t('choose_gallery')}</span><small>{t('screenshots_ok')}</small></span>
        </button>
      </div>

      {error && <div ref={errRef} className="alert error" role="alert" data-testid="scan-error">{error}</div>}
      {sampleErr && !intro && <div className="alert error" role="alert" data-testid="pick-error">{sampleErr}</div>}

      <div className="row-field">
        <label htmlFor="doclang">{t('doc_language')}</label>
        <select id="doclang" value={settings.docLanguage} onChange={(e) => onSettings({ ...settings, docLanguage: e.target.value as ReadLang | 'auto' })} data-testid="doclang">
          <option value="auto">{t('detect_auto')}</option>
          <optgroup label={t('lang_group_full')}>{LANGS.map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}</optgroup>
          <optgroup label={t('lang_group_read')}>{EXTRA_LANGS.map((l) => <option key={l} value={l} lang={l}>{UI_LANG_NAMES[l]}</option>)}</optgroup>
        </select>
      </div>

      <div className="tips">
        <div className="tip-title">{t('works_best')}</div>
        <div className="chips">
          {(['chip_fines', 'chip_cancel', 'chip_visa', 'chip_medicine', 'chip_rental'] as const).map((k) => <span key={k}>{t(k)}</span>)}
        </div>
        <ul className="small muted">
          <li>{t('tip_photo')}</li>
          <li>{t('tip_private')}</li>
          <li>{t('tip_advice')}</li>
        </ul>
        <div className="privacy-line small"><IconShield size={18} /> {t('privacy_line')}</div>
      </div>
    </div>
  );
}
