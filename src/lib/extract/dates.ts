import { hotelActionDate, hotelStatus } from './hotel';
import type { ActionCard, Confidence, DateSeen, DeadlineCalc, DeadlineKind, DocType, Field, OtherDeadline } from '../types';
import { findRelativeDeadlines } from './relative';
import { execBounded, fold, foldDoc, registerVocab, usesUsDates, phraseRe, nearestCueBefore, snippetFor, lines, lineAt } from './normalize';

// Month names (folded) in en, de, fr, es, it, pt, incl. common abbreviations.
const MONTHS: [string, number][] = [];
const add = (m: number, ...names: string[]) => names.forEach((n) => MONTHS.push([n, m]));
add(1, 'january', 'jan', 'januar', 'janner', 'janvier', 'janv', 'enero', 'ene', 'gennaio', 'gen', 'janeiro');
add(2, 'february', 'feb', 'februar', 'feber', 'fevrier', 'fevr', 'fev', 'febrero', 'febbraio', 'fevereiro');
add(3, 'march', 'mar', 'marz', 'maerz', 'mars', 'marzo', 'marco');
add(4, 'april', 'apr', 'avril', 'avr', 'abril', 'abr', 'aprile');
add(5, 'may', 'mai', 'mayo', 'maggio', 'mag', 'maio');
add(6, 'june', 'jun', 'juni', 'juin', 'junio', 'giugno', 'giu', 'junho');
add(7, 'july', 'jul', 'juli', 'juillet', 'juil', 'julio', 'luglio', 'lug', 'julho');
add(8, 'august', 'aug', 'aout', 'agosto', 'ago');
add(9, 'september', 'sept', 'sep', 'septembre', 'septiembre', 'setiembre', 'settembre', 'set', 'setembro');
add(10, 'october', 'oct', 'oktober', 'okt', 'octobre', 'octubre', 'ottobre', 'ott', 'outubro', 'out');
add(11, 'november', 'nov', 'novembre', 'noviembre', 'novembro');
add(12, 'december', 'dec', 'dezember', 'dez', 'decembre', 'diciembre', 'dic', 'dicembre', 'dezembro');
const MONTH_MAP = new Map(MONTHS);
registerVocab(MONTH_MAP.keys()); // lets foldDoc repair misread month names ("rovembre" -> "novembre")
const MONTH_ALT = [...MONTH_MAP.keys()].sort((a, b) => b.length - a.length).join('|');

export interface DateCand { iso: string; start: number; end: number; raw: string; precision: 'day' | 'month'; ambiguous: boolean; repaired?: string }

// Digits Tesseract commonly confuses on blurry photos.
const CONFUSE: Record<string, string> = { '0': '689', '1': '74', '2': '7', '3': '8', '5': '6', '6': '058', '7': '12', '8': '036', '9': '08' };
/** All strings that differ from s by exactly one commonly-confused digit. */
function oneDigitVariants(s: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i++) for (const r of CONFUSE[s[i]] ?? '') out.push(s.slice(0, i) + r + s.slice(i + 1));
  return out;
}

function valid(y: number, m: number, d: number) {
  if (m < 1 || m > 12 || d < 1 || y < 1990 || y > 2100) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const yr = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));

/** Fix common OCR confusions inside digit groups (O->0, l/I->1) without changing length. */
function digitFix(f: string): string {
  return f.replace(/(\d)[oO](?=\d)|(\d[./-])[oO]|[oO](?=\d[./-]\d)/g, (_m, digit, group) => (digit ?? group ?? '') + '0')
    .replace(/(\d)[lI|](?=\d)/g, (_m, digit) => digit + '1');
}

