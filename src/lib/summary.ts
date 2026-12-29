// Two-sentence plain summary at the top of the card, built only from the extracted fields (no AI). Sentence 1 says
// what the document is; sentence 2 says what matters (pay / get back / date). Returns i18n keys + values so it is
// shown in the interface language; the values come from the card, so nothing is invented.
import type { ActionCard, UiLangCode } from './types';
import { moneyDirection } from './trust';
import { statedAmount } from './extract/index';
import { datedTime } from './templates';
import { makeT, type Key } from './i18n';

export interface SummaryPart { key: Key; vars: Record<string, string> }
export function summaryParts(card: ActionCard, fmt: { ui?: UiLangCode; date: (iso: string) => string; money: (a: number, c: string) => string; type: string; lang: string | null }): [SummaryPart, SummaryPart] {
  const type = card.docType.value ?? 'unknown';
  const first: SummaryPart = type === 'unknown'
    ? { key: fmt.lang ? 'sum_unknown_lang' : 'sum_unknown', vars: { lang: fmt.lang ?? '' } }
    : { key: fmt.lang ? 'sum_intro' : 'sum_intro_nolang', vars: { type: fmt.type, lang: fmt.lang ?? '' } };
  const d = card.deadline.value ? datedTime(fmt.date(card.deadline.value), card.deadline) : null;
  const sa = statedAmount(card.amount); // a Guess amount is not stated as fact
  const a = sa ? fmt.money(sa.amount, sa.currency) : null;
  const dir = moneyDirection(card).value;
  let key: Key;
  if (type === 'medicine_label') key = d ? 'sum_expiry' : 'sum_med';
  else if (card.deadline.kind === 'appointment' && d) key = 'sum_appt';
  else if (sa?.amount === 0) key = 'sum_zero';
  else if (a && d && card.amount.newRent) {
    const amount = card.amount.monthly ? makeT(fmt.ui ?? card.userLanguage)('rent_month', { amount: a }) : a;
    return [first, { key: 'sum_rent', vars: { amount, date: d } }];
  }
  else if (sa && a && d && dir === 'pay' && card.amount.fullAmount && !card.deadline.edited && !card.amount.edited) {
    return [first, { key: 'sum_discount', vars: { date: d, amount: a, full: fmt.money(card.amount.fullAmount, sa.currency) } }];
  }
  else if (a && (dir === 'pay' || dir === 'fee')) key = d ? 'sum_pay_by' : 'sum_pay_nodate';
  else if (a && dir === 'refund') key = d ? 'sum_refund_by' : 'sum_refund';
  else if (a && dir === 'deposit') key = d ? 'sum_deposit_by' : 'sum_deposit';
  else if (a) key = d ? 'sum_amount_by' : 'sum_amount_nodate';
  else key = d ? 'sum_act_by' : 'sum_none';
  return [first, { key, vars: { date: d ?? '', amount: a ?? '' } }];
}
