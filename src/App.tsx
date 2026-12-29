import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { AI_ENABLED, aiAvailable } from './lib/ai-flag';
import type { ActionCard, ReadLang, SavedCard } from './lib/types';
import { ruleLang, withReadLanguage } from './lib/readlang';
import { cardLang, RTL_LANGS } from './lib/types';
import { addPage, extractPages, keepEdits, pagesOf, readPageQr } from './lib/pages';
import { setIntroSeen } from './lib/sample';
import { loadSettings, saveSettings, type Settings } from './lib/settings';
import type { OcrProgress } from './lib/ocr';
// OCR code (tesseract.js client + image pipeline) is its own chunk, warmed right after first paint.
const loadOcr = () => import('./lib/ocr');
import { extractRules } from './lib/extract';
import { cancelAllReminders, clearDocumentCopies, backfillReminders, reconcileCardReminders, isNative } from './lib/native';
import { stopSpeaking } from './lib/speech';
import { loadBitmap, drawScaled, canvasToBlob, normalizeImage } from './lib/image';
import { processErrorText, isOcrLoadError } from './lib/scan-errors';
import { isCardDone } from './lib/saved';
import { clearRenewals } from './lib/renewals';
import { clearAll, replaceCard, getCard, listCards, saveCard } from './lib/db';
import { canSaveAnother, canScan, coreLimited, countScan, FREE_SAVED_LETTERS, shouldCountScan } from './lib/limits';
import CaptureScreen from './components/CaptureScreen';
import CardView from './components/CardView';
import HistoryScreen from './components/HistoryScreen';
import SettingsScreen from './components/SettingsScreen';
import { LockScreen } from './components/LockScreen';
import { resetForgottenPin, loadAppLock, shouldRelockAfterBackground, type AppLockConfig } from './lib/applock';
import { Paywall, ProCtx, reminderDaysFor, SaveLimitDialog } from './components/ProPanel';
import { tv11 } from './lib/v11-copy';
import { PRO_ENABLED, listenForProChanges, proExpiry, refreshPro } from './lib/pro';
import { rememberCurrent, restoreCurrent, requestPersistentStorage } from './lib/session';
import { setBusyCheck, idleNow } from './lib/update';
import ProcessingView from './components/ProcessingView';
import { IconCamera, IconStack, IconGear, IconBack } from './components/Icons';
import { UiLang, makeT } from './lib/i18n';
import { PhotoWarning, SendPreview } from './components/Dialogs';
import type { PhotoIssue } from './lib/photocheck';
import type { PiiKind } from './lib/redact';

type Ask =
  | { kind: 'photo'; issues: PhotoIssue[]; resolve: (use: boolean) => void }
  | { kind: 'send'; text: string; items: { placeholder: string; kind: PiiKind }[]; resolve: (send: boolean) => void };

type Tab = 'scan' | 'history' | 'settings';
export interface Current { card: ActionCard; thumbnail: string; photo?: Blob; morePhotos?: Blob[]; saved: boolean; existing?: boolean }

