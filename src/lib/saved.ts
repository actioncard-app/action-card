import type { ActionCard, CardStatus, DocType, Lang, SavedCard, UiLangCode } from './types';
import { cardLang } from './types';
import { daysUntil, regenerateActions } from './extract';
import { typeLabelUi } from './templates';

export type DashboardFilter = 'all' | 'needs_action' | 'waiting' | 'done';

// Explicit user choices win, including after edits or adding a page.
type StatusFields = Pick<ActionCard, 'status' | 'amount' | 'docType' | 'deadline'>;
export const cardStatus = (card: Partial<StatusFields>): CardStatus => {
  if (card.status) return card.status;
  if (card.amount?.value?.amount === 0 && card.amount.confidence === 'high'
    && card.docType?.value === 'utility_bill' && !card.deadline?.value) return 'resolved';
  return 'action_required';
};

/** Paid and resolved cards are complete and must never show as overdue. */
export const isCardDone = (card: Partial<StatusFields>): boolean => {
  const st = cardStatus(card);
  return st === 'paid' || st === 'resolved';
};

export function canReadReply(card: ActionCard, limited: boolean) {
  return !limited || !!(card.reply.edited || card.replyGoal);
}

export const actionDate = (card: ActionCard) =>
  !isCardDone(card) && card.followUpIso && (!card.deadline.value || card.followUpIso < card.deadline.value)
    ? card.followUpIso : card.deadline.value;

/** Saved list order: overdue first (active cards only, most recently missed on top), then upcoming by nearest deadline,
 *  then active cards without a deadline (newest first), then completed (paid / resolved) cards (newest first). */
export function groupCards(cards: SavedCard[], now = new Date()): {
  overdue: SavedCard[];
  upcoming: SavedCard[];
  none: SavedCard[];
  done: SavedCard[];
} {
  const dl = (s: SavedCard) => actionDate(s.card)!;
  const done = cards.filter((s) => isCardDone(s.card)).sort((a, b) => b.createdAt - a.createdAt);
  const active = cards.filter((s) => !isCardDone(s.card));
  const withD = active.filter((s) => actionDate(s.card));
  return {
    overdue: withD.filter((s) => daysUntil(dl(s), now) < 0).sort((a, b) => dl(b).localeCompare(dl(a))),
    upcoming: withD.filter((s) => daysUntil(dl(s), now) >= 0).sort((a, b) => dl(a).localeCompare(dl(b)) || b.createdAt - a.createdAt),
    none: active.filter((s) => !actionDate(s.card)).sort((a, b) => b.createdAt - a.createdAt),
    done,
  };
}

/** Paperwork dashboard buckets and counts for the Saved screen. */
export function dashboardGroups(cards: SavedCard[], now = new Date()): {
  needsAction: SavedCard[];
  waiting: SavedCard[];
  done: SavedCard[];
  overdueCount: number;
} {
  const needsAction: SavedCard[] = [];
  const waiting: SavedCard[] = [];
  const done: SavedCard[] = [];
  let overdueCount = 0;

  for (const s of cards) {
    const st = cardStatus(s.card);
    if (st === 'paid' || st === 'resolved') {
      done.push(s);
      continue;
    }
    const iso = actionDate(s.card);

    if (st === 'waiting' || st === 'replied') waiting.push(s);
    else {
      needsAction.push(s);
      if (iso && daysUntil(iso, now) < 0) overdueCount++;
    }
  }

  const byUrgency = (a: SavedCard, b: SavedCard) => {
    const da = actionDate(a.card);
    const db = actionDate(b.card);
    if (da && db) return da.localeCompare(db) || b.createdAt - a.createdAt;
    if (da) return -1;
    if (db) return 1;
    return b.createdAt - a.createdAt;
  };
  needsAction.sort(byUrgency);
  waiting.sort(byUrgency);
  done.sort((a, b) => b.createdAt - a.createdAt);

  return { needsAction, waiting, done, overdueCount };
}

