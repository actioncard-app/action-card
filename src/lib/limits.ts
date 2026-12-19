// Free Core limits (active only in builds where PRO_ENABLED is true and the user does not own Pro).
// Everything stays on the device: the scan counter is one small localStorage record, never sent anywhere.
import { PRO_ENABLED } from './pro';

export const FREE_SCANS = 4;
export const FREE_PERIOD_DAYS = 30;
export const FREE_SAVED_LETTERS = 1;
export const FREE_RENEWALS = 1;

const KEY = 'letterscan.scans.v2';
const DAY = 86_400_000;

export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void }
const store = (): Store | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

/** Are Core limits active right now? False on the web demo (PRO_ENABLED=false) and for Pro owners. */
export const coreLimited = (owned: boolean, proEnabled = PRO_ENABLED) => proEnabled && !owned;

/** Only count a scan against the free quota when OCR/PDF extraction actually recognized readable text. */
export const shouldCountScan = (ocrText: string | null | undefined): boolean => {
  const text = ocrText?.trim() ?? '';
  const chars = text.match(/[\p{L}\p{N}]/gu) ?? [];
  if (new Set(chars).size < 2) return false;
  return /\p{L}{4,}/u.test(text) || /\p{Script=Han}{2,}/u.test(text)
    || (chars.length >= 4 && /\p{L}{2}/u.test(text) && /\d|\s/u.test(text))
    || /\d{1,4}[.,/:-]\d{2}/.test(text);
};

function period(now: Date, s: Store | null): { start: number; n: number } | null {
  try {
    const v = JSON.parse(s?.getItem(KEY) ?? 'null') as { start?: number; n?: number } | null;
    if (!v || !Number.isFinite(v.start) || !Number.isFinite(v.n)) return null;
    if (now.getTime() >= v.start! + FREE_PERIOD_DAYS * DAY || now.getTime() < v.start! - DAY) return null; // ended (or clock moved back a lot)
    return { start: v.start!, n: Math.max(0, v.n!) };
  } catch { return null; }
}

export const scansUsed = (now = new Date(), s: Store | null = store()) => period(now, s)?.n ?? 0;
export const scansLeft = (now = new Date(), s: Store | null = store()) => Math.max(0, FREE_SCANS - scansUsed(now, s));
/** When the free scans come back (30 days after the period's first scan), or null if no period is running. */
export function resetDate(now = new Date(), s: Store | null = store()): Date | null {
  const p = period(now, s);
  return p ? new Date(p.start + FREE_PERIOD_DAYS * DAY) : null;
}

/** May a new (non-sample) scan start? Always true with Pro or when Pro is off in this build. */
export const canScan = (owned: boolean, now = new Date(), s: Store | null = store(), proEnabled = PRO_ENABLED) =>
  !coreLimited(owned, proEnabled) || scansLeft(now, s) > 0;

/** Count one finished scan (call only for real, non-sample scans by a Core user). Starts a period if none is running. */
export function countScan(now = new Date(), s: Store | null = store()): number {
  const p = period(now, s) ?? { start: now.getTime(), n: 0 };
  const n = p.n + 1;
  try { s?.setItem(KEY, JSON.stringify({ start: p.start, n })); } catch { /* private mode */ }
  return n;
}

/** Saving one more letter is allowed (Pro, Pro off, or fewer than the free number saved). */
export const canSaveAnother = (owned: boolean, savedCount: number, proEnabled = PRO_ENABLED) =>
  !coreLimited(owned, proEnabled) || savedCount < FREE_SAVED_LETTERS;

/** Adding one more renewal/expiry item is allowed (Pro, Pro off, or fewer than the free number). Existing items are always readable/editable. */
export const canAddRenewal = (owned: boolean, renewalCount: number, proEnabled = PRO_ENABLED) =>
  !coreLimited(owned, proEnabled) || renewalCount < FREE_RENEWALS;
