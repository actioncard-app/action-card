// Local offline Renewal & Expiry Tracker (passports, visas, residence/work permits, driver's licenses, insurance, leases, contracts).
// Stored on-device in localStorage so existing IndexedDB card storage stays untouched and backward compatible.
import { fold, icsEscape } from './share';
import { daysUntil } from './extract';
import type { Store } from './limits';

export const RENEWAL_CATEGORIES = [
  'passport',
  'visa',
  'residence_permit',
  'work_permit',
  'drivers_license',
  'insurance',
  'lease',
  'contract',
] as const;
export type RenewalCategory = (typeof RENEWAL_CATEGORIES)[number];

export type RenewalStatus = 'active' | 'renewed';

/** Multi-stage reminder days before Act-by / Expiry date. */
export const RENEWAL_REMINDER_DAYS = [180, 90, 60, 30, 14, 7] as const;
export const FREE_RENEWAL_REMINDER_DAYS: readonly number[] = [30, 14, 7];
export const PRO_DEFAULT_RENEWAL_REMINDER_DAYS: readonly number[] = [180, 90, 60, 30, 14, 7];

export interface RenewalItem {
  id: string;
  createdAt: number;
  category: RenewalCategory;
  title: string;
  issuer?: string;
  documentNumber?: string;
  /** Actual expiry / end date (YYYY-MM-DD). */
  expiryDate: string;
  /** Earlier date by which you should start renewing / cancelling (YYYY-MM-DD). */
  actByDate: string;
  /** Reminder days before the target date (subset of 180, 90, 60, 30, 14, 7). */
  reminderDays: number[];
  notes?: string;
  status: RenewalStatus;
}

const KEY = 'letterscan.renewals.v1';
const defaultStore = (): Store | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

/** Default lead time (days before expiry) to suggest an Act-by date per document category. */
export const DEFAULT_LEAD_DAYS: Record<RenewalCategory, number> = {
  passport: 180,
  visa: 90,
  residence_permit: 90,
  work_permit: 90,
  drivers_license: 60,
  insurance: 45,
  lease: 90,
  contract: 60,
};

/** Compute a YYYY-MM-DD date offset by deltaDays from iso. */
export function shiftIsoDate(iso: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays);
  return localDateIso(d);
}

