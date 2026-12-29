import { isCardDone, cardStatus } from './saved';
import { statusLabel, tv11, renewalCategoryLabel } from './v11-copy';
import type { RenewalItem } from './renewals';
import { jsPDF } from 'jspdf';
import { aiAvailable } from './ai-flag';
import { isNative } from './native';
import type { ActionCard, Field, SavedCard } from './types';
import { LANG_NAMES } from './types';
import { DISCLAIMER, DOC_TYPE_LABEL, formatDate, formatAmount } from './templates';
import { daysUntil } from './extract';
import type { Confidence, Lang } from './types';
import { makeT, type Key } from './i18n';
const CONF_KEY: Record<Confidence, Key> = { high: 'conf_high', medium: 'conf_medium', low: 'conf_low' };
import { calcText } from './extract/relative';
import { DIR_KEY, moneyDirection, needsChecking } from './trust';
import { stepsFor } from './steps';

// Helvetica's WinAnsi repertoire, including the CP1252 punctuation mapped by jsPDF.
export const needsUnicode = (s: string) => /[^\t\r\n -~\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/u.test(s);

function canvasContext() {
  if (typeof document === 'undefined') return null;
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx?.measureText) return ctx;
  } catch { /* report allocation failure below */ }
  throw new Error('Cannot export Unicode text because the browser could not create a 2D canvas.');
}

// Measure shaped runs, breaking long words and unspaced CJK only at grapheme boundaries.
function* wrapUnicode(s: string, ctx: CanvasRenderingContext2D, width: number) {
  let line = '';
  for (const word of s.split(/(\s+)/u)) {
    if (ctx.measureText(line + word).width <= width) { line += word; continue; }
    if (line) { yield line; line = ''; }
    if (ctx.measureText(word).width <= width) { line = word; continue; }
    const parts = typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word), part => part.segment)
      : Array.from(word);
    for (const part of parts) {
      if (line && ctx.measureText(line + part).width > width) { yield line; line = ''; }
      line += part;
    }
  }
  if (line) yield line;
}