export function findDates(text: string, opts: { englishUS?: boolean; repairYears?: boolean } = {}): DateCand[] {
  const f = digitFix(foldDoc(text));
  const out: DateCand[] = [];
  const taken: [number, number][] = [];
  const push = (c: DateCand) => {
    if (taken.some(([a, b]) => c.start < b && c.end > a)) return;
    taken.push([c.start, c.end]);
    out.push(c);
  };
  let m: RegExpExecArray | null;
  // 1) ISO yyyy-mm-dd
  const reIso = /(^|\D)((?:19|20)\d{2})[-./](\d{1,2})[-./](\d{1,2})(?!\d)/g;
  while ((m = execBounded(reIso, f))) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    if (valid(y, mo, d)) push({ iso: iso(y, mo, d), start: m.index, end: m.index + m[0].length, raw: text.slice(m.index, m.index + m[0].length), precision: 'day', ambiguous: false });
  }
  const reChinese = /(^|\D)((?:19|20)\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日/g;
  while ((m = execBounded(reChinese, f))) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    if (valid(y, mo, d)) push({ iso: iso(y, mo, d), start: m.index, end: m.index + m[0].length, raw: text.slice(m.index, m.index + m[0].length), precision: 'day', ambiguous: false });
  }
  // 2) written: 7 novembre 2026 / 15 de octubre de 2026 / 30. Oktober 2026 / 26 October 2026 / 12 Oct 2026
  const reW = new RegExp(`(^|\\D)(\\d{1,2})(?:\\.|º|°|er|st|nd|rd|th)?\\s*(?:de\\s+|of\\s+)?(${MONTH_ALT})\\.?,?\\s*(?:de\\s+|del\\s+)?((?:19|20)\\d{2})(?!\\d)`, 'g');
  while ((m = execBounded(reW, f))) {
    const [d, mo, y] = [+m[1], MONTH_MAP.get(m[2])!, +m[3]];
    if (valid(y, mo, d)) push({ iso: iso(y, mo, d), start: m.index, end: m.index + m[0].length, raw: text.slice(m.index, m.index + m[0].length), precision: 'day', ambiguous: false });
  }
  // 3) English: October 26, 2026 / Oct 26 2026
  const reE = new RegExp(`(^|[^a-z])(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+((?:19|20)\\d{2})(?!\\d)`, 'g');
  while ((m = execBounded(reE, f))) {
    const [mo, d, y] = [MONTH_MAP.get(m[1])!, +m[2], +m[3]];
    if (valid(y, mo, d)) push({ iso: iso(y, mo, d), start: m.index, end: m.index + m[0].length, raw: text.slice(m.index, m.index + m[0].length), precision: 'day', ambiguous: false });
  }
  // 4) numeric d.m.y / d/m/y / d-m-y (2- or 4-digit year)
  const reN = /(^|[^\d.,/])(\d{1,2})\s?([./-])\s?(\d{1,2})\s?\3\s?((?:19|20)?\d{2})(?![\d])/g;
  while ((m = execBounded(reN, f))) {
    const a = +m[1], b = +m[3], y = yr(m[4]);
    let d = a, mo = b, ambiguous = false;
    if (a <= 12 && b <= 12 && a !== b) {
      ambiguous = true; // could be dd/mm or mm/dd
      if (opts.englishUS && m[2] === '/') { d = b; mo = a; }
    } else if (b > 12 && a <= 12) { d = b; mo = a; }
    if (valid(y, mo, d)) push({ iso: iso(y, mo, d), start: m.index, end: m.index + m[0].length, raw: text.slice(m.index, m.index + m[0].length), precision: 'day', ambiguous });
  }
  // 5) month/year only (typical medicine expiry: EXP 03/2028, 2028-03) -> last day of month
  const reMY = /(^|[^\d./-])(\d{1,2})\s?[./-]\s?((?:19|20)\d{2})(?![\d./-])/g;
  while ((m = execBounded(reMY, f))) {
    let mo = +m[1], repaired: string | undefined;
    const y = +m[2];
    if (mo > 12) {
      // "EXP 62/2028": an impossible month with exactly one plausible one-digit OCR correction -> use it, flagged
      const fixes = [...new Set(oneDigitVariants(m[1].padStart(2, '0')).map(Number).filter((v) => v >= 1 && v <= 12))];
      if (fixes.length === 1) { repaired = `month read as ${m[1]}, probably ${String(fixes[0]).padStart(2, '0')}`; mo = fixes[0]; }
    }
    if (mo >= 1 && mo <= 12) push({ iso: iso(y, mo, lastDay(y, mo)), start: m.index, end: m.index + m[0].length, raw: text.slice(m.index, m.index + m[0].length), precision: 'month', ambiguous: false, repaired });
  }
  const reYM = /(^|[^\d./-])((?:19|20)\d{2})\s?[./-]\s?(\d{1,2})(?![\d./-])/g;
  while ((m = execBounded(reYM, f))) {
    const y = +m[1], mo = +m[2];
    if (mo >= 1 && mo <= 12) push({ iso: iso(y, mo, lastDay(y, mo)), start: m.index, end: m.index + m[0].length, raw: text.slice(m.index, m.index + m[0].length), precision: 'month', ambiguous: false });
  }
  // written month + year only: "EXP: MAR 2028"
  const reWMY = new RegExp(`(^|[^a-z\\d])(${MONTH_ALT})\\.?\\s*((?:19|20)\\d{2})(?!\\d)`, 'g');
  while ((m = execBounded(reWMY, f))) {
    const mo = MONTH_MAP.get(m[1])!, y = +m[2];
    push({ iso: iso(y, mo, lastDay(y, mo)), start: m.index, end: m.index + m[0].length, raw: text.slice(m.index, m.index + m[0].length), precision: 'month', ambiguous: false });
  }
  if (opts.repairYears !== false) repairYears(out, f);
  return out.sort((a, b) => a.start - b.start);
}

