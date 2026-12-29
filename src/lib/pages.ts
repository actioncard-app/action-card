// Multi-page documents: each photo is OCR'd on its own, the texts are combined (in page order) and the card is
// re-extracted from the combined text. Values the user edited are kept. Snippets are mapped back to their page.
import type { ActionCard, Lang, PageText, ReadLang } from './types';
import { extractRules, regenerateActions } from './extract';
import { cleanOcr } from './extract/normalize';
import { guessLanguage, ruleLang, withReadLanguage } from './readlang';
import type { PayQr } from './payqr';

export async function readPageQr(image: ImageBitmap | HTMLImageElement, limited: boolean): Promise<PayQr | null> {
  if (limited) return null;
  return import('./payqr').then(m => m.decodeQrFromImage(image)).catch(() => null);
}

export function extractPages(pages: PageText[], userLanguage: Lang, docLanguage: ReadLang | null, qr?: PayQr | null, ocrLanguage?: ReadLang | null): ActionCard {
  const digital = pages.filter(p => p.confidence === 100);
  // Preserve digital text even when scanned pages lower the document average.
  const card = extractRules(combinePages(pages), {
    userLanguage, docLanguage: ruleLang(docLanguage), ocrConfidence: combinedConfidence(pages),
    repairYears: !digital.length,
  });
  // Digital PDF pages bypass OCR. Use the same detector without loading the OCR worker.
  const reading = docLanguage ?? ocrLanguage ?? (digital.length ? guessLanguage(combinePages(digital)) : null);
  return withReadLanguage({ ...card, pages, payQr: qr ?? undefined }, reading);
}

export const pagesOf = (card: ActionCard): PageText[] => card.pages?.length ? card.pages : [{ text: card.ocrText, confidence: card.ocrConfidence }];

export function combinePages(pages: PageText[]): string {
  return pages.map((p) => p.text.trim()).join('\n\n');
}
/** OCR confidence of the whole document: average of the pages weighted by text length. */
export function combinedConfidence(pages: PageText[]): number | null {
  const ps = pages.filter((p) => p.confidence !== null && p.text.trim());
  const w = ps.reduce((s, p) => s + p.text.length, 0);
  return w ? ps.reduce((s, p) => s + (p.confidence as number) * p.text.length, 0) / w : null;
}

/** Copy every field the user edited from `prev` onto `next` (edits always win over re-extraction). */
export function keepEdits(prev: ActionCard, next: ActionCard): ActionCard {
  const out: ActionCard = { ...next, status: prev.status, title: prev.title, sender: prev.sender,
    deadlineReminder: prev.deadlineReminder, manual: prev.manual, replyGoal: prev.replyGoal, repliedAt: prev.repliedAt, followUpIso: prev.followUpIso,
    followUpDismissed: prev.followUpDismissed,
    received: prev.received, payQr: prev.payQr ?? next.payQr, id: prev.id, createdAt: prev.createdAt, userLanguage: prev.userLanguage };
  if (prev.docLanguage.edited) out.docLanguage = prev.docLanguage;
  if (prev.docType.edited) out.docType = prev.docType;
  if (prev.deadline.edited || prev.deadline.selected || (prev.received && prev.deadline.calc?.anchor === 'receipt')) out.deadline = prev.deadline;
  if (prev.amount.edited) out.amount = prev.amount;
  if (prev.reference.edited) out.reference = prev.reference;
  if (prev.iban?.edited) out.iban = prev.iban;
  if (prev.nextAction.edited) out.nextAction = prev.nextAction;
  if (prev.reply.edited) out.reply = prev.reply;
  // ticks stay when the steps stay the same (same document type)
  if (prev.stepsDone?.length && (prev.docType.value === out.docType.value)) out.stepsDone = prev.stepsDone;
  return regenerateActions(out);
}

/** New card from all pages (rules), keeping the user's edits from the previous version of the card. */
export function addPage(prev: ActionCard, page: PageText, docLanguageChoice: Lang | null, qr?: PayQr | null): ActionCard {
  const pages = [...pagesOf(prev), page];
  return keepEdits(prev, extractPages(pages, prev.userLanguage, docLanguageChoice, qr));
}

const norm = (s: string) => cleanOcr(s).replace(/\s+/g, ' ').toLowerCase();
/** Page number (1-based) a snippet comes from, or null for single-page cards / not found. */
export function pageOf(card: ActionCard, snippet: string | null | undefined): number | null {
  if (!snippet || !card.pages || card.pages.length < 2) return null;
  const sn = norm(snippet);
  const texts = card.pages.map((p) => norm(p.text));
  for (const probe of [sn, sn.slice(0, 24), sn.slice(-24)]) {
    if (probe.length < 4) continue;
    const i = texts.findIndex((t) => t.includes(probe));
    if (i >= 0) return i + 1;
  }
  return null;
}

/** Full text with a visible marker before each page (display/PDF only; extraction uses the plain combined text). */
export function textWithMarkers(card: ActionCard, label: (n: number) => string): string {
  const ps = pagesOf(card);
  if (ps.length < 2) return card.ocrText;
  return ps.map((p, i) => `— ${label(i + 1)} —\n${cleanOcr(p.text).trim()}`).join('\n\n');
}