function writeLines(doc: jsPDF, value: string, x: number, width: number, nextBaseline: () => number) {
  const size = doc.getFontSize();
  const scale = 4; // 288 dpi
  const pixelsPerMm = scale * 72 / 25.4;
  let ctx: CanvasRenderingContext2D | null | undefined;
  for (const paragraph of value.split(/\r\n?|\n/)) {
    const unicode = needsUnicode(paragraph);
    if (unicode) ctx ??= canvasContext();
    if (!unicode || !ctx) {
      // Headless environments without canvas: preserve unsupported code points as readable escapes.
      const safe = unicode ? Array.from(paragraph, c => needsUnicode(c)
        ? 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0') : c).join('') : paragraph;
      for (const line of doc.splitTextToSize(safe, width)) doc.text(line, x, nextBaseline());
      continue;
    }
    const em = size * scale;
    ctx.canvas.width = Math.ceil(width * pixelsPerMm);
    ctx.canvas.height = Math.ceil(em * 1.7);
    ctx.font = doc.getFont().fontStyle + ' ' + em + 'px system-ui, sans-serif';
    ctx.fillStyle = doc.getTextColor();
    const firstLetter = paragraph.match(/\p{L}/u)?.[0] ?? '';
    const rtl = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(firstLetter);
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = 'start';
    for (const line of wrapUnicode(paragraph, ctx, ctx.canvas.width - 8)) {
      const y = nextBaseline();
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.fillText(line, rtl ? ctx.canvas.width - 4 : 4, em * 1.2);
      doc.addImage(ctx.canvas.toDataURL('image/png'), 'PNG', x, y - em * 1.2 / pixelsPerMm,
        width, ctx.canvas.height / pixelsPerMm, undefined, 'FAST');
    }
  }
}

/** Build a PDF of the card incl. source snippets, confidence and the disclaimer. Labels follow the interface
 *  language `ul`; card contents keep the card's own language. */
export function cardToPdf(card: ActionCard, thumbnail?: string, ul: Lang = 'en', photos: string[] = [], into?: jsPDF): jsPDF {
  const t = makeT(ul);
  const doc = into ?? new jsPDF({ unit: 'mm', format: 'a4' });
  if (into) doc.addPage();
  const L = card.userLanguage;
  const W = 210, M = 16, CW = W - 2 * M;
  let y = 18;
  const thumbWidth = 40, thumbHeight = thumbWidth * 1.3;
  let thumbnailBottom = 0;
  const ensure = (h: number) => { if (y + h > 282) { doc.addPage(); y = 18; thumbnailBottom = 0; } };
  const text = (s: string, size = 10, style: 'normal' | 'bold' | 'italic' = 'normal', color: [number, number, number] = [20, 20, 20]) => {
    doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color);
    // Keep the whole paragraph clear of the thumbnail, including rasterized lines.
    writeLines(doc, s, M, y < thumbnailBottom ? CW - thumbWidth - 4 : CW, () => {
      ensure(size * 0.5);
      y += size * 0.5;
      return y - size * 0.14;
    });
  };
  const head = (k: string) => text(k.toLocaleUpperCase(ul), 8, 'bold', [90, 90, 90]);

  doc.setFillColor(15, 76, 92); doc.rect(0, 0, W, 12, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
  doc.text('LetterScan', M, 8);
  doc.setFont('helvetica', 'normal'); doc.text(new Date(card.createdAt).toLocaleString(ul).replaceAll('\u202f', ' '), W - M, 8, { align: 'right' });

  // Disclaimer box at the top (card language, plus English if different)
  doc.setFillColor(255, 243, 205); doc.rect(M, y - 2, CW, L !== 'en' ? 12 : 8, 'F');
  text(DISCLAIMER[L], 9.5, 'bold', [110, 70, 0]);
  if (L !== 'en') text(DISCLAIMER.en, 8.5, 'normal', [110, 70, 0]);
  y += 4;

  if (thumbnail && !card.manual) {
    try {
      doc.addImage(thumbnail, 'JPEG', W - M - thumbWidth, y, thumbWidth, thumbHeight);
      thumbnailBottom = y + thumbHeight + 2;
    } catch { /* omit invalid thumbnail */ }
  }
  const field = (label: string, f: Field<unknown>, shown: string) => {
    ensure(18);
    head(label);
    text(f.value === null ? t('not_found') : shown, 13, 'bold', f.value === null ? [150, 150, 150] : [20, 20, 20]);
    if (f.confidence) text(t('pdf_conf', { v: t(CONF_KEY[f.confidence]) }) + (f.edited ? t('pdf_edited') : ''), 8.5, 'normal', [90, 90, 90]);
    if (f.snippet) text(t('pdf_source', { v: f.snippet }), 8.5, 'italic', [60, 60, 60]);
    if (f.note) text(f.note, 8, 'normal', [120, 90, 30]);
    y += 3;
  };
  const type = card.docType.value ?? 'unknown';
  field(t('doc_type'), card.docType, DOC_TYPE_LABEL[type][L]);
  field(t('doc_language'), card.docLanguage, card.docLanguage.value ? LANG_NAMES[card.docLanguage.value] : '');
  const dlLabel = t(card.deadline.kind === 'expiry' ? 'expiry' : card.deadline.kind === 'appointment' ? 'appointment' : 'deadline');
  const days = card.deadline.value ? daysUntil(card.deadline.value) : 0;
  const today = new Date().toLocaleDateString(ul);
  field(dlLabel, card.deadline.calc && !card.deadline.edited ? { ...card.deadline, snippet: null } : card.deadline, card.deadline.value ? isCardDone(card) ? formatDate(card.deadline.value, L) + ' · ' + statusLabel(cardStatus(card), ul) : `${formatDate(card.deadline.value, L)} (${days >= 0 ? t('pdf_days_left', { n: days, date: today }) : t('pdf_days_ago', { n: -days, date: today })})` : '');
  if (card.received) text(t('pdf_received', { date: formatDate(card.received.iso, L) }), 8.5, 'italic', [60, 60, 60]);
  if (card.deadline.calc && !card.deadline.edited) {
    const c = card.deadline.calc;
    text(`${t('rule_in_doc')} "${c.ruleSnippet}"`, 8.5, 'italic', [60, 60, 60]);
    if (!card.received) text(c.base ? `${t('start_in_doc', { label: c.base.label })} "${c.base.snippet}"` : t('pdf_no_start'), 8.5, 'italic', [60, 60, 60]);
    text(t('calculation', { calc: calcText(c, (i) => formatDate(i, L)) }), 9, 'bold', [15, 76, 92]);
    y += 3;
  }
  for (const o of card.otherDeadlines ?? []) text(t('pdf_other', { v: `${o.iso ? formatDate(o.iso, L) : t('date_unknown')} - "${o.snippet}"${o.calc ? ' (' + calcText(o.calc, (i) => formatDate(i, L)) + ')' : ''}` }), 8, 'normal', [90, 90, 90]);
  field(t('money'), card.amount, card.amount.value ? formatAmount(card.amount.value, L) : '');
  const dir = moneyDirection(card);
  if (card.amount.value) {
    text(`${t('dir_label')}: ${t(DIR_KEY[dir.value])}${dir.confidence ? ' - ' + t('pdf_conf', { v: t(CONF_KEY[dir.confidence]) }) : ''}`, 10, 'bold', [15, 76, 92]);
    if (dir.snippet) text(t('pdf_source', { v: dir.snippet }), 8.5, 'italic', [60, 60, 60]);
    y += 3;
  }
  if (dir.noPayment) { text(`${t('no_payment')} "${dir.noPayment}"`, 9, 'normal', [60, 60, 60]); y += 3; }
  field(t('reference'), card.reference, card.reference.value ?? '');
  if (card.iban?.value) field(t('iban'), card.iban, card.iban.value);
  if (card.labelQuote?.value) field(t('label_says'), card.labelQuote, card.labelQuote.value);

  ensure(20); y += 2;
  head(t('next_action'));
  text(card.nextAction.text, 12, 'bold');
  y += 4;
  head(t('pdf_steps'));
  stepsFor(card).forEach((s, i) => text(`${card.stepsDone?.includes(i) ? '[x]' : '[  ]'} ${s}`, 10));
  y += 4;
  const checks = needsChecking(card, dir);
  head(t('pdf_check'));
  if (!checks.length) text(t('check_none'), 9.5);
  for (const k of checks) text(`- ${t(k)}`, 9.5, 'normal', [110, 70, 0]);
  y += 4;
  head(t('draft_reply', { lang: LANG_NAMES[card.reply.docLang] }));
  text(card.reply.docText, 10);
  y += 3;
  if (card.reply.docLang !== L) {
    head(t('pdf_reply_same', { lang: LANG_NAMES[L] }));
    text(card.reply.userText, 10);
    y += 3;
  }
  text(`${t('pdf_mode', { v: card.mode === 'ai' && aiAvailable() ? 'AI (xAI)' : t('mode_rules') })}${card.modeNote ? ' - ' + card.modeNote : ''}. ${t('pdf_ocr', { v: card.ocrConfidence !== null ? Math.round(card.ocrConfidence) + '%' : 'n/a' })}.`, 8, 'normal', [100, 100, 100]);
  y += 4;
  ensure(14);
  head(t('pdf_full_text'));
  text(card.ocrText || '(empty)', 8, 'normal', [60, 60, 60]);
  y += 4;
  text(DISCLAIMER[L], 9, 'bold', [110, 70, 0]);
  // photos of every page, one per PDF page, so the original travels with the card
  photos.forEach((src, i) => {
    doc.addPage(); y = 18;
    head(`${t('pdf_photos')} · ${t('page_n', { n: i + 1 })}`);
    try {
      const p = doc.getImageProperties(src);
      const maxW = CW, maxH = 282 - y - 4;
      const k = Math.min(maxW / p.width, maxH / p.height);
      doc.addImage(src, 'JPEG', M, y + 2, p.width * k, p.height * k);
    } catch { text('(image could not be added)', 9); }
  });
  return doc;
}

export async function exportPdf(card: ActionCard, thumbnail?: string, ul: Lang = 'en', photos: string[] = []) {
  const doc = cardToPdf(card, thumbnail, ul, photos);
  const name = `letterscan-${new Date(card.createdAt).toISOString().slice(0, 10)}-${card.id.slice(-4)}.pdf`;
  const blob = doc.output('blob');
  if (isNative()) return (await import('./native')).nativeShareFile(blob, name);
  const file = new File([blob], name, { type: 'application/pdf' });
  // iOS / Android: share sheet lets the user save to Files or send it. Fallback: download.
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'LetterScan' }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}

