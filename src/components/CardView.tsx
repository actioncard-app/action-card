import { cardChoices } from '../lib/cardChoices';
import { appointmentTime } from '../lib/appointment';
import { useUpdateBlocker } from '../lib/update';
import { useEffect, useMemo, useRef, useState } from 'react';
import { aiAvailable } from '../lib/ai-flag';
import type { ActionCard, CardStatus, DocType, Lang, Money, ReplyGoal } from '../lib/types';
import { CARD_STATUSES, DOC_TYPES, LANGS, LANG_NAMES } from '../lib/types';
import { datedTime, fieldAction, DISCLAIMER, DOC_TYPE_LABEL, formatDate, formatDateShort, formatMoney, formatAmount, typeLabelUi } from '../lib/templates';
import { selectDeadline } from '../lib/extract/dates';
import { calcAnchor, calcText, calcWarning } from '../lib/extract/relative';
import { daysUntil, regenerateActions, statedAmount } from '../lib/extract';
// jsPDF (~350 KB) is split into its own chunk: fetched when a card is shown (precached by the service worker for offline).
const loadPdf = () => import('../lib/pdf');
import { downloadIcs, shareText, summaryText } from '../lib/share';
import FieldRow, { ConfidenceBadge, EditedBadge } from './FieldRow';
import { IconAlert, IconArrow, IconBank, IconCalendar, IconCoins, IconDownload, IconPlus, IconCheck, IconShare, IconStar } from './Icons';
import { validIban } from '../lib/extract/iban';
import type { Current } from '../App';
import { useLang, useT, makeT, type TFn } from '../lib/i18n';
import { missingPages } from '../lib/pagemarker';
import { pageOf, pagesOf, textWithMarkers } from '../lib/pages';
import { moneyDirection, needsChecking } from '../lib/trust';
import { toggleStep } from '../lib/steps';
import { Paywall, ProTeaser, usePro } from './ProPanel';
import { coreLimited, shouldCountScan } from '../lib/limits';
import { addToCalendarNative, copyText, hasDeferredReminders, isNative, nativePhoto, nativeShareText, scheduleDeadlineReminderResult, scheduleFollowUpReminder, tapFeedback } from '../lib/native';
import { canReadReply, cardStatus, isCardDone, parseManualAmount } from '../lib/saved';
import { cameraErrorText } from '../lib/scan-errors';
import { buildGoalReply, followUpDateIso, REPLY_GOAL_OPTIONS, replyGoalLabel } from '../lib/reply-goals';
import { statusLabel, tv11 } from '../lib/v11-copy';
import { CheckBox, DirectionLine, directionKey, MEAN_KEY, Meaning, StepsBox } from './TrustPanel';
import { HelpBox, HintsBox, SummaryBox } from './V1Panels';
import { stopSpeaking } from '../lib/speech';
import { ListenBox, PaymentBox, ReadLanguageNote, ReceivedBox } from './V2Panels';

interface Props { saving?: boolean; current: Current; onTrackReminder?: () => boolean; onChange: (c: ActionCard) => void; onSteps: (c: ActionCard) => Promise<void>; onSave: () => Promise<void>; onNew: () => void; onAddPage?: (f: File) => void; error?: string | null }

const CURRENCIES = ['EUR', 'GBP', 'USD', 'CHF', 'BRL'];

export function countdown(d: number, t: TFn = makeT('en')): { cls: string; txt: string } {
  const cls = d < 0 ? 'past' : d <= 3 ? 'urgent' : d <= 14 ? 'soon' : 'ok';
  const txt = d < 0 ? (d === -1 ? t('day_ago') : t('days_ago', { n: -d })) : d === 0 ? t('today') : d === 1 ? t('tomorrow') : t('in_days', { n: d });
  return { cls, txt };
}

function Days({ iso, testid = 'days-left' }: { iso: string; testid?: string }) {
  const { cls, txt } = countdown(daysUntil(iso), useT());
  return <span className={`days ${cls}`} data-testid={testid}>{txt}</span>;
}

function SimpleEditor({ initial, type, done, cancel }: { initial: string; type: string; done: (v: string | null) => void; cancel: () => void }) {
  const t = useT();
  const [v, setV] = useState(initial);
  return (
    <div className="editor">
      <input type={type} value={v} onChange={(e) => setV(e.target.value)} autoFocus />
      <div className="editor-actions">
        <button className="btn small primary" onClick={() => done(v.trim() ? v.trim() : null)}>{t('save')}</button>
        <button className="btn small ghost" onClick={cancel}>{t('cancel')}</button>
      </div>
    </div>
  );
}