/**
 * A year far from the document's usual year ("2076" on a letter full of 2026 dates) is most likely an OCR digit
 * misread. If exactly one one-digit correction lands near the usual year, use it and flag the date as repaired.
 */
function repairYears(cands: DateCand[], f: string) {
  const years = cands.map((c) => +c.iso.slice(0, 4));
  const count = new Map<number, number>();
  for (const y of years) count.set(y, (count.get(y) ?? 0) + 1);
  const [anchor, n] = [...count.entries()].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  if (!anchor || n < 2) return; // need at least two dates agreeing on the year
  for (const c of cands) {
    const y = +c.iso.slice(0, 4);
    if (Math.abs(y - anchor) <= 5) continue;
    // An explicitly labelled end date can legitimately be many years after issue.
    const label = nearestCueBefore(f, c.start, reExpiry, 60);
    if (label && /^[^0-9;!?]*$/.test(f.slice(label.start, c.start))) continue;
    const fixes = [...new Set(oneDigitVariants(String(y)).map(Number).filter((v) => v >= anchor - 1 && v <= anchor + 3))];
    if (fixes.length !== 1) continue;
    const [, mo, d] = c.iso.split('-').map(Number);
    if (!valid(fixes[0], mo, d)) continue;
    c.repaired = `year read as ${y}, probably ${fixes[0]}`;
    c.iso = `${fixes[0]}${c.iso.slice(4)}`;
  }
}

