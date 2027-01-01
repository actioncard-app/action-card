import { distinctDates } from '../cardChoices';
import { buildGoalReply } from '../reply-goals';
import type { ActionCard, DocType, Lang } from '../types';
import { cleanOcr } from './normalize';
import { detectLanguage } from './language';
import { detectDocType } from './doctype';
import { findDeadline } from './dates';
import { findMoney, listAmounts, paymentRuledOut } from './money';
import { findReference, findLabelQuote } from './reference';
import { findIban } from './iban';
import { hotelStatus } from './hotel';
import { fieldAction, nextActionText, replyText, missingStart } from '../templates';

export { detectLanguage } from './language';

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Offline, rule-based extraction. Never invents values: anything not found stays null ("Not found"). */
export function extractRules(rawText: string, opts: { userLanguage: Lang; docLanguage?: Lang | null; ocrConfidence?: number | null; repairYears?: boolean }): ActionCard {
  const text = cleanOcr(rawText);
  const detected = detectLanguage(text);
  const docLanguage = opts.docLanguage
    ? { value: opts.docLanguage, snippet: null, confidence: 'high' as const, note: 'Chosen by you.' }
    : { value: detected.value, snippet: null, confidence: detected.confidence, note: detected.value ? 'Detected from common words in the text.' : 'Could not detect the language.' };
  const docType = detectDocType(text);
  const type: DocType = docType.value ?? 'unknown';
  const repairYears = opts.repairYears ?? (opts.ocrConfidence !== 100);
  let dl = findDeadline(text, type, docLanguage.value, repairYears);
  const amountsSeen = listAmounts(text);
  const { reducedClause, ...amount } = findMoney(text, type, dl.field.value, amountsSeen.length);
  if (reducedClause) dl = findDeadline(text, type, docLanguage.value, repairYears, reducedClause);
  const reference = findReference(text);
  const card: ActionCard = {
    id: newId(),
    createdAt: Date.now(),
    mode: 'rules',
    userLanguage: opts.userLanguage,
    docLanguage,
    docType: { value: docType.value, snippet: docType.snippet, confidence: docType.confidence, note: docType.note },
    deadline: dl.field,
    otherDeadlines: dl.others,
    amount,
    reference,
    iban: findIban(text),
    labelQuote: type === 'medicine_label' ? findLabelQuote(text) : undefined,
    nextAction: { text: '' },
    reply: { docLang: docLanguage.value ?? 'en', docText: '', userText: '' },
    datesSeen: distinctDates(dl.seen),
    amountsSeen,
    ocrText: text,
    ocrConfidence: opts.ocrConfidence ?? null,
  };
  return regenerateActions(card);
}

/** Rebuild next action + reply from the (possibly user-edited) fields, unless the user edited those texts. */
export function regenerateActions(card: ActionCard): ActionCard {
  const type = card.docType.value ?? 'unknown';
  const docLang = card.docLanguage.value ?? 'en';
  const out = { ...card };
  const status = type === 'hotel_cancellation' ? hotelStatus(card.ocrText) : 'active';
  const neutral = paymentRuledOut(card);
  if (!card.nextAction.edited) {
    // a Guess amount (or one with two possible readings) is never stated as fact in the next step
    let text = fieldAction(card, card.userLanguage) ?? nextActionText(neutral ? 'unknown' : type, card.userLanguage, card.deadline.value,
      statedAmount(card.amount), neutral ? card.userLanguage : card.docLanguage.value, status);
    if (!card.deadline.value && card.deadline.calc) text += ' ' + missingStart(card.deadline.calc, card.userLanguage);
    out.nextAction = { text };
  }
  if (!card.reply.edited) {
    // A settled bill or a credit should not ask for instructions to pay.
    const replyType = type === 'utility_bill' && neutral ? 'unknown' : type;
    out.reply = card.replyGoal && card.replyGoal !== 'default'
      ? buildGoalReply({ ...card, reply: { ...card.reply, docLang } }, card.replyGoal, card.userLanguage) : {
      docLang,
      docText: replyText(replyType, docLang, card.reference.value, card.docLanguage.value === card.userLanguage, status),
      userText: replyText(replyType, card.userLanguage, card.reference.value, card.docLanguage.value === card.userLanguage, status),
    };
  }
  return out;
}

/** Days from today (local) to an ISO date. Negative = passed. */
export function daysUntil(iso: string, now = new Date()): number {
  const [y, m, d] = iso.split('-').map(Number);
  const target = Date.UTC(y, m - 1, d);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

/** The amount the summary and next step may state as fact: only a Clear one with a single reading, or one the user edited. */
export function statedAmount(f: { value: { amount: number; currency: string; alt?: number } | null; confidence: string | null; edited?: boolean }) {
  if (!f.value) return null;
  if (f.edited) return f.value;
  return f.confidence !== 'high' || f.value.alt !== undefined ? null : f.value; // only a Clear amount is stated
}