export default function App() {
  const [tab, setTab] = useState<Tab>('scan');
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [current, setCurrent] = useState<Current | null>(() => restoreCurrent());
  const dataRevision = useRef(0);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [online, setOnline] = useState(navigator.onLine);
  const [ask, setAsk] = useState<Ask | null>(null);
  const answer = (v: boolean) => { ask?.resolve(v); setAsk(null); };
  // free Core limits: paywall with the scan-limit notice, or the save-limit choice (replace / Pro)
  const [limitWall, setLimitWall] = useState<'scans' | null>(null);
  const [saveAsk, setSaveAsk] = useState<{ c: Current; replace: SavedCard | null; resolve: () => void; reject: (reason: unknown) => void } | null>(null);
  const [lockCfg, setLockCfg] = useState<AppLockConfig>(() => loadAppLock());
  const [locked, setLocked] = useState<boolean>(lockCfg.enabled);
  const [incoming, setIncoming] = useState<File[]>([]);
  const [foreground, setForeground] = useState(typeof document === 'undefined' || !document.hidden);
  const [deferred, setDeferred] = useState(0);
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    const visibility = (active: boolean) => {
      setForeground(active);
      if (!active) {
        hiddenAtRef.current ??= Date.now();
      } else {
        if (shouldRelockAfterBackground(lockCfg, hiddenAtRef.current, Date.now())) setLocked(true);
        hiddenAtRef.current = null;
      }
    };
    const onVis = () => visibility(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVis);
    const subscription = isNative() && import('@capacitor/app').then(({ App }) =>
      App.addListener('appStateChange', e => visibility(e.isActive)));
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (subscription) void subscription.then(handle => handle.remove());
    };
  }, [lockCfg]);

  useEffect(() => {
    const up = () => setOnline(navigator.onLine);
    window.addEventListener('online', up);
    window.addEventListener('offline', up);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', up); };
  }, []);

  useEffect(() => { const t = setTimeout(() => loadOcr().catch(() => {}), 300); return () => clearTimeout(t); }, []);

  // Keep one listener through lock transitions. Dispatch from the latest render after unlock.
  useEffect(() => {
    let active = true;
    const revision = dataRevision.current;
    const enqueue = (file: File) => { if (active) setIncoming(files => [...files, file]); };
    if (new URLSearchParams(location.search).has('shared') && 'caches' in window) {
      caches.open('share-target').then(async cache => {
        const response = await cache.match('shared-file');
        if (!response || !active) return;
        const blob = await response.blob();
        if (!active || revision !== dataRevision.current) return;
        enqueue(new File([blob], decodeURIComponent(response.headers.get('x-name') ?? 'shared'), { type: blob.type }));
        await cache.delete('shared-file');
        history.replaceState(null, '', location.pathname);
      }).catch(() => {});
    }
    const listener = isNative() && import('./lib/native').then(({ listenOpenFile }) =>
      active ? listenOpenFile(enqueue) : undefined);
    return () => { active = false; if (listener) void listener.then(handle => handle?.remove()); };
  }, []);

  useEffect(() => {
    if (locked || !foreground || progress || !incoming.length || hiddenAtRef.current !== null) return;
    setIncoming(files => files.slice(1));
    setTab('scan');
    void handleFile(incoming[0]);
  }, [incoming, locked, foreground, progress]);

  useEffect(() => {
    if (!isNative()) return;
    const changed = (event: Event) => setDeferred((event as CustomEvent<number>).detail);
    window.addEventListener('reminder-overflow', changed);
    if (foreground && !locked) void backfillReminders().catch(() => setError(tv11(ul, 'rem_refresh_failed')));
    return () => window.removeEventListener('reminder-overflow', changed);
  }, [foreground, locked]);

  // A pending update can reload only after the latest scan and all its photos are recoverable.
  useLayoutEffect(() => {
    let active = true;
    setBusyCheck(() => true);
    if (!progress && !incoming.length) {
      void rememberCurrent(current).then(ready => {
        if (!active || !ready) return;
        setBusyCheck(() => false);
        idleNow();
      });
    }
    return () => { active = false; };
  }, [current, progress, incoming]);

  const updateSettings = (s: Settings) => { setSettings(s); saveSettings(s); };
  const ul = settings.userLanguage;
  const t = makeT(ul);
  const [expiry, setExpiry] = useState(proExpiry);
  const syncPro = () => setExpiry(proExpiry());
  const proOwned = expiry > Date.now();
  useEffect(() => {
    if (!PRO_ENABLED || !isNative()) return;
    const listener = listenForProChanges(syncPro).catch(() => undefined);
    return () => { void listener.then(handle => handle?.remove()); };
  }, []);
  useEffect(() => {
    if (!PRO_ENABLED || !foreground || !isNative()) return;
    const check = () => { void refreshPro().then(syncPro); };
    check();
    const poll = window.setInterval(check, 5 * 60_000);
    return () => window.clearInterval(poll);
  }, [foreground, online]);
  useEffect(() => {
    if (!foreground || !proOwned || !Number.isFinite(expiry)) return;
    // Long subscriptions exceed the maximum browser timeout.
    let timer: number;
    const expire = () => {
      const remaining = expiry - Date.now();
      if (remaining > 0) timer = window.setTimeout(expire, Math.min(remaining, 2_147_483_647));
      else { setExpiry(0); void refreshPro().then(syncPro); }
    };
    expire();
    return () => window.clearTimeout(timer);
  }, [expiry, foreground, proOwned]);
  useEffect(() => { document.documentElement.dataset.theme = proOwned ? settings.theme ?? 'default' : 'default'; }, [proOwned, settings.theme]);
  const pro = { owned: proOwned, syncPro, reminderDays: reminderDaysFor(settings, proOwned) };
  useEffect(() => { document.documentElement.lang = ul; document.documentElement.dir = RTL_LANGS.includes(ul) ? 'rtl' : 'ltr'; }, [ul]);

  /** Photo check before OCR: too dark / blurry / cut off / tilted -> ask "retake or use anyway?". */
  async function photoLooksOk(file: File): Promise<boolean> {
    try {
      const { checkPhoto } = await import('./lib/photocheck');
      const bmp = await loadBitmap(file);
      let small: HTMLCanvasElement;
      try { small = drawScaled(bmp, 600); }
      finally { if ('close' in bmp) bmp.close(); }
      const d = small.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, small.width, small.height);
      const r = checkPhoto(d.data, small.width, small.height);
      console.info('[photo-check]', JSON.stringify(r));
      if (!r.issues.length) return true;
      return await new Promise<boolean>((resolve) => setAsk({ kind: 'photo', issues: r.issues, resolve }));
    } catch { return true; }
  }

  /** OCR one photo: thumbnail, downscaled photo for the card, and the text. */
  async function readPhoto(file: File, lang: ReadLang | 'auto') {
    const bmp = await loadBitmap(file);
    try {
      const thumb = drawScaled(bmp, 360).toDataURL('image/jpeg', 0.7);
      const photo = await canvasToBlob(drawScaled(bmp, 1600), 'image/jpeg', 0.82);
      const { runOcr } = await loadOcr();
      const ocr = await runOcr(file, lang, setProgress);
      // a payment QR code on the letter (GiroCode / Swiss QR-bill) is read on the phone too
      const qr = await readPageQr(bmp, coreLimited(proOwned));
      return { thumb, photo, ocr, qr };
    } finally {
      if ('close' in bmp) bmp.close();
    }
  }

  /** Optional AI step + notes (low OCR quality, no text, AI fallbacks). */
  async function finish(card: ActionCard, ocrConfidence: number | null): Promise<ActionCard> {
    const lowOcr = ocrConfidence !== null && ocrConfidence < 60 ? t('note_low_ocr', { pct: Math.round(ocrConfidence) }) + ' ' : '';
    if (!card.ocrText.trim()) {
      card = { ...card, modeNote: t('note_no_text') };
    } else if (AI_ENABLED && aiAvailable() && settings.aiEnabled && settings.aiConsent) {
      if (!settings.xaiKey) card = { ...card, modeNote: t('note_ai_nokey') };
      else if (!navigator.onLine) card = { ...card, modeNote: t('note_ai_offline') };
      else {
        setProgress({ stage: 'Asking AI (xAI)', progress: 0.5 });
        try {
          // AI code is only loaded when AI mode is actually used
          const { extractWithAi, redactFor, aiPayload } = await import('./lib/ai');
          // personal data replaced on the phone; the user sees exactly what will be sent and can say no
          const red = redactFor(card);
          const send = await new Promise<boolean>((resolve) => setAsk({ kind: 'send', text: JSON.stringify(aiPayload(card, red), null, 1).replace(/\\n/g, '\n'), items: red.items, resolve }));
          if (send) card = await extractWithAi(card, settings.xaiKey, settings.xaiModel, undefined, red);
          else card = { ...card, modeNote: t('note_ai_not_sent') };
        } catch (e) {
          card = { ...card, modeNote: t('note_ai_failed', { msg: (e as Error)?.message ?? String(e) }) };
        }
      }
    }
    if (lowOcr) card = { ...card, modeNote: lowOcr + (card.modeNote ?? '') };
    return card;
  }

  async function run(file: File, page: number, work: (url: string) => Promise<void>) {
    setError(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    setPageNo(page);
    setProgress({ stage: 'Preparing image', progress: 0 });
    try {
      await work(url);
    } catch (e) {
      setError(processErrorText(e, t));
    } finally {
      setProgress(null);
      setPreview(null);
      URL.revokeObjectURL(url);
    }
  }

  /** PDF from Files/Mail/share: each page rendered to an image; pages with a real text layer skip OCR. */
  async function handlePdf(file: File, sample = false) {
    if (!sample && !canScan(proOwned)) { setLimitWall('scans'); return; } // before anything: the open card stays
    const limited = coreLimited(proOwned);
    const revision = dataRevision.current;
    setError(null);
    setProgress({ stage: 'Opening PDF', progress: 0 });
    try {
      const { pdfToPages } = await import('./lib/pdfimport');
      const { pages: all, total } = await pdfToPages(file, (i, n) => setProgress({ stage: `Opening PDF: page ${i} of ${n}`, progress: (i - 1) / n }));
      if (!all.length) throw new Error('empty PDF');
      const pages = limited ? all.slice(0, 1) : all; // multi-page letters are Pro
      const texts: { text: string; confidence: number | null }[] = [];
      const photos: Blob[] = [];
      let thumb = '';
      let qr: ActionCard['payQr'] | null = null;
      let pdfLang: ReadLang | null = null;
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        const url = URL.createObjectURL(p.image);
        setPreview(url); setPageNo(i + 1);
        try {
          const bmp = await loadBitmap(p.image);
          try {
            qr ??= await readPageQr(bmp, limited);
            if (i === 0) thumb = drawScaled(bmp, 360).toDataURL('image/jpeg', 0.7);
            photos.push(await canvasToBlob(drawScaled(bmp, 1600), 'image/jpeg', 0.82));
          } finally {
            if ('close' in bmp) bmp.close();
          }
          if (p.text) texts.push({ text: p.text, confidence: 100 }); // digital PDF: exact text, no OCR needed
          else {
            const { runOcr } = await loadOcr();
            const ocr = await runOcr(p.image, settings.docLanguage, setProgress);
            pdfLang ??= ocr.language;
            texts.push({ text: ocr.text, confidence: ocr.confidence });
          }
        } finally { URL.revokeObjectURL(url); }
      }
      let card = withReadLanguage(extractPages(texts, cardLang(settings.userLanguage), ruleLang(settings.docLanguage), qr), settings.docLanguage === 'auto' ? pdfLang : settings.docLanguage);
      const note = [texts.every((x) => x.confidence === 100) ? t('pdf_text_layer') : '', limited && total > 1 ? t('core_pdf_first') : total > pages.length ? t('pdf_truncated', { n: pages.length, m: total }) : ''].filter(Boolean).join(' ');
      card = await finish(card, card.ocrConfidence);
      if (note) card = { ...card, modeNote: [note, card.modeNote].filter(Boolean).join(' ') };
      if (revision !== dataRevision.current) return;
      setCurrent({ card, thumbnail: thumb, photo: photos[0], morePhotos: photos.length > 1 ? photos.slice(1) : undefined, saved: false });
      if (!sample && limited && shouldCountScan(card.ocrText)) countScan();
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      setError(isOcrLoadError(e) ? t('err_ocr_load', { msg }) : t('err_pdf', { msg }));
    } finally {
      setProgress(null);
      setPreview(null);
    }
  }

  /** Photos (any image type, incl. HEIC/HEIF by name when the browser gives no type) are tried; anything else is refused up front. */
  const isReadableFile = (f: File) => f.type.startsWith('image/') || (!f.type || f.type === 'application/octet-stream') && /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif|tiff?)$/i.test(f.name);
  const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  function handleFile(file: File, sample = false) {
    if (isPdf(file)) return handlePdf(file, sample);
    if (!isReadableFile(file)) { setError(t('err_file_type')); return; } // text, Word, zip...: say so, never fail silently
    if (!sample && !canScan(proOwned)) { setLimitWall('scans'); return; } // blocked before OCR; the open card stays
    const limited = coreLimited(proOwned);
    const revision = dataRevision.current;
    return run(file, 1, async () => {
      file = await normalizeImage(file); // HEIC, huge or untyped photos -> JPEG once, here
      if (!(await photoLooksOk(file))) return;
      const { thumb, photo, ocr, qr } = await readPhoto(file, settings.docLanguage);
      const card = withReadLanguage(extractRules(ocr.text, {
        userLanguage: cardLang(settings.userLanguage),
        docLanguage: ruleLang(settings.docLanguage),
        ocrConfidence: ocr.confidence,
      }), ocr.language);
      card.pages = [{ text: ocr.text, confidence: ocr.confidence }];
      if (qr) card.payQr = qr;
      const finished = await finish(card, ocr.confidence);
      if (revision !== dataRevision.current) return;
      setCurrent({ card: finished, thumbnail: thumb, photo, saved: false });
      if (!sample && limited && shouldCountScan(card.ocrText)) countScan(); // counted only once readable text was extracted
    });
  }

  /** Add another page to the open card: OCR it (in the document's language), re-extract from all pages, keep edits. */
  function handleAddPage(file: File) {
    const c = current;
    if (!c) return;
    if (!isReadableFile(file)) { setError(t('err_file_type')); return; }
    const revision = dataRevision.current;
    const n = pagesOf(c.card).length + 1;
    return run(file, n, async () => {
      file = await normalizeImage(file);
      if (!(await photoLooksOk(file))) return;
      const docLang = c.card.docLanguage.value ?? c.card.readLanguage ?? null;
      const { photo, ocr, qr } = await readPhoto(file, docLang ?? settings.docLanguage);
      const pinned = c.card.docLanguage.edited ? c.card.docLanguage.value : ruleLang(settings.docLanguage);
      let card = addPage(c.card, { text: ocr.text, confidence: ocr.confidence }, pinned, qr);
      if (c.card.readLanguage) card = withReadLanguage(card, c.card.readLanguage);
      card = keepEdits(c.card, await finish(card, card.ocrConfidence));
      if (revision !== dataRevision.current) return;
      setCurrent({ ...c, card, morePhotos: [...(c.morePhotos ?? []), photo], existing: c.saved || c.existing, saved: false });
    });
  }

  // ticking a step on a saved card updates the saved copy right away (ticks belong to that card)
  const toRecord = (c: Current): SavedCard => ({ id: c.card.id, createdAt: c.card.createdAt, card: c.card, thumbnail: c.thumbnail, photo: c.photo, morePhotos: c.morePhotos });
  const writes = useRef(Promise.resolve());
  function persist(c: Current, replace?: SavedCard) {
    const task = writes.current.then(async () => {
      const previous = await getCard(c.card.id);
      const before = previous?.card;
      if (previous?.photo && !c.photo) {
        c = { ...c, photo: previous.photo, morePhotos: [...(previous.morePhotos ?? []), ...(c.morePhotos ?? [])] };
      }
      const card = { ...c.card };
      if (isCardDone(card) || card.deadlineReminder?.iso !== card.deadline.value) delete card.deadlineReminder;
      const record = toRecord({ ...c, card });
      if (replace) await replaceCard(replace.id, record);
      else await saveCard(record, !!(c.saved || c.existing));
      setCurrent(prev => prev?.card.id === card.id ? { ...c, card, saved: true, existing: true } : prev);
      try {
        await reconcileCardReminders(before, c.card, replace?.id);
      } catch { setError(tv11(ul, 'cancel_failed')); }
    });
    writes.current = task.catch(() => {});
    return task;
  }

  async function clearData() {
    await writes.current;
    // Never let a notification-plugin error block deleting the user's saved cards/photos or resetting a forgotten PIN.
    const warnings: string[] = [];
    try { await cancelAllReminders(); } catch { warnings.push(tv11(ul, 'cancel_failed')); }
    try { await clearDocumentCopies(); } catch { warnings.push(tv11(ul, 'copies_failed')); }
    setIncoming([]);
    clearRenewals();
    await clearAll();
    dataRevision.current++;
    await rememberCurrent(null);
    setCurrent(null);
    setCameFrom('scan');
    setError(null);
    saveAsk?.resolve();
    setSaveAsk(null);
    return warnings.join(' ');
  }

  async function save(c: Current) {
    if (coreLimited(proOwned)) {
      const list = await listCards();
      if (!list.some((s) => s.id === c.card.id) && !canSaveAnother(proOwned, list.length)) {
        // free Core keeps 1 saved letter: offer to replace it (only when exactly one is saved) or Pro; the card stays open
        await new Promise<void>((resolve, reject) => setSaveAsk({ c, reject, replace: list.length === FREE_SAVED_LETTERS ? list[0] : null, resolve }));
        return;
      }
    }
    await persist(c);
    requestPersistentStorage(); // ask the browser not to evict saved cards (best effort)
  }

  const [cameFrom, setCameFrom] = useState<Tab>('scan');
  const openSaved = (s: SavedCard) => { setCurrent({ card: s.card, thumbnail: s.thumbnail, photo: s.photo, morePhotos: s.morePhotos, saved: true }); setCameFrom('history'); setTab('scan'); };
  const cardOpen = !locked && tab === 'scan' && !!current && !progress;
  const closeCardNow = () => { stopSpeaking(); setCurrent(null); setTab(cameFrom); setCameFrom('scan'); };
  // browser/Android Back on an open card returns to Home (or Saved) instead of leaving the app
  const closeRef = useRef(closeCardNow); closeRef.current = closeCardNow;
  const openRef = useRef(cardOpen); openRef.current = cardOpen;
  useEffect(() => { if (cardOpen && !history.state?.lsCard) history.pushState({ ...(history.state ?? {}), lsCard: 1 }, ''); }, [cardOpen]);
  useEffect(() => {
    const onPop = () => { if (openRef.current) closeRef.current(); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const closeCard = () => { if (history.state?.lsCard) history.back(); else closeCardNow(); };

  if (locked) return <LockScreen config={lockCfg} userLanguage={ul} onUnlock={() => setLocked(false)} onReset={() => resetForgottenPin(async () => {
    const warning = await clearData();
    if (warning) alert(warning);
  })} />;

  return (
    <UiLang.Provider value={ul}><ProCtx.Provider value={pro}>
    <div className={`app ${cardOpen ? 'card-open' : ''}`}>
      <header className="topbar">
        {cardOpen && <button className="back-btn" onClick={closeCard} data-testid="back-btn"><IconBack /> {cameFrom === 'history' ? t('tab_saved') : t('back_home')}</button>}
        <div className="brand"><img src={`${import.meta.env.BASE_URL}pwa-192x192.png`} alt="" width={30} height={30} /> LetterScan</div>
        <span className={`net ${online ? 'on sr-only' : 'off'}`} data-testid="net-status"><i className="net-dot" aria-hidden />{online ? t('online') : t('offline')}</span>
      </header>
      <main className="content">
        {deferred > 0 && <p className="alert info" role="status">{tv11(ul, 'rem_queue', { n: deferred })}</p>}
        {tab === 'scan' && (progress ? (
          <ProcessingView progress={progress} preview={preview} page={pageNo} />
        ) : current ? (
          <CardView
            current={current}
            onChange={(card) => setCurrent({ ...current, card, existing: current.saved || current.existing, saved: false })}
            onSteps={async card => {
              const c = { ...current, card };
              if (c.saved || c.existing) await persist(c);
              else {
                setCurrent(c);
                await reconcileCardReminders(current.card, card);
              }
            }}
            onSave={() => save(current)}
            onNew={() => { stopSpeaking(); setCurrent(null); setCameFrom('scan'); setError(null); }}
            onAddPage={handleAddPage}
            error={error}
          />
        ) : (
          <CaptureScreen settings={settings} onSettings={updateSettings} onFile={handleFile} error={error} onLimit={() => setLimitWall('scans')} />
        ))}
        {!isNative() && tab === 'scan' && !current && !progress && <p className="small muted home-links" data-testid="home-links"><a href={`${import.meta.env.BASE_URL}support.html`} target="_blank" rel="noopener">{t('support')}</a> · <a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noopener">{t('privacy_policy')}</a></p>}
        {tab === 'history' && <HistoryScreen onOpen={openSaved} onDeleted={id => {
          setCurrent(prev => prev?.card.id === id ? null : prev);
          if (current?.card.id === id) setCameFrom('scan');
        }} userLanguage={settings.userLanguage} />}
        {tab === 'settings' && <SettingsScreen lockCfg={lockCfg} onLockChange={setLockCfg} onLockNow={() => setLocked(true)} onClear={clearData} settings={settings} onChange={updateSettings} onShowIntro={() => { setIntroSeen(false); setCurrent(null); setTab('scan'); }} />}
      </main>
      <nav className="tabs" aria-label={t('nav_main')}>
        <button className={tab === 'scan' ? 'active' : ''} aria-current={tab === 'scan' ? 'page' : undefined} onClick={() => {
          stopSpeaking();
          // a saved card opens inside the Scan tab, so tapping Scan must close it and show the scan home
          if (cardOpen && cameFrom === 'history') {
            setCurrent(null); setCameFrom('scan'); setError(null);
            if (history.state?.lsCard) { const { lsCard, ...rest } = history.state; history.replaceState(rest, ''); }
          }
          setTab('scan');
        }} data-testid="tab-scan"><span className="tab-ic"><IconCamera /></span>{t('tab_scan')}</button>
        <button className={tab === 'history' ? 'active' : ''} aria-current={tab === 'history' ? 'page' : undefined} onClick={() => { stopSpeaking(); setTab('history'); }} data-testid="tab-history"><span className="tab-ic"><IconStack /></span>{t('tab_saved')}</button>
        <button className={tab === 'settings' ? 'active' : ''} aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => { stopSpeaking(); setTab('settings'); }} data-testid="tab-settings"><span className="tab-ic"><IconGear /></span>{t('tab_settings')}</button>
      </nav>
      {ask?.kind === 'photo' && <PhotoWarning issues={ask.issues} onRetake={() => answer(false)} onUse={() => answer(true)} />}
      {limitWall && <Paywall notice="scans" onClose={() => setLimitWall(null)} />}
      {saveAsk && <SaveLimitDialog hasOne={!!saveAsk.replace}
        onReplace={async () => { const { c, replace, resolve, reject } = saveAsk;
          setSaveAsk(null);
          try { if (replace) await persist(c, replace); resolve(); } catch (e) { reject(e); } }}
        onClose={() => { saveAsk.resolve(); setSaveAsk(null); }} />}
      {ask?.kind === 'send' && <SendPreview text={ask.text} items={ask.items} onSend={() => answer(true)} onCancel={() => answer(false)} />}
    </div>

    </ProCtx.Provider></UiLang.Provider>
  );
}