// ---- deadline cues (folded) ----
const DEADLINE_CUES = [
  // en
  'until', 'by', 'before', 'no later than', 'not later than', 'due', 'due date', 'due by', 'deadline', 'payable by', 'pay by', 'latest',
  // de
  'bis', 'bis zum', 'bis spatestens', 'spatestens', 'spatestens am', 'spatestens bis', 'zahlbar bis', 'frist', 'zahlungsfrist', 'fallig am', 'fallig',
  // fr
  'avant', 'avant le', 'au plus tard', 'au plus tard le', 'jusqu\'au', 'jusqu au', 'date limite', 'd\'ici le', 'echeance', 'a regler avant', 'delai',
  // es
  'antes', 'antes de', 'antes del', 'a mas tardar', 'hasta', 'hasta el', 'plazo', 'fecha limite', 'vence', 'vencimiento',
  // it
  'entro', 'entro il', 'entro e non oltre', 'scadenza', 'termine', 'non oltre', 'prima del',
  // pt
  'ate', 'ate ao dia', 'ate dia', 'prazo', 'o mais tardar', 'data limite', 'antes de',
  // Reading languages. Keep payment phrases specific (e.g. Polish "do" alone is ambiguous).
  'son ödeme tarihi', 'en geç', 'son tarih', 'vade tarihi', 'ödeme tarihi',
  'termin płatności', 'płatne do', 'do dnia', 'nie później niż', 'zapłatę do', 'zapłacić do',
  'termen de plată', 'data scadentă', 'scadență', 'până la', 'cel târziu',
  'hạn thanh toán', 'ngày đến hạn', 'chậm nhất', 'trước ngày',
  'takdang petsa', 'huling araw ng pagbabayad', 'magbayad bago', 'magbayad hanggang',
  'срок оплаты', 'оплатить до', 'оплатите до', 'не позднее',
  'термін оплати', 'строк оплати', 'сплатити до', 'сплатіть до', 'не пізніше',
  'تاريخ الاستحقاق', 'آخر موعد', 'الدفع قبل', 'موعد السداد',
  'مهلت پرداخت', 'تاریخ سررسید', 'تا تاریخ', 'ادائیگی کی آخری تاریخ', 'آخری تاریخ',
  'अंतिम तिथि', 'देय तिथि', 'अंतिम तारीख',
  // v1: utility / direct-debit dates (from the v1 tuning docs)
  'fecha de cargo', 'fallig zum',
];
const EXPIRY_CUES = [
  'expires', 'expires on', 'expiration date', 'expiration', 'valid until', 'valid through', 'valid thru', 'valid to', 'validity period', 'validity', 'validity end',
  'contract-end date', 'contract end date', 'contract end', 'contract ends', 'end of contract', 'end of the contract', 'lease ends', 'lease end date', 'contract expiry', 'validity end date', 'validity date',
  'gultig bis', 'vertragsende', 'valable jusqu au', "valable jusqu'au", 'fin du contrat', 'valido hasta', 'fin del contrato',
  'valido fino al', 'fine contratto', 'valido ate', 'fim do contrato',
  'exp', 'expiry', 'expiry date', 'use by', 'use before', 'best before', 'verwendbar bis', 'verw. bis', 'verw bis', 'haltbar bis', 'verfall', 'a utiliser avant', 'utiliser avant', 'peremption', 'date de peremption', 'cad', 'caducidad', 'fecha de caducidad', 'scad', 'scadenza', 'da usare entro', 'val', 'validade', 'prazo de validade', 'usar antes de'];
const WEAK_APPT_CUES = ['el dia', 'il giorno', 'o dia', 'le jour', 'on the day', 'am tag'];
const APPOINTMENT_CUES = ['agendamento', 'marcacao', 'appointment', 'interview', 'termin', 'vorsprache', 'rendez-vous', 'convocation', 'cita', 'cita previa', 'appuntamento', 'colloquio', 'marcada para', 'entrevista', 'agendado para', 'agendada para'];
const NEGATIVE_CUES = [
  'tatzeit', 'tattag', 'tatdatum', 'datum des bescheids', 'bescheiddatum', 'ausgestellt', 'ausgestellt am', 'ausstellungsdatum', 'datum', 'geburtsdatum', 'geboren', 'abflug', 'ankunft', 'anreise', 'abreise', 'einzug',
  'date of issue', 'issued', 'issued on', 'date of birth', 'born', 'departure', 'arrival', 'check-in', 'check-out', 'move-in date', 'offence date', 'date of offence', 'dated', 'date',
  'date d\'emission', 'emis le', 'ne le', 'date de naissance', 'depart', 'arrivee', 'date de l\'infraction', 'fait le',
  'fecha de emision', 'fecha de entrada', 'fecha de nacimiento', 'fecha', 'salida', 'llegada', 'fecha de la denuncia',
  'data di emissione', 'data di nascita', 'arrivo', 'partenza', 'data del verbale', 'emesso il',
  'data de emissao', 'data de nascimento', 'partida', 'chegada', 'data',
];
const reDeadline = phraseRe(DEADLINE_CUES.map(fold));
const reExpiry = phraseRe(EXPIRY_CUES);
const reExplicitAppt = phraseRe(APPOINTMENT_CUES);
const reAppt = phraseRe([...APPOINTMENT_CUES, 'scheduled for']);
const PAYMENT_CONTEXT = /\b(?:payments?|direct debit|charges?|billing|withdrawals?|transfers?|debits?)\b/;
const reWeakAppt = phraseRe(WEAK_APPT_CUES);
const reNeg = phraseRe(NEGATIVE_CUES);