export default function CardView({ saving, current, onTrackReminder, onChange, onSteps, onSave, onNew, onAddPage, error }: Props) {
  const { card, thumbnail, photo, morePhotos, saved } = current;
  const L = card.userLanguage; // card contents (next action, replies, dates) keep the language they were made in
  const t = useT(); // interface language
  const pro = usePro();
  const limited = coreLimited(pro.owned); // free Core: Pro features open the paywall
  const [wall, setWall] = useState(false);
  const proOnly = (f: () => unknown) => () => { if (limited) { setWall(true); return; } return f(); };
  const proPill = limited ? <span className="pill pro-pill">Pro</span> : null;
  const ul = useLang();
  const [showPhoto, setShowPhoto] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const pageInput = useRef<HTMLInputElement>(null);
  const [camErr, setCamErr] = useState<string | null>(null); // native camera failed while adding a page
  const [remind, setRemind] = useState<string | null>(null);
  const [askFollowUp, setAskFollowUp] = useState(false);
  // one object URL per page photo (page 1 = photo, then morePhotos); revoked on change/unmount so iOS WKWebView does not leak blobs
  const photoUrls = useMemo(
    () => [photo, ...(morePhotos ?? [])].filter((b): b is Blob => !!b).map((b) => URL.createObjectURL(b)),
    [photo, morePhotos],
  );
  useEffect(() => () => { photoUrls.forEach((u) => URL.revokeObjectURL(u)); }, [photoUrls]);
  const preparePdfPhotos = () => Promise.all([photo, ...(morePhotos ?? [])].filter((b): b is Blob => !!b)
    .map(b => new Promise<string>((ok, bad) => {
      const reader = new FileReader();
      reader.onload = () => ok(String(reader.result));
      reader.onerror = () => bad(reader.error);
      reader.readAsDataURL(b);
    })));
  const pages = pagesOf(card);
  const nPages = pages.length;
  const pdfTotal = card.freePdfTotalPages;
  const showPdfNote = pdfTotal !== undefined && pdfTotal > nPages;
  const missing = card.manual || showPdfNote ? null : missingPages(pages);
  const pageVars = missing && { n: missing.total, p: missing.page };
  const nextAction = pageVars && !card.nextAction.edited && card.deadline.value === null && card.amount.value === null
    ? t('missing_pages_action', pageVars)
    : card.nextAction.edited || ul === L ? card.nextAction.text : fieldAction(card, ul) ?? card.nextAction.text;
  const addPage = proOnly(() => {
    if (!onAddPage) return;
    if (!isNative()) return pageInput.current?.click();
    nativePhoto('camera').then(f => { if (f) { setCamErr(null); onAddPage(f); } })
      .catch(err => setCamErr(cameraErrorText(err, t)));
  });
  const pg = (snippet: string | null | undefined) => pageOf(card, snippet);
  const type: DocType = card.docType.value ?? 'unknown';
  // Leaving the card (tab switch, back, new scan) stops Read aloud right away.
  useEffect(() => () => stopSpeaking(), []);
  // warm the PDF chunk so the tap on "PDF" can open the share sheet immediately (iOS needs the user gesture)
  useEffect(() => { loadPdf().catch(() => {}); }, []);

  const done = isCardDone(card);
  const showFollowUp = !done && !card.followUpDismissed && (askFollowUp || (cardStatus(card) === 'replied' && !card.followUpIso));
  const workflow = async (next: ActionCard) => {
    if (working) return false;
    setWorking(true);
    setSaveError(null);
    setRemind(null);
    try { await onSteps(next); tapFeedback(); return true; }
    catch (e) { setSaveError(t('save_error', { msg: String(e) })); return false; }
    finally { setWorking(false); }
  };
  const edit = (patch: Partial<ActionCard>) => onChange(regenerateActions({ ...card, ...patch }));
  const setStatus = (status: CardStatus) => {
    setAskFollowUp(false);
    void workflow({ ...card, status, followUpDismissed: status === cardStatus(card) && card.followUpDismissed });
  };
  const pickGoal = (goal: ReplyGoal) => {
    if (card.reply.edited && !confirm(tv11(ul, 'replace_reply'))) return;
    void workflow({ ...card, replyGoal: goal, reply: buildGoalReply({ ...card, reply: { ...card.reply, docLang: card.docLanguage.value ?? L } }, goal, L) });
  };
  const markReplied = async () => {
    if (await workflow({ ...card, status: 'replied', repliedAt: Date.now(), followUpDismissed: false })) setAskFollowUp(true);
  };
  // The pre-schedule save can advance the IndexedDB revision while iOS is asking permission.
  const latest = useRef({ card, workflow });
  latest.current = { card, workflow };
  const remindStatusRef = useRef<HTMLDivElement>(null);
  // Always show the result right under the Remind me button, scrolled into view (never fail silently).
  const showRemind = (msg: string) => {
    setRemind(msg);
    setTimeout(() => remindStatusRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), 50);
  };
  const remindDeadline = async () => {
    const iso = card.deadline.value;
    if (!iso || done) return;
    if (!isNative()) return downloadIcs(card, DOC_TYPE_LABEL[type][L], t);
    try {
      // Save a changed deadline before replacing any existing notification.
      if (current.existing && !saved && !await workflow(card)) { showRemind(tv11(ul, 'rem_failed')); return; }
      if (onTrackReminder?.() === false) return;
      const days = [...pro.reminderDays];
      const res = await scheduleDeadlineReminderResult(card, DOC_TYPE_LABEL[type][L],
        t('rem_soon', { date: formatDate(iso, L) }), t('rem_today'), days);
      if (res.status === 'failed') return showRemind(tv11(ul, 'rem_failed'));
      if (res.status === 'set' || res.status === 'deferred') {
        const active = latest.current;
        if (active.card.deadline.value !== iso || isCardDone(active.card)) return;
        if (!await active.workflow({ ...active.card, deadlineReminder: { iso, days } })) return;
        if (res.status === 'deferred') return showRemind(tv11(ul, 'rem_deferred'));
        const when = new Date(res.at[0]).toLocaleString(ul, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        return showRemind(tv11(ul, 'rem_set_for', { n: res.count, when }));
      }
      showRemind(tv11(ul, res.status === 'denied' ? 'rem_denied' : res.status === 'past' ? 'rem_past' : 'rem_failed'));
    } catch {
      showRemind(tv11(ul, 'rem_failed'));
    }
  };
  const setFollowUp = async (days: number | null) => {
    const iso = days ? followUpDateIso(days) : null;
    if (!await workflow({ ...card, status: iso ? 'waiting' : 'replied', followUpIso: iso, followUpDismissed: days === null })) return;
    setAskFollowUp(false);
    if (!iso) return;
    try { if (onTrackReminder?.() === false) return; }
    catch { showRemind(tv11(ul, 'rem_failed')); return; }
    const date = tv11(ul, 'followup_set', { date: formatDateShort(iso, ul) });
    const n = await scheduleFollowUpReminder(card.id, iso, card.title || DOC_TYPE_LABEL[type][L], date).catch(() => 0);
    if (!n && hasDeferredReminders('followup:' + card.id)) return setRemind(date);
    setRemind(date + ' · ' + (n ? t('rem_set_custom', { n }) : isNative() ? t('rem_none') : tv11(ul, 'web_reminder')));
  };
  const shareLetter = async () => {
    setSaveError(null);
    const share = isNative() ? nativeShareText : shareText;
    const title = DOC_TYPE_LABEL[type][L];
    const result = await share(title, summaryText(card, title, i => formatDate(i, L), (a, c) => formatMoney(a, c, L), t));
    if (result === 'failed' && isNative()) setSaveError(tv11(ul, 'share_failed'));
    if (result === 'copied') { setCopied('share'); setTimeout(() => setCopied(null), 1500); }
  };
  const copy = async (k: string, text: string) => {
    if (!await copyText(text)) { setSaveError(t('copy_failed') + '. ' + tv11(ul, 'copy_manual')); return; }
    setCopied(k);
    setTimeout(() => setCopied(null), 1500);
  };
  const dir = moneyDirection(card);
  const { amounts, dates, amount } = cardChoices(card, t);
  const checks = needsChecking(card, dir);
  const stated = statedAmount(card.amount);
  const money = stated ? formatMoney(stated.amount, stated.currency, L) : '';
  const dlLabel = t(card.deadline.kind === 'expiry' ? 'expiry' : card.deadline.kind === 'appointment' ? 'appointment' : 'deadline');

  return (
    <article className="card screen" data-testid="action-card" data-mode={card.mode}>
      <header className="card-top">
        {!card.manual && thumbnail && <button className="thumb" onClick={() => setShowPhoto(!showPhoto)} aria-label={t('show_photo')}>
          <img src={thumbnail} alt={t('original_doc')} />
        </button>}
        <div className="card-head">
          <div className="card-type" data-testid="card-type">{card.manual && card.title?.trim() ? card.title : typeLabelUi(type, ul)}</div>
          {card.manual && card.title?.trim() && <div className="small muted" data-testid="card-manual-type">{typeLabelUi(type, ul)}</div>}
          <div className="small muted">{new Date(card.createdAt).toLocaleString(ul)} · {card.mode === 'ai' && aiAvailable() ? t('mode_ai') : t('mode_rules')}{nPages > 1 && <> · <span className="nowrap" data-testid="page-count">{t('pages_n', { n: nPages })}</span></>}</div>
          {!card.manual && <button className="linklike small" onClick={() => setShowPhoto(!showPhoto)}>{showPhoto ? t('hide_photo') : t('check_photo')}</button>}
        </div>
      </header>
      {!card.manual && !shouldCountScan(card.ocrText) && (
        <div className="alert warn hard-to-read" role="alert" data-testid="hard-to-read">
          <IconAlert /> <span><strong>{tv11(ul, 'hard_to_read')}</strong> {card.ocrText.trim() ? '' : t('note_no_text')}</span>
        </div>
      )}
      {pageVars && (
        <div className="alert info missing-pages" role="status" data-testid="missing-pages-banner">
          <strong>{t('missing_pages', pageVars)}</strong>
          {onAddPage && <button type="button" className="btn primary" disabled={saving || busy || working}
            data-testid="missing-pages-add-btn" data-pro={limited ? '1' : undefined} onClick={addPage}>
            {limited ? <IconStar size={18} /> : <IconPlus size={18} />} {t('add_page')}{proPill}
          </button>}
        </div>
      )}
      <SummaryBox card={card} typeLabel={typeLabelUi(type, ul)} date={(i) => formatDateShort(i, ul)} money={(a, c) => formatMoney(a, c, ul)} />
      {showPdfNote && (
        <div className="alert info" data-testid="pdf-pages-note">{t('core_pdf_pages', { m: pdfTotal })}</div>
      )}
      <section className="todo" aria-label={t('what_to_do')}>
        <div className="todo-chips">
          <div className={`sum-chip ${card.deadline.value ? '' : 'empty'}`}>
            <span className="sum-label"><IconCalendar size={14} /> {dlLabel}</span>
            <span className="sum-value">{card.deadline.value ? formatDateShort(card.deadline.value, L) : t('not_found')}</span>
            {card.deadline.value && appointmentTime(card.deadline) && <bdi className="sum-value">{card.deadline.appointmentTime}</bdi>}
            <span className="sum-foot">{!done && card.deadline.value && <Days iso={card.deadline.value} testid="summary-days" />}{card.deadline.edited ? <EditedBadge short /> : card.deadline.value !== null && <ConfidenceBadge c={card.deadline.confidence} short />}</span>
          </div>
          <div className={`sum-chip ${card.amount.value ? '' : 'empty'}`}>
            <span className="sum-label"><IconCoins size={14} /> {t('money')}</span>
            <span className="sum-value">{card.amount.value ? formatAmount(card.amount.value, L) : t('not_found')}</span>
            {card.amount.value && <span className={`sum-dir dir-${dir.value}`} data-testid="summary-direction">{t(directionKey(dir))}</span>}
            <span className="sum-foot">{card.amount.edited ? <EditedBadge short /> : card.amount.value !== null && <ConfidenceBadge c={card.amount.confidence} short />}</span>
          </div>
        </div>
        <section className="next" data-testid="next-action">
          <div className="field-label light"><span className="field-ic" aria-hidden><IconArrow size={16} /></span>{t('next_action')}</div>
          <EditableText value={nextAction} onSave={(x) => onChange({ ...card, nextAction: { text: x, edited: true } })} className="next-text" />
        </section>
        <div className="status-strip" data-testid="card-status-strip">
          <span className="small muted">{tv11(ul, 'status_label')}:</span>
          <div className="chip-row">
            {CARD_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                className={`pill-btn st-${st} ${cardStatus(card) === st ? 'active' : ''}`}
                disabled={working || busy}
                onClick={() => setStatus(st)}
                data-testid={`status-btn-${st}`}
              >
                {statusLabel(st, ul)}
              </button>
            ))}
          </div>
        </div>
        <div className="todo-actions">
          {!done && card.deadline.value && <button className="btn small secondary" onClick={remindDeadline} data-testid="remind-btn"><IconCalendar size={18} /> {t('remind_me')}</button>}
          {!done && card.deadline.value && isNative() && <button className="btn small ghost" onClick={proOnly(async () => { const r = await addToCalendarNative(DOC_TYPE_LABEL[type][L], card.deadline.value!, card.nextAction.text, appointmentTime(card.deadline)); setRemind(r === 'added' ? t('cal_added') : r === 'failed' ? t('cal_failed') : null); })} data-testid="calendar-btn"><IconCalendar size={18} /> {t('add_calendar')}{proPill}</button>}
          <button className="btn small ghost" onClick={proOnly(shareLetter)} data-testid="share-btn"><IconShare size={18} /> {copied === 'share' ? t('copied') : t('share')}{proPill}</button>
        </div>
      </section>
      {remind && <div ref={remindStatusRef} className="alert info" role="status" data-testid="remind-status">{remind}</div>}
      <ListenBox card={card} />
      <ReadLanguageNote card={card} />
      {limited ? <ProTeaser text={t('core_steps_teaser')} testid="steps-teaser" /> : <StepsBox card={card} onToggle={(i) => workflow(toggleStep(card, i))} />}
      <HintsBox card={card} />
      <CheckBox items={checks} />
      {showPhoto && photoUrls.map((u, i) => (
        <figure className="full-photo-wrap" key={u}>
          {photoUrls.length > 1 && <figcaption className="small muted">{t('page_n', { n: i + 1 })}</figcaption>}
          <img className="full-photo" src={u} alt={`${t('original_doc')} · ${t('page_n', { n: i + 1 })}`} />
        </figure>
      ))}
      <div className="disclaimer" role="note" data-testid="disclaimer"><IconAlert /> <span>{DISCLAIMER[L]}</span></div>
      {!card.manual && <section className="pages" data-testid="pages" aria-label={t('pages_n', { n: nPages })}>
        <div className="page-strip">
          {photoUrls.map((u, i) => (
            <button key={u} className="page-thumb" onClick={() => setShowPhoto(true)} aria-label={`${t('show_photo')} · ${t('page_n', { n: i + 1 })}`}>
              <img src={u} alt="" /><span className="page-no" aria-hidden>{i + 1}</span>
            </button>
          ))}
          {onAddPage && (
            <>
              <input ref={pageInput} type="file" accept="image/*" hidden disabled={saving || busy || working} data-testid="add-page-input" onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) onAddPage(f);
              }} />
              <button type="button" className="btn small secondary add-page" disabled={saving || busy || working} data-testid="add-page-btn" data-pro={limited ? '1' : undefined}
                onClick={addPage}>
                {limited ? <IconStar size={18} /> : <IconPlus size={18} />} {t('add_page')}{proPill}
              </button>
            </>
          )}
        </div>
        <p className="small muted">{nPages > 1 ? `${t('pages_n', { n: nPages })}. ${t('page_edited_note')}` : t('add_page_hint')}</p>
      </section>}
      {error && <div className="alert error" role="alert" data-testid="page-error">{error}</div>}
      {camErr && <div className="alert error" role="alert" data-testid="add-page-camera-error">{camErr}</div>}
      <div className="section-title">{t('where_from')}</div>
      {card.modeNote && <div className="alert info" data-testid="mode-note">{card.modeNote}</div>}

      <FieldRow<string>
        name="deadline" label={dlLabel} icon={<IconCalendar size={16} />} hero field={card.deadline.calc ? { ...card.deadline, note: card.deadline.edited ? undefined : calcWarning(card.deadline.calc, t, card.deadline.note) } : card.deadline} page={pg(card.deadline.snippet)} dataValue={card.deadline.value ?? ''}
        display={card.deadline.value ? <>{datedTime(formatDateShort(card.deadline.value, L), card.deadline)} {!done && <Days iso={card.deadline.value} />}</> : null}
        meaning={<Meaning card={card} snippet={card.deadline.snippet} testid="deadline" sentence={card.deadline.value ? t(card.deadline.kind === 'expiry' ? 'mean_expiry' : card.deadline.kind === 'appointment' ? 'mean_appointment' : 'mean_deadline', { date: datedTime(formatDateShort(card.deadline.value, L), card.deadline) }) : null} />}
        onEdit={(v) => edit({ deadline: { ...card.deadline, value: v, edited: true } })}
        renderEditor={(done, cancel) => <SimpleEditor initial={card.deadline.value ?? ''} type="date" done={done} cancel={cancel} />}
        missingDisplay={card.deadline.calc ? <span className="relative-unknown" data-testid="relative-unknown">{calcText(card.deadline.calc, (i) => formatDate(i, ul), ul)}</span> : undefined}
        snippetOverride={card.deadline.calc && !card.deadline.edited ? (
          <div className="calc" data-testid="snippet-deadline">
            <blockquote className="snippet"><span className="snippet-label">{t('rule_in_doc')}</span> “{card.deadline.calc.ruleSnippet}”</blockquote>
            {!card.received && (card.deadline.calc.base
              ? <blockquote className="snippet"><span className="snippet-label">{t('start_in_doc', { label: calcAnchor(card.deadline.calc, t) })}</span> “{card.deadline.calc.base.snippet}”</blockquote>
              : <p className="note">{t('no_start')}</p>)}
            {card.deadline.calc.resultIso && <div className="math" data-testid="deadline-math">{t('calculation', { calc: calcText(card.deadline.calc, (i) => formatDate(i, ul), ul) })}</div>}
          </div>
        ) : undefined}
        extra={<>{(card.otherDeadlines?.length ?? 0) > 0 && (
          <details className="seen" data-testid="other-deadlines">
            <summary>{t('other_deadlines', { n: card.otherDeadlines!.length })}</summary>
            <ul>
              {card.otherDeadlines!.map((d, i) => (
                <li key={i}>
                  {(d.iso || d.calc?.anchor === 'receipt') && <button className="btn tiny ghost" onClick={() => edit({ deadline: selectDeadline(d), received: undefined })}>{t('use')}</button>}
                  <strong>{d.iso ? datedTime(formatDate(d.iso, L), d) : t('date_unknown')}</strong> <span className="muted">“{d.snippet}”{d.calc ? ` · ${calcText(d.calc, (x) => formatDate(x, ul), ul)}` : ''}</span>
                </li>
              ))}
            </ul>
          </details>
        )}{dates.length > 0 && (
          <details className="seen">
            <summary>{t('all_dates', { n: dates.length })}</summary>
            <ul>
              {dates.map((d, i) => (
                <li key={i}>
                  <button className="btn tiny ghost" onClick={() => edit({ deadline: selectDeadline({ ...d, kind: d.kind ?? 'deadline' }), received: undefined })}>{t('use')}</button>
                  <strong>{datedTime(formatDate(d.iso, L), d)}</strong> <span className="muted">“{d.snippet}”</span>
                </li>
              ))}
            </ul>
          </details>
        )}</>}
      />

      <ReceivedBox card={card} onChange={onChange} />

      <FieldRow<Money>
        name="amount" label={t('money')} icon={<IconCoins size={16} />} hero field={amount} page={pg(card.amount.snippet)}
        copyValue={stated?.amount.toFixed(2) ?? null}
        dataValue={card.amount.value ? `${card.amount.value.amount} ${card.amount.value.currency}` : ''}
        display={card.amount.value ? formatAmount(card.amount.value, L) : null}
        onEdit={(v) => edit({ amount: { ...card.amount, fullAmount: undefined, value: v, note: undefined, edited: true } })}
        renderEditor={(done, cancel) => <MoneyEditor initial={card.amount.value} done={done} cancel={cancel} />}
        meaning={<Meaning card={card} snippet={card.amount.snippet} testid="amount" sentence={money ? t(dir.nothingDue ? 'sum_zero' : MEAN_KEY[dir.value], { amount: money }) : null} />}
        extra={<>{card.amount.value && <DirectionLine dir={dir} amountSnippet={card.amount.snippet} />}{amounts.length > 1 && (
          <details className="seen">
            <summary>{t('all_amounts', { n: amounts.length })}</summary>
            <ul>
              {amounts.map((a, i) => (
                <li key={i}>
                  <button className="btn tiny ghost" onClick={() => edit({ amount: { confidence: null, value: { amount: a.amount, currency: a.currency }, snippet: a.snippet, edited: true } })}>{t('use')}</button>
                  <strong>{formatMoney(a.amount, a.currency, L)}</strong> <span className="muted">“{a.snippet}”</span>
                </li>
              ))}
            </ul>
          </details>
        )}</>}
      />

      {type === 'medicine_label' && (
        <section className="field medicine">
          <div className="field-head"><span className="field-label">{t('label_says')}</span></div>
          {card.labelQuote?.value ? <blockquote className="snippet">“{card.labelQuote.value}”</blockquote> : <p className="notfound">{t('no_dosing_text')}</p>}
          <p className="note">{t('never_dosing')}</p>
        </section>
      )}


      {canReadReply(card, limited) && <section className="reply" data-testid="reply">
        <div className="field-label">{t('draft_reply', { lang: LANG_NAMES[card.reply.docLang] })}</div>
        {!limited && <div className="reply-goals" data-testid="reply-goals">
          <span className="small muted">{tv11(ul, 'reply_goal_label')}:</span>
          <div className="chip-row">
            {REPLY_GOAL_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`pill-btn ${(card.replyGoal ?? 'default') === opt.id ? 'active' : ''}`}
                disabled={working || busy}
                onClick={() => pickGoal(opt.id)}
                data-testid={`reply-goal-${opt.id}`}
              >
                {replyGoalLabel(opt.id, ul)}
              </button>
            ))}
          </div>
        </div>}
        <EditableText value={card.reply.docText} onSave={(x) => onChange({ ...card, reply: { ...card.reply, docText: x, edited: true } })} className="reply-text" testid="reply-doc" />
        <div className="row-btns">
          <button className="btn small secondary" onClick={() => copy('doc', card.reply.docText)}>{copied === 'doc' ? t('copied') : t('copy_lang', { lang: LANG_NAMES[card.reply.docLang] })}</button>
          {!limited && !done && <button className="btn small ghost" disabled={working || busy} onClick={markReplied} data-testid="mark-replied-btn"><IconCheck size={16} /> {tv11(ul, 'mark_replied')}</button>}
        </div>
        {card.reply.docLang !== L && (
          <>
            <div className="field-label" style={{ marginTop: 14 }}>{t('same_reply', { lang: LANG_NAMES[L] })}</div>
            <EditableText value={card.reply.userText} onSave={(x) => onChange({ ...card, reply: { ...card.reply, userText: x, edited: true } })} className="reply-text" testid="reply-user" />
            <button className="btn small ghost" onClick={() => copy('user', card.reply.userText)}>{copied === 'user' ? t('copied') : t('copy')}</button>
          </>
        )}
      </section>}
      {(card.repliedAt || card.followUpIso || showFollowUp) && (
        <section className="reply" data-testid="followup-section">
          {(card.repliedAt || card.followUpIso) && (
            <p className="small muted" style={{ margin: '0' }} data-testid="replied-log">
              {!!card.repliedAt && tv11(ul, 'replied_on', { date: formatDateShort(new Date(card.repliedAt - new Date(card.repliedAt).getTimezoneOffset() * 60000).toISOString().slice(0, 10), ul) })}
              {card.followUpIso ? ` · ${tv11(ul, 'followup_set', { date: formatDateShort(card.followUpIso, ul) })}` : ''}
            </p>
          )}
          {showFollowUp && (
            <div className="followup-box" data-testid="followup-box">
              <span className="small">{tv11(ul, 'followup_prompt')}</span>
              <div className="row-btns" style={{ marginTop: 6 }}>
                <button type="button" className="btn tiny primary" onClick={() => setFollowUp(7)} data-testid="followup-7">{tv11(ul, 'followup_7')}</button>
                <button type="button" className="btn tiny secondary" onClick={() => setFollowUp(14)} data-testid="followup-14">{tv11(ul, 'followup_14')}</button>
                <button type="button" className="btn tiny ghost" onClick={() => setFollowUp(null)} data-testid="followup-none">{tv11(ul, 'followup_none')}</button>
              </div>
            </div>
          )}
        </section>
      )}

      <div className="section-title">{t('details')}</div>
      <FieldRow<DocType>
        name="docType" label={t('doc_type')} field={card.docType} page={pg(card.docType.snippet)} dataValue={card.docType.value ?? ''}
        display={DOC_TYPE_LABEL[type][L]}
        meaning={<Meaning card={card} snippet={card.docType.snippet} testid="docType" sentence={t('mean_doctype', { type: typeLabelUi(type, ul) })} />}
        onEdit={(v) => edit({ stepsDone: [], docType: { ...card.docType, value: v ?? 'unknown', edited: true }, deadline: { ...card.deadline, kind: v === 'medicine_label' ? 'expiry' : card.deadline.kind === 'expiry' ? 'deadline' : card.deadline.kind } })}
        renderEditor={(done, cancel) => (
          <div className="editor">
            <select defaultValue={type} onChange={(e) => done(e.target.value as DocType)} autoFocus>
              {DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_TYPE_LABEL[t][L]}</option>)}
            </select>
            <div className="editor-actions"><button className="btn small ghost" onClick={cancel}>{t('cancel')}</button></div>
          </div>
        )}
      />

      <FieldRow<string>
        name="reference" label={t('reference')} field={card.reference} page={pg(card.reference.snippet)} dataValue={card.reference.value ?? ''}
        copyValue={card.reference.value}
        display={<code>{card.reference.value}</code>}
        meaning={<Meaning card={card} snippet={card.reference.snippet} testid="reference" sentence={card.reference.value ? t('mean_reference', { ref: card.reference.value }) : null} />}
        onEdit={(v) => edit({ reference: { ...card.reference, value: v, edited: true } })}
        renderEditor={(done, cancel) => <SimpleEditor initial={card.reference.value ?? ''} type="text" done={done} cancel={cancel} />}
      />

      {card.iban && (card.iban.value || card.iban.edited) && (
        <FieldRow<string>
          name="iban" label={t('iban')} icon={<IconBank size={16} />} field={{ ...card.iban, note: undefined }} page={pg(card.iban.snippet)} dataValue={card.iban.value ?? ''}
          display={<code>{card.iban.value}</code>}
          copyValue={card.iban.value ? card.iban.value.replace(/\s+/g, '') : null}
          extra={card.iban.value && <p className={`small iban-check ${validIban(card.iban.value) ? 'ok' : 'bad'}`} data-testid="iban-check">{validIban(card.iban.value) ? t('iban_valid') : t('iban_invalid')}</p>}
          onEdit={(v) => edit({ iban: { ...card.iban!, value: v, edited: true } })}
          renderEditor={(done, cancel) => <SimpleEditor initial={card.iban!.value ?? ''} type="text" done={done} cancel={cancel} />}
        />
      )}

      {!limited && <PaymentBox card={card} />}

      <FieldRow<Lang>
        name="docLanguage" label={t('doc_language')} field={card.docLanguage} dataValue={card.docLanguage.value ?? ''}
        display={card.docLanguage.value ? LANG_NAMES[card.docLanguage.value] : null}
        onEdit={(v) => edit({ docLanguage: { ...card.docLanguage, value: v, edited: true } })}
        renderEditor={(done, cancel) => (
          <div className="editor">
            <select defaultValue={card.docLanguage.value ?? 'en'} onChange={(e) => done(e.target.value as Lang)} autoFocus>
              {LANGS.map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
            </select>
            <div className="editor-actions"><button className="btn small ghost" onClick={cancel}>{t('cancel')}</button></div>
          </div>
        )}
      />

      <details className="ocr" data-testid="ocr-text">
        <summary>{t('full_text')} {card.ocrConfidence !== null && <span className="muted">{t('ocr_conf', { pct: Math.round(card.ocrConfidence) })}</span>}</summary>
        <pre>{textWithMarkers(card, (n) => t('page_n', { n })) || t('no_text_found')}</pre>
      </details>

      <HelpBox card={card} />

      <div className="disclaimer bottom" role="note"><IconAlert /> <span>{DISCLAIMER[L]}</span></div>

      <div className="actions action-bar">
        <button className="btn primary" disabled={saved || working} aria-disabled={busy || undefined} onClick={async () => { if (busy) return; setBusy(true); setSaveError(null); try { await onSave(); tapFeedback(); } catch (e) { setSaveError(t('save_error', { msg: e instanceof Error ? e.message : String(e) })); } finally { setBusy(false); } }} data-testid="save-btn">{saved ? <><IconCheck /> {t('saved')}</> : t('save_card')}</button>
        <button className="btn secondary" disabled={busy} onClick={proOnly(async () => { setBusy(true); setSaveError(null); try { await (await loadPdf()).exportPdf(card, thumbnail, ul, await preparePdfPhotos()); } catch (e) { setSaveError(t('err_pdf', { msg: e instanceof Error ? e.message : String(e) })); } finally { setBusy(false); } })} data-testid="pdf-btn" aria-label={t('export_pdf')}>{limited ? <IconStar size={18} /> : <IconDownload size={18} />} {t('pdf')}</button>
        <button className="btn ghost" onClick={onNew} data-testid="new-btn"><IconPlus size={18} /> {t('new_scan')}</button>
      </div>
      {saveError && <div className="alert error" role="alert" data-testid="save-error">{saveError}</div>}
      {wall && <Paywall onClose={() => setWall(false)} />}
    </article>
  );
}