/** Pro: several cards in one PDF. Cover page lists every card (type, deadline, amount) sorted by deadline (cards
 *  without a deadline last); then each card exactly as its own PDF (same code as cardToPdf, thumbnail, no page photos). */
export function cardsToPdf(cards: SavedCard[], ul: Lang = 'en', now = new Date(), renewals: RenewalItem[] = []): jsPDF {
  const t = makeT(ul);
  const sorted = [...cards].sort((a, b) => {
    const x = a.card.deadline.value, y = b.card.deadline.value;
    return x && y ? x.localeCompare(y) || a.createdAt - b.createdAt : x ? -1 : y ? 1 : a.createdAt - b.createdAt;
  });
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 16;
  doc.setFillColor(15, 76, 92); doc.rect(0, 0, W, 12, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('LetterScan', M, 8);
  doc.setFont('helvetica', 'normal'); doc.text(now.toLocaleString(ul).replaceAll('\u202f', ' '), W - M, 8, { align: 'right' });
  let y = 26;
  doc.setTextColor(20, 20, 20); doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text(t('bundle_cover_title'), M, y); y += 8;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90, 90, 90); doc.text(t('bundle_cover_count', { n: sorted.length }), M, y); y += 10;
  const cols = [M, M + 82, M + 130];
  const headRow = () => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(90, 90, 90);
    [t('doc_type'), t('deadline'), t('money')].forEach((h, i) => doc.text(h.toLocaleUpperCase(ul), cols[i], y));
    y += 2; doc.setDrawColor(200, 200, 200); doc.line(M, y, W - M, y); y += 5;
  };
  headRow();
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(20, 20, 20);
  sorted.forEach((s, i) => {
    if (y > 280) { doc.addPage(); y = 20; headRow(); doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(20, 20, 20); }
    const c = s.card, L = c.userLanguage;
    const type = DOC_TYPE_LABEL[c.docType.value ?? 'unknown'][L];
    doc.text(`${i + 1}. ${type}`.slice(0, 44), cols[0], y);
    doc.text(c.deadline.value ? formatDate(c.deadline.value, L) : t('not_found'), cols[1], y);
    const amount = c.amount.value ? formatAmount(c.amount.value, L) : '-';
    writeLines(doc, amount, cols[2], W - M - cols[2], () => {
      if (y > 280) { doc.addPage(); y = 20; }
      y += 7;
      return y - 7;
    });
  });
  if (renewals.length) {
    doc.addPage();
    y = 22;
    doc.setFontSize(16).text(tv11(ul, 'renewals_title'), M, y);
    y += 10;
    doc.setFontSize(11);
    for (const r of renewals) {
      const lines = [r.title, renewalCategoryLabel(r.category, ul), r.issuer, r.documentNumber,
        tv11(ul, 'renewal_actby') + ' ' + r.actByDate, tv11(ul, 'renewal_expiry') + ' ' + r.expiryDate,
        r.status, r.notes].filter(Boolean).join('\n');
      writeLines(doc, lines, M, W - 2 * M, () => {
        if (y > 280) { doc.addPage(); y = 20; }
        y += 6;
        return y - 6;
      });
      y += 5;
    }
  }
  for (const s of sorted) cardToPdf(s.card, s.thumbnail || undefined, ul, [], doc);
  return doc;
}

export async function exportBundlePdf(cards: SavedCard[], ul: Lang = 'en', renewals: RenewalItem[] = []) {
  const doc = cardsToPdf(cards, ul, new Date(), renewals);
  const d = new Date(); const day = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const { deliverFile } = await import('./backup');
  return deliverFile(doc.output('blob'), `LetterScan-cards-${day}.pdf`);
}
