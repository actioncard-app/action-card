import type { ActionCard, DateSeen, Money } from './types';
import type { TFn } from './i18n';

function unique<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter(item => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

// Keep the first source snippet for each selectable value. Distinguish dates
// by kind, precision and appointment time as well as calendar day.
export const distinctAmounts = <T extends Money>(items: T[]) =>
  unique(items, a => JSON.stringify([a.currency, a.amount]));
export const distinctDates = (items: DateSeen[]) =>
  unique(items, d => JSON.stringify([d.iso, d.precision, d.kind ?? 'deadline', d.appointmentTime]));

const countSuffix = ' amounts found in the document; check this is the right one.';
export const amountCountNote = (n: number) => n > 1 ? n + countSuffix : undefined;

// Older cards can contain repeated choices and a count based on raw matches.
// Only replace the generated count, never a decimal/currency or other warning.
export function cardChoices(card: ActionCard, t: TFn) {
  const amounts = distinctAmounts(card.amountsSeen ?? []);
  const dates = distinctDates(card.datesSeen);
  const note = card.amount.note;
  const counted = note && note === amountCountNote(parseInt(note, 10));
  const amount = counted ? { ...card.amount, note: amounts.length > 1 ? t('amount_count_note', { n: amounts.length }) : undefined } : card.amount;
  return { amounts, dates, amount };
}