function MoneyEditor({ initial, done, cancel }: { initial: Money | null; done: (v: Money | null) => void; cancel: () => void }) {
  const t = useT();
  const [amt, setAmt] = useState(initial ? String(initial.amount) : '');
  const [invalid, setInvalid] = useState(false);
  const [cur, setCur] = useState(initial?.currency ?? 'EUR');
  return (
    <div className="editor">
      <div className="money-edit">
        <input inputMode="decimal" value={amt} aria-invalid={invalid} onChange={(e) => { setAmt(e.target.value); setInvalid(false); }} placeholder="0.00" autoFocus />
        <select value={cur} onChange={(e) => setCur(e.target.value)}>
          {[...new Set([cur, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      {invalid && <p className="alert error small" role="alert">{t('pq_err_amount')}</p>}
      <div className="editor-actions">
        <button className="btn small primary" onClick={() => {
          if (!amt.trim()) return done(null);
          const amount = parseManualAmount(amt);
          if (amount === null) return setInvalid(true);
          done({ amount, currency: cur });
        }}>{t('save')}</button>
        <button className="btn small ghost" onClick={cancel}>{t('cancel')}</button>
      </div>
    </div>
  );
}

function EditableText({ value, onSave, className, testid }: { value: string; onSave: (t: string) => void; className: string; testid?: string }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  useUpdateBlocker(editing);
  const [v, setV] = useState(value);
  if (editing) {
    return (
      <div className="editor">
        <textarea value={v} onChange={(e) => setV(e.target.value)} rows={6} autoFocus />
        <div className="editor-actions">
          <button className="btn small primary" onClick={() => { onSave(v); setEditing(false); }}>{t('save')}</button>
          <button className="btn small ghost" onClick={() => { setV(value); setEditing(false); }}>{t('cancel')}</button>
        </div>
      </div>
    );
  }
  return (
    <button className={`textblock ${className}`} onClick={() => { setV(value); setEditing(true); }} data-testid={testid}>
      {value}<span className="sr-only"> ({t('tap_to_edit')})</span><span className="edit-hint" aria-hidden> ✎</span>
    </button>
  );
}