/** Filter saved cards by dashboard bucket and search query (title, sender, doc type label, reference, amount, OCR text). */
export function filterCards(cards: SavedCard[], filter: DashboardFilter, query: string, uiLang: UiLangCode = 'en'): SavedCard[] {
  const q = query.trim().toLowerCase();
  return cards.filter((s) => {
    const st = cardStatus(s.card);
    if (filter === 'needs_action' && (st === 'paid' || st === 'resolved' || st === 'waiting' || st === 'replied')) return false;
    if (filter === 'waiting' && st !== 'waiting' && st !== 'replied') return false;
    if (filter === 'done' && st !== 'paid' && st !== 'resolved') return false;
    if (!q) return true;
    const c = s.card;
    const dt = c.docType.value ?? 'unknown';
    const hay = [
      c.title ?? '',
      c.sender ?? '',
      typeLabelUi(dt, uiLang),
      c.reference.value ?? '',
      c.deadline.value ?? '',
      c.amount.value ? `${c.amount.value.amount} ${c.amount.value.currency}` : '',
      c.nextAction.text ?? '',
      c.ocrText ?? '',
    ].join(' ').toLowerCase();
    return hay.includes(q) || (!!c.amount.value && parseManualAmount(q) === c.amount.value.amount);
  });
}

/** Lightweight inline SVG thumbnail for manually entered obligations (no broken image icon, works offline). */
export const MANUAL_THUMBNAIL =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160" viewBox="0 0 120 160">' +
      '<rect width="120" height="160" rx="12" fill="#e2eef1"/>' +
      '<rect x="20" y="26" width="80" height="10" rx="5" fill="#0f4c5c" opacity="0.85"/>' +
      '<rect x="20" y="48" width="60" height="8" rx="4" fill="#0f4c5c" opacity="0.35"/>' +
      '<rect x="20" y="68" width="74" height="8" rx="4" fill="#0f4c5c" opacity="0.25"/>' +
      '<rect x="20" y="88" width="52" height="8" rx="4" fill="#0f4c5c" opacity="0.25"/>' +
      '<circle cx="88" cy="122" r="16" fill="#0f4c5c"/>' +
      '<path d="M81 122l5 5 10-10" stroke="#ffffff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>',
  );

export function parseManualAmount(raw: string): number | null {
  const s = raw.trim();
  if (!/^(?:\d+([.,]\d{1,2})?|\d{1,3}(,\d{3})+(\.\d{1,2})?|\d{1,3}(\.\d{3})+(,\d{1,2})?)$/.test(s)) return null;
  const n = Number(s.replace(/[.,](?=\d{3}(?:[.,]|$))/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export interface ManualObligationInput {
  title: string;
  sender?: string;
  docType: DocType;
  deadlineIso?: string;
  amount?: number | null;
  currency?: string;
  reference?: string;
  status?: CardStatus;
  notes?: string;
  userLanguage: UiLangCode;
}

/** Build a backward-compatible SavedCard for a manually added paperwork obligation (no scan required). */
export function createManualSavedCard(input: ManualObligationInput, now = Date.now()): SavedCard {
  const L: Lang = cardLang(input.userLanguage);
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `manual-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const title = input.title.trim();
  const sender = input.sender?.trim() || undefined;
  const deadlineVal = input.deadlineIso?.trim() || null;
  const amountVal = typeof input.amount === 'number' && Number.isFinite(input.amount) && input.amount > 0
    ? { amount: input.amount, currency: (input.currency?.trim() || 'EUR').toUpperCase() }
    : null;
  const refVal = input.reference?.trim() || null;
  const notes = input.notes?.trim() || '';
  const summaryText = notes || (title ? title : typeLabelUi(input.docType, input.userLanguage));

  const card: ActionCard = {
    id,
    createdAt: now,
    mode: 'rules',
    userLanguage: L,
    docLanguage: { value: L, snippet: null, confidence: 'high', edited: true },
    docType: { value: input.docType, snippet: null, confidence: 'high', edited: true },
    deadline: { value: deadlineVal, snippet: null, confidence: deadlineVal ? 'high' : null, edited: !!deadlineVal, kind: 'deadline' },
    amount: { value: amountVal, snippet: null, confidence: amountVal ? 'high' : null, edited: !!amountVal },
    reference: { value: refVal, snippet: null, confidence: refVal ? 'high' : null, edited: !!refVal },
    nextAction: { text: summaryText, edited: true },
    reply: { docLang: L, docText: '', userText: '' },
    datesSeen: deadlineVal ? [{ iso: deadlineVal, snippet: deadlineVal, precision: 'day' }] : [],
    ocrText: [title, sender, refVal, notes].filter(Boolean).join('\n'),
    ocrConfidence: null,
    status: input.status ?? 'action_required',
    title: title || undefined,
    sender,
    manual: true,
  };

  return {
    id,
    createdAt: now,
    card: regenerateActions(card),
    thumbnail: MANUAL_THUMBNAIL,
  };
}