function prox(dist: number): number {
  if (dist <= 12) return 1;
  if (dist <= 30) return 0.8;
  if (dist <= 60) return 0.5;
  return 0.25;
}

export interface DeadlineResult { field: ActionCard['deadline']; seen: DateSeen[]; others: OtherDeadline[] }

// Read only the time attached to this date, never office hours elsewhere on the page.
function appointmentTime(tail: string) {
  // Vision/table reading order can put the date, then a date label, then the clock,
  // and only afterwards the time label: "25 de febrero de 2027\nFecha:\n09:40\nHora:".
  const swapped = /^\s*\n\s*(?:fecha|date|datum|data)\s*:\s*\n\s*([01]?\d|2[0-3])\s*[:h.]\s*([0-5]\d)(?!\.\d)\s*\n\s*(?:hora|heure|time|uhrzeit|orario|ora)\b/.exec(tail);
  if (swapped) {
    const value = pad(+swapped[1]) + ':' + swapped[2];
    return { value, length: swapped[0].length };
  }
  // Only bridge isolated OCR glyphs when an explicit time label follows.
  const prefix = /^[\s,|/-]*(?:(?:[a-z0-9][\s,|/-]+){0,4}(?:alle\s+ore|a\s+las|time|uhrzeit|hora|heure|orario|ora|ore|at|um|alle|as|a)\s*:?\s*(?=\d))?/.exec(tail)![0];
  if (prefix.length > 48 || (prefix.match(/\n/g)?.length ?? 0) > 1) return;
  const match = /^([01]?\d|2[0-3])[ \t]*(?:[:h.][ \t]*([0-5]\d)(?!\.\d)(?:[ \t]*([ap]\.?[ \t]*m|uhr|h))?|(?:uhr|h)(?![ \t]*\d))\b/.exec(tail.slice(prefix.length));
  if (!match) return;
  const [, hour, minute = '00', suffix] = match;
  const meridian = suffix?.[0] === 'a' || suffix?.[0] === 'p' ? suffix[0] : undefined;
  if (meridian && (+hour > 12 || !+hour)) return;
  const value = pad(meridian ? +hour % 12 + (meridian === 'p' ? 12 : 0) : +hour) + ':' + minute;
  return { value, length: prefix.length + match[0].length };
}

