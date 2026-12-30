import { appointmentTime } from './appointment';
import { directionKey, moneyDirection } from './trust';
import { datedTime } from './templates';
import { statedAmount } from './extract';
import { stepsFor } from './steps';
// Calendar reminder (.ics) and a short plain-text summary for sharing. Pure functions + tiny DOM helpers; no network.
import type { ActionCard } from './types';
import { makeT, type TFn } from './i18n';

export const icsEscape = (t: string) => t.replace(/\\/g, '\\\\').replace(/[,;]/g, (m) => '\\' + m).replace(/\r\n?|\n/g, '\\n');
// RFC 5545: content lines longer than 75 octets are folded (CRLF + one space).
export function fold(line: string): string {
  const out: string[] = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > 75) { out.push(cur); cur = ' '; bytes = 1; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

/** Floating local appointment times or an all-day deadline, with a three-day alarm. */
export function buildIcs(card: ActionCard, title: string, now = new Date(), t: TFn = makeT('en')): string | null {
  const iso = card.deadline.value;
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10).replace(/-/g, '');
  const time = appointmentTime(card.deadline);
  // UTC arithmetic here just rolls the floating wall clock over midnight, independent of device DST.
  const end = time && new Date(Date.parse(iso + 'T' + time + 'Z') + 3600_000).toISOString().replace(/[-:]/g, '').slice(0, 15);
  const desc = [card.nextAction.text, card.reference.value ? t('sh_ref', { v: card.reference.value }) : '', t('ics_check')].filter(Boolean).join('\n');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LetterScan//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${card.id}@letterscan`, `DTSTAMP:${now.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    time ? `DTSTART:${iso.replace(/-/g, '')}T${time.replace(':', '')}00` : `DTSTART;VALUE=DATE:${iso.replace(/-/g, '')}`,
    time ? `DTEND:${end}` : `DTEND;VALUE=DATE:${next}`,
    `SUMMARY:${icsEscape(t('ics_title', { title }))}`, `DESCRIPTION:${icsEscape(desc)}`,
    'BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(t('ics_alarm', { title }))}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function summaryText(card: ActionCard, title: string, fmtDate: (iso: string) => string, fmtMoney: (a: number, c: string) => string, t: TFn = makeT('en')): string {
  const amount = statedAmount(card.amount);
  return [
    title,
    card.deadline.value ? t('sh_deadline', { v: datedTime(fmtDate(card.deadline.value), card.deadline) }) : '',
    amount ? t('sh_amount', { v: `${fmtMoney(amount.amount, amount.currency)} (${t(directionKey(moneyDirection(card)))})` }) : '',
    card.reference.value ? t('sh_ref', { v: card.reference.value }) : '',
    card.iban?.value ? `${t('iban')}: ${card.iban.value}` : '',
    t('sh_next', { v: card.nextAction.text }),
    t('sh_steps') + '\n' + stepsFor(card).map((s, i) => `${card.stepsDone?.includes(i) ? '[x]' : '[ ]'} ${s}`).join('\n'),
    t('sh_footer'),
  ].filter(Boolean).join('\n');
}

export function downloadIcs(card: ActionCard, title: string, t?: TFn) {
  const ics = buildIcs(card, title, new Date(), t);
  if (!ics) return;
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `deadline-${card.deadline.value}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** iOS/Android share sheet when available, otherwise copy to the clipboard. Returns what happened. */
export async function shareText(title: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (navigator.share) { await navigator.share({ title, text }); return 'shared'; }
    await navigator.clipboard.writeText(text); return 'copied';
  } catch { return 'failed'; }
}