export function localDateIso(d = new Date()): string {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${day}`;
}

/** Suggest an Act-by date earlier than expiryDate for a category. */
export function defaultActByDate(expiryIso: string, category: RenewalCategory): string {
  return shiftIsoDate(expiryIso, -DEFAULT_LEAD_DAYS[category]);
}

/** Which date reminders and urgency track: Act-by date if set, else Expiry date. */
export const renewalTargetIso = (item: Pick<RenewalItem, 'actByDate' | 'expiryDate'>): string =>
  item.actByDate || item.expiryDate;

export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function validRenewal(value: unknown): value is RenewalItem {
  if (!value || typeof value !== 'object') return false;
  const r = value as RenewalItem;
  return typeof r.id === 'string' && !!r.id.trim() && !/[\r\n]/.test(r.id)
    && Number.isSafeInteger(r.createdAt) && r.createdAt >= 0 && r.createdAt < 8640000000000000
    && typeof r.title === 'string' && !!r.title.trim() && RENEWAL_CATEGORIES.includes(r.category)
    && [r.notes, r.issuer, r.documentNumber].every(v => v === undefined || typeof v === 'string')
    && validDate(r.expiryDate) && validDate(r.actByDate) && r.actByDate <= r.expiryDate
    && (r.status === 'active' || r.status === 'renewed') && Array.isArray(r.reminderDays)
    && new Set(r.reminderDays).size === r.reminderDays.length
    && r.reminderDays.every(n => (RENEWAL_REMINDER_DAYS as readonly number[]).includes(n));
}

export function allowedStages(days: number[], limited: boolean) {
  return limited ? days.filter(d => FREE_RENEWAL_REMINDER_DAYS.includes(d)) : days;
}

export function loadRenewals(s: Store | null = defaultStore()): RenewalItem[] {
  if (!s) throw new Error('Renewal storage unavailable');
  const raw = s.getItem(KEY);
  if (raw === null) return [];
  const items: unknown = JSON.parse(raw);
  if (!Array.isArray(items) || !items.every(validRenewal)) throw new Error('Invalid renewal data');
  return items;
}

export function saveRenewals(items: RenewalItem[], s: Store | null = defaultStore()): void {
  if (!s || !items.every(validRenewal)) throw new Error('Cannot store renewals');
  s.setItem(KEY, JSON.stringify(items));
}

export function upsertRenewal(item: RenewalItem, s: Store | null = defaultStore()): RenewalItem[] {
  const list = loadRenewals(s);
  const idx = list.findIndex((x) => x.id === item.id);
  const next = idx >= 0 ? list.map((x, i) => (i === idx ? item : x)) : [item, ...list];
  saveRenewals(next, s);
  return next;
}

export function removeRenewal(id: string, s: Store | null = defaultStore()): RenewalItem[] {
  const next = loadRenewals(s).filter((x) => x.id !== id);
  saveRenewals(next, s);
  return next;
}

export function setRenewalStatus(id: string, status: RenewalStatus, s: Store | null = defaultStore()): RenewalItem[] {
  const next = loadRenewals(s).map((x) => (x.id === id ? { ...x, status } : x));
  saveRenewals(next, s);
  return next;
}

export function clearRenewals(s: Store | null = defaultStore()): void {
  saveRenewals([], s);
}

export function groupRenewals(items: RenewalItem[], now = new Date()): {
  urgent: RenewalItem[];
  upcoming: RenewalItem[];
  renewed: RenewalItem[];
} {
  const renewed = items.filter((x) => x.status === 'renewed').sort((a, b) => b.createdAt - a.createdAt);
  const active = items.filter((x) => x.status !== 'renewed');
  const byTarget = (a: RenewalItem, b: RenewalItem) =>
    renewalTargetIso(a).localeCompare(renewalTargetIso(b)) || a.expiryDate.localeCompare(b.expiryDate);
  // Urgent: act-by date is overdue or within 30 days
  const urgent = active.filter((x) => daysUntil(renewalTargetIso(x), now) <= 30).sort(byTarget);
  const upcoming = active.filter((x) => daysUntil(renewalTargetIso(x), now) > 30).sort(byTarget);
  return { urgent, upcoming, renewed };
}

/** Generate an offline .ics calendar file for a renewal's Act-by and Expiry dates (web fallback for native notifications). */
export function buildRenewalIcs(item: RenewalItem): string {
  const compact = (iso: string) => iso.replace(/-/g, '');
  const nextDay = (iso: string) => compact(shiftIsoDate(iso, 1));
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const desc = [
    `Expiry: ${item.expiryDate}`,
    `Act by: ${item.actByDate}`,
  ].filter(Boolean).join('\n');

  const events = [
    { uid: `${item.id}-actby@letterscan`, date: item.actByDate, summary: `Act by: ${item.title}` },
    ...(item.expiryDate !== item.actByDate ? [{ uid: `${item.id}-expiry@letterscan`, date: item.expiryDate, summary: `Expires: ${item.title}` }] : []),
  ];

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LetterScan//Renewal Tracker//EN',
    ...events.flatMap((ev) => [
      'BEGIN:VEVENT',
      `UID:${icsEscape(ev.uid)}`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${compact(ev.date)}`,
      `DTEND;VALUE=DATE:${nextDay(ev.date)}`,
      `SUMMARY:${icsEscape(ev.summary)}`,
      `DESCRIPTION:${icsEscape(desc)}`,
      ...(ev.date === item.actByDate ? item.reminderDays.flatMap(days => [
        'BEGIN:VALARM', `TRIGGER:-P${days}D`, 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(ev.summary)}`, 'END:VALARM',
      ]) : []),
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n';
}