function findAbsoluteDeadline(text: string, docType: DocType, cands: DateCand[], cancelled: boolean): { field: ActionCard['deadline']; score: number; seen: DateSeen[] } {
  const f = digitFix(foldDoc(text));
  const ls = lines(text);
  const byDate = new Map<DateCand, DateSeen>(cands.map(c => [c, { iso: c.iso, snippet: snippetFor(text, c.start, c.end), precision: c.precision }]));
  const seen = [...byDate.values()];
  const notFound = { field: { value: null, snippet: null, confidence: null, kind: (docType === 'medicine_label' ? 'expiry' : 'deadline') as DeadlineKind }, seen, score: 0 };
  if (cancelled) {
    cands = cands.filter(c => c.precision === 'day' && hotelActionDate(text.slice(0, c.start)));
  }
  if (!cands.length) return notFound;

  type Scored = { c: DateCand; score: number; kind: DeadlineKind; cueStart?: number; dist: number; cue?: string; time?: ReturnType<typeof appointmentTime> };
  const scored: Scored[] = cands.map((c, i) => {
    // only look back to the previous date (a cue before an earlier date belongs to that date)
    const prevEnd = i > 0 ? cands[i - 1].end : 0;
    // Keep wrapped labels ("pay by\n2027-..."), but stop at a new sentence or labelled line.
    const context = f.slice(Math.max(prevEnd, c.start - 90), c.start);
    const clause = context.split(/[;!?]|\.\s+(?=\p{L})|\n(?=[^\n:]*:)/u).pop()!;
    const window = clause.length;
    // Chinese labels need no word separator. Some languages put the cue after the date.
    const label = /(?:截止日期|付款截止日|缴费期限|到期日|最迟于|截止至|截至)\s*[:：]?\s*$/.exec(clause);
    const after = /^\s*(?:tarihine kadar|से पहले|तक|سے پہلے|تک)(?![\p{L}\p{M}])|^\s*前(?:付款|支付|缴纳|缴费)/u.exec(f.slice(c.end, c.end + 32));
    // Column/table OCR can place the deadline date at the start of the line and the
    // cue later on that same line, with no date after the cue:
    // "19.02.2027. Bitte überweisen Sie den Gesamtbetrag von €1.234,56 spätestens bis zum"
    const lineEnd = f.indexOf('\n', c.end);
    const restOfLine = f.slice(c.end, lineEnd < 0 ? f.length : lineEnd);
    const trailing = !/^\s*$/.test(restOfLine) && !/\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}/.test(restOfLine)
      ? /(?:spatestens\s+)?(?:bis\s+zum|bis\s+spatestens|zahlbar\s+bis|pay\s+by|due\s+by|no\s+later\s+than|au\s+plus\s+tard|avant\s+le|a\s+mas\s+tardar|antes\s+del|entro\s+il|entro|ate\s+ao\s+dia|o\s+mais\s+tardar)\s*$/.exec(restOfLine)
      : null;
    const lineStart = f.lastIndexOf('\n', c.start - 1) + 1;
    const leadingDate = /^\s*$/.test(f.slice(lineStart, c.start));
    const dl = nearestCueBefore(f, c.start, reDeadline, window)
      ?? (label ? { start: c.start - label[0].length, dist: 0, cue: label[0] }
        : after ? { start: c.start, dist: 0, cue: after[0] }
        : (trailing && leadingDate ? { start: c.end + trailing.index, dist: 0, cue: trailing[0] } : null));
    const ex = nearestCueBefore(f, c.start, reExpiry, window);
    const financial = ['utility_bill', 'debt_collection', 'parking_fine', 'rent_notice'].includes(docType)
      || PAYMENT_CONTEXT.test(clause) || PAYMENT_CONTEXT.test(f.slice(c.end, c.end + 60).split(/[\n;.!?]/, 1)[0]);
    const appointmentCue = financial ? reExplicitAppt : reAppt;
    const ap = nearestCueBefore(f, c.start, appointmentCue, Math.min(window, 70));
    const wa = nearestCueBefore(f, c.start, reWeakAppt, Math.min(window, 20));
    const ng = nearestCueBefore(f, c.start, reNeg, Math.min(window, 40));
    let best: Scored = { c, score: 0, kind: 'deadline', dist: 999 };
    if (dl && (!ap || dl.start >= ap.start)) best = { c, score: 3 * prox(dl.dist), kind: 'deadline', cueStart: dl.start, dist: dl.dist, cue: dl.cue };
    if (ex) {
      const s = (docType === 'medicine_label' || /^expires/.test(ex.cue) ? 3.2 : 1.5) * prox(ex.dist);
      if (s > best.score) best = { c, score: s, kind: 'expiry', cueStart: ex.start, dist: ex.dist, cue: ex.cue };
    }
    if (ap) {
      const s = (docType === 'visa_entry' ? 1.2 : 0.8) * prox(ap.dist);
      if (s > best.score) best = { c, score: s, kind: 'appointment', cueStart: ap.start, dist: ap.dist, cue: ap.cue };
    }
    if (wa && (ap || docType === 'visa_entry')) {
      const s = (docType === 'visa_entry' ? 0.9 : 0.6) * prox(wa.dist);
      if (s > best.score) best = { c, score: s, kind: 'appointment', cueStart: wa.start, dist: wa.dist, cue: wa.cue };
    }
    // a negative cue closer than the positive cue (e.g. "Tatzeit: 28.09.2026") cancels it
    if (ng && (best.dist === 999 || ng.dist < best.dist)) best.score -= 2;
    // letter dateline like "Lyon, le 25 septembre 2026" / "Lisboa, 01 de outubro de 2026"
    const li = ls[lineAt(ls, c.start)];
    const beforeDate = text.slice(li.start, c.start);
    const weekday = /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|lunes|martes|miercoles|miércoles|jueves|viernes|sabado|sábado|domingo|lunedi|lunedì|martedi|martedì|mercoledi|mercoledì|giovedi|giovedì|venerdi|venerdì|segunda|terca|terça|quarta|quinta|sexta)\s*,\s*$/i;
    const appointmentOnLine = /\b(?:cita|appointment|termin|rendez-vous|appuntamento|convocation|entrevista)\b/i.test(beforeDate);
    if (!weekday.test(beforeDate) && !appointmentOnLine && /^\s*[A-ZÀ-Ý][\p{L}\- ]{1,30},\s*(le|den|am|il)?\s*$/u.test(beforeDate)) best.score -= 2;
    // A heading can own a labelled date on the next line. Do not let it
    // reach across another date or absorb labels like "Date of birth".
    const heading = nearestCueBefore(f, c.start, appointmentCue, context.length);
    if (heading && !dl && !ex && c.precision === 'day') {
      const time = appointmentTime(f.slice(c.end, Math.min(c.end + 72, cands[i + 1]?.start ?? f.length)));
      const gap = f.slice(heading.start + heading.cue.length, c.start);
      const labelled = /^[\s:|/-]*(?:datum|date|fecha|data)\s*:\s*(?:[a-z-]+,?\s*)?$/.test(gap);
      if (labelled || (ap && best.kind === 'appointment' && best.score > 0 && time)) {
        best = { c, score: time ? 2.9 : 2.4, kind: 'appointment', cueStart: heading.start, dist: heading.dist, time };
      }
    }
    // month-only dates are only plausible as expiry dates
    if (c.precision === 'month' && best.kind !== 'expiry') best.score -= 1.5;
    if (c.ambiguous) best.score -= 0.3;
    const seenDate = byDate.get(c)!;
    seenDate.kind = best.kind;
    if (best.time) {
      seenDate.appointmentTime = best.time.value;
      seenDate.snippet = snippetFor(text, c.start, c.end + best.time.length, best.cueStart);
    }
    return best;
  });

  const positive = scored.filter((s) => s.score > 0.4).sort((a, b) => b.score - a.score);
  if (!positive.length) return notFound;
  const top = positive[0];
  const runner = positive[1];
  const strongCue = top.score >= 2.3;
  let confidence: Confidence = strongCue ? 'high' : top.score >= 1.2 ? 'medium' : 'low';
  if (runner && runner.score >= top.score - 0.5 && runner.c.iso !== top.c.iso) confidence = confidence === 'high' ? 'medium' : 'low';
  if (top.c.ambiguous && confidence === 'high') confidence = 'medium';
  if (top.c.repaired) confidence = 'low';
  const notes: string[] = [];
  if (top.c.ambiguous) notes.push('Day/month order is ambiguous in this format; check the original.');
  if (top.c.repaired) notes.push(`A digit was probably misread (${top.c.repaired}); this is a corrected guess, check the original.`);
  if (top.c.precision === 'month') notes.push('Only month and year printed; shown as the last day of that month.');
  if (top.kind === 'appointment') notes.push('This looks like an appointment date, not a payment/reply deadline.');
  return {
    field: {
      value: top.c.iso,
      snippet: snippetFor(text, top.c.start, top.c.end + (top.time?.length ?? 0), top.cueStart),
      confidence,
      kind: top.kind,
      appointmentTime: top.time?.value,
      note: notes.join(' ') || undefined,
    },
    seen,
    score: top.score,
  };
}

export function selectDeadline(d: OtherDeadline): ActionCard['deadline'] {
  return { value: d.iso, kind: d.kind, appointmentTime: d.appointmentTime, snippet: d.snippet, calc: d.calc, note: d.note, confidence: 'low', selected: true };
}

export function findDeadline(text: string, docType: DocType, docLang: string | null, repairYears = true, preferred?: { start: number; end: number }): DeadlineResult {
  const cands = findDates(text, { repairYears, englishUS: (docLang === 'en' || !docLang) && usesUsDates(text) });
  // Numeric dates in these rule languages conventionally use day first.
  // Keep the ambiguity warning for English and unidentified documents.
  if (docLang && ['de', 'fr', 'es', 'it', 'pt'].includes(docLang)) {
    for (const c of cands) c.ambiguous = false;
  }
  const cancelled = docType === 'hotel_cancellation' && hotelStatus(text) !== 'active';
  const abs = findAbsoluteDeadline(text, docType, cands, cancelled);
  if (cancelled) {
    return { field: abs.field, seen: abs.seen, others: [] };
  }
  const rel = findRelativeDeadlines(text, cands);
  // Keep document-wide anchors for relative rules, even when the price is on another line.
  const local = (c: { start: number; end: number }) => preferred && c.start >= preferred.start && c.end <= preferred.end;
  const localDates = preferred && cands.filter(local);
  const localRelative = preferred && rel.find(r => r.iso && local(r));
  const others: OtherDeadline[] = [];
  if (localDates?.length) {
    const priceDate = findAbsoluteDeadline(text, docType, localDates, false);
    if (priceDate.field.value && priceDate.field.kind === 'deadline') {
      if (abs.field.value && abs.field.value !== priceDate.field.value) {
        others.push({ iso: abs.field.value, kind: abs.field.kind, snippet: abs.field.snippet ?? '', appointmentTime: abs.field.appointmentTime, note: abs.field.note });
      }
      abs.field = priceDate.field;
      abs.score = priceDate.score;
    }
  }
  const earlierAction = docType !== 'medicine_label' && abs.field.kind === 'expiry'
    && rel.some(r => r.iso && abs.field.value && r.iso < abs.field.value);
  const strongAbsolute = !earlierAction && !localRelative && abs.field.value !== null && abs.score >= 1.2 && abs.field.kind !== 'appointment';
  if (strongAbsolute || !rel.length) {
    for (const r of rel) others.push({ iso: r.iso, kind: 'deadline', snippet: r.calc.ruleSnippet, calc: r.calc, note: r.note || undefined });
    return { field: abs.field, seen: abs.seen, others };
  }
  // No explicit dated deadline: use the relative one. Prefer one we could compute; among those the earliest.
  const sorted = [...rel].sort((a, b) => (a.iso ? 0 : 1) - (b.iso ? 0 : 1) || (a.iso ?? '').localeCompare(b.iso ?? ''));
  const main = localRelative || sorted[0];
  for (const r of sorted.filter(r => r !== main)) others.push({ iso: r.iso, kind: 'deadline', snippet: r.calc.ruleSnippet, calc: r.calc, note: r.note || undefined });
  if (abs.field.value) others.push({ iso: abs.field.value, kind: abs.field.kind, appointmentTime: abs.field.appointmentTime, snippet: abs.field.snippet ?? '', note: abs.field.note });
  const snippet = main.calc.base ? `${main.calc.ruleSnippet}  ‖  ${main.calc.base.snippet}` : main.calc.ruleSnippet;
  return {
    field: { value: main.iso, snippet, confidence: main.confidence, kind: 'deadline', calc: main.calc, note: main.note || undefined },
    seen: abs.seen,
    others,
  };
}
