// Backup / restore of all saved cards + settings as ONE versioned JSON file the user keeps (Files / iCloud Drive / Downloads).
// Export is a Pro extra; restore is always free (someone who reinstalls must get their data back). No server involved.
// The xAI API key is never written into a backup file (it is a secret; the user can paste it again).
import { loadRenewals, validRenewal, validDate, type RenewalItem } from './renewals';
import { CARD_STATUSES, REPLY_GOALS, DOC_TYPES, LANGS, UI_LANGS } from './types';
import type { SavedCard } from './types';
import type { Settings } from './settings';
import { isNative } from './native';

export const BACKUP_KIND = 'letterscan-backup';
export const BACKUP_VERSION = 1;

interface BackupPhoto { type: string; data: string } // base64
export interface BackupCard { id: string; createdAt: number; card: SavedCard['card']; thumbnail: string; photo?: BackupPhoto; morePhotos?: BackupPhoto[] }
export interface BackupFile { kind: typeof BACKUP_KIND; version: number; app: 'LetterScan'; exportedAt: string; settings: Partial<Settings>; cards: BackupCard[]; renewals: RenewalItem[] }
export type BackupError = 'err_backup_json' | 'err_backup_kind' | 'err_backup_version' | 'err_backup_cards';
export class BackupParseError extends Error { constructor(public code: BackupError) { super(code); } }

const b64 = async (b: Blob): Promise<BackupPhoto> => {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type: b.type || 'image/jpeg', data: btoa(s) };
};
const unb64 = (p: BackupPhoto): Blob => new Blob([Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0))], { type: p.type });

export async function buildBackup(cards: SavedCard[], settings: Settings, now = new Date(), renewals: RenewalItem[] = typeof window === 'undefined' && typeof localStorage === 'undefined' ? [] : loadRenewals()): Promise<BackupFile> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { xaiKey, ...safe } = settings;
  return {
    renewals, kind: BACKUP_KIND, version: BACKUP_VERSION, app: 'LetterScan', exportedAt: now.toISOString(), settings: safe,
    cards: await Promise.all(cards.map(async (c) => ({
      id: c.id, createdAt: c.createdAt, card: c.card, thumbnail: c.thumbnail,
      photo: c.photo ? await b64(c.photo) : undefined,
      morePhotos: c.morePhotos?.length ? await Promise.all(c.morePhotos.map(b64)) : undefined,
    }))),
  };
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (v: unknown) => typeof v === 'string';
const textOrNull = (v: unknown) => v === null || str(v);
const optional = (v: unknown, check: (x: unknown) => boolean) => v === undefined || check(v);
const stamp = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v < 8.64e15 - 86400000;
const dateOrNull = (v: unknown) => v === null || validDate(v);
const oneOf = (values: readonly unknown[]) => (v: unknown) => values.includes(v);
const list = (v: unknown, check: (x: unknown) => boolean) => v === undefined || (Array.isArray(v) && v.every(check));
const edited = (v: Record<string, unknown>) => optional(v.edited, x => typeof x === 'boolean');
const field = (v: unknown, check: (x: unknown) => boolean) => isObj(v) && (v.value === null || check(v.value))
  && textOrNull(v.snippet) && [null, 'high', 'medium', 'low'].includes(v.confidence as string)
  && optional(v.note, str) && edited(v);
const money = (v: unknown) => isObj(v) && Number.isFinite(v.amount) && str(v.currency) && optional(v.alt, Number.isFinite);
const calc = (v: unknown) => isObj(v) && str(v.ruleSnippet) && typeof v.n === 'number' && Number.isInteger(v.n) && v.n >= 0 && v.n <= 36500
  && oneOf(['day', 'week', 'month', 'hour'])(v.unit) && typeof v.business === 'boolean'
  && oneOf(['after', 'before'])(v.direction) && oneOf(['issue', 'receipt', 'unspecified', 'arrival', 'departure', 'appointment', 'move-in'])(v.anchor)
  && dateOrNull(v.resultIso) && (v.base === null || (isObj(v.base) && validDate(v.base.iso) && str(v.base.snippet) && str(v.base.label)));
const kind = oneOf(['deadline', 'expiry', 'appointment']);
const okPhoto = (p: unknown) => isObj(p) && typeof p.data === 'string' && str(p.type)
  && p.data.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(p.data);
function okCard(c: unknown): c is BackupCard {
  if (!isObj(c) || typeof c.id !== 'string' || !c.id.trim() || /[\r\n]/.test(c.id) || !stamp(c.createdAt) || !isObj(c.card)) return false;
  const k = c.card;
  return typeof k.id === 'string' && !!k.id.trim() && stamp(k.createdAt) && oneOf(['rules', 'ai'])(k.mode) && oneOf(LANGS)(k.userLanguage)
    && optional(k.readLanguage, oneOf(UI_LANGS)) && field(k.docLanguage, oneOf(LANGS)) && field(k.docType, oneOf(DOC_TYPES))
    && isObj(k.deadline) && kind(k.deadline.kind) && field(k.deadline, validDate) && optional(k.deadline.calc, calc)
    && field(k.amount, money) && field(k.reference, str) && [k.iban, k.labelQuote].every(v => optional(v, x => field(x, str)))
    && isObj(k.nextAction) && str(k.nextAction.text) && edited(k.nextAction) && isObj(k.reply) && edited(k.reply)
    && oneOf(LANGS)(k.reply.docLang) && str(k.reply.docText) && str(k.reply.userText)
    && str(k.ocrText) && (k.ocrConfidence === null || Number.isFinite(k.ocrConfidence))
    && optional(k.deadlineReminder, r => isObj(r) && validDate(r.iso) && Array.isArray(r.days)
      && r.days.length <= 6 && r.days.every(n => Number.isInteger(n) && n >= 0 && n <= 365))
    && optional(k.status, oneOf(CARD_STATUSES)) && optional(k.replyGoal, oneOf(REPLY_GOALS))
    && optional(k.repliedAt, stamp) && optional(k.followUpIso, dateOrNull) && optional(k.manual, x => typeof x === 'boolean')
    && [k.title, k.sender, k.modeNote, c.thumbnail].every(x => optional(x, str))
    && Array.isArray(k.datesSeen) && k.datesSeen.every(d => isObj(d) && validDate(d.iso) && str(d.snippet) && oneOf(['day','month'])(d.precision))
    && list(k.otherDeadlines, d => isObj(d) && dateOrNull(d.iso) && kind(d.kind) && str(d.snippet) && optional(d.calc, calc))
    && list(k.amountsSeen, a => money(a) && isObj(a) && str(a.snippet)) && list(k.stepsDone, Number.isSafeInteger)
    && list(k.pages, p => isObj(p) && str(p.text) && (p.confidence === null || Number.isFinite(p.confidence)))
    && optional(k.received, r => isObj(r) && validDate(r.iso) && dateOrNull(r.postedIso) && str(r.country))
    && optional(k.payQr, q => isObj(q) && oneOf(['epc','swiss'])(q.kind) && [q.name,q.iban,q.currency,q.reference].every(str)
      && optional(q.message, str) && (q.amount === null || Number.isFinite(q.amount)))
    && optional(c.photo, okPhoto) && list(c.morePhotos, okPhoto);
}

export function newRenewals(file: BackupFile, existing: RenewalItem[]) {
  const ids = new Set(existing.map(r => r.id));
  return file.renewals.filter(r => {
    if (ids.has(r.id)) return false;
    ids.add(r.id);
    return true;
  });
}

/** Validate a backup file's text. Throws BackupParseError with an i18n key for a clear message. */
export function parseBackup(text: string): BackupFile {
  let j: unknown;
  try { j = JSON.parse(text); } catch { throw new BackupParseError('err_backup_json'); }
  if (!isObj(j) || j.kind !== BACKUP_KIND) throw new BackupParseError('err_backup_kind');
  if (j.version !== BACKUP_VERSION) throw new BackupParseError('err_backup_version');
  if (!Array.isArray(j.cards) || !j.cards.every(okCard) || !list(j.renewals, validRenewal)) throw new BackupParseError('err_backup_cards');
  return { ...(j as unknown as BackupFile), renewals: (j.renewals ?? []) as RenewalItem[], settings: isObj(j.settings) ? (j.settings as Partial<Settings>) : {} };
}

/** Cards in the backup that are not on this device yet (by card id; existing cards are never overwritten). */
export function newCards(file: BackupFile, existingIds: Iterable<string>): SavedCard[] {
  const have = new Set(existingIds);
  const seen = new Set<string>();
  const out: SavedCard[] = [];
  for (const c of file.cards) {
    if (have.has(c.id) || seen.has(c.id)) continue;
    seen.add(c.id);
    let photo: Blob | undefined, morePhotos: Blob[] | undefined;
    try { photo = c.photo ? unb64(c.photo) : undefined; morePhotos = c.morePhotos?.map(unb64); } catch { photo = undefined; morePhotos = undefined; }
    out.push({ id: c.id, createdAt: c.createdAt, card: { ...c.card, id: c.id }, thumbnail: c.thumbnail ?? '', photo, morePhotos });
  }
  return out;
}

/** Settings from a backup applied on top of the current ones (the API key on this device is kept). */
export function mergeSettings(cur: Settings, file: BackupFile): Settings {
  const s = file.settings;
  const pick: Partial<Settings> = {};
  if (s.userLanguage && UI_LANGS.includes(s.userLanguage)) pick.userLanguage = s.userLanguage;
  if (s.docLanguage && (s.docLanguage === 'auto' || UI_LANGS.includes(s.docLanguage))) pick.docLanguage = s.docLanguage;
  if (s.theme && ['default','ocean','forest','plum'].includes(s.theme)) pick.theme = s.theme;
  if (Array.isArray(s.reminderDays) && s.reminderDays.length <= 6 && s.reminderDays.every(n => Number.isInteger(n) && n >= 0 && n <= 365)) pick.reminderDays = s.reminderDays;
  return { ...cur, ...pick, xaiKey: cur.xaiKey };
}

export const backupName = (now = new Date()) => {
  const d = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return `LetterScan-backup-${d}.json`;
};

/** Hand a file to the user: iOS app = write to the cache folder + share sheet (Save to Files / iCloud Drive); web = download. */
export async function deliverFile(blob: Blob, name: string): Promise<'shared' | 'cancelled' | 'downloaded'> {
  if (isNative()) {
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    let res;
    if (blob.type.startsWith('application/json')) res = await Filesystem.writeFile({ path: name, data: await blob.text(), directory: Directory.Cache, encoding: Encoding.UTF8 });
    else {
      const data = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => bad(r.error); r.readAsDataURL(blob); });
      res = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    }
    try { await Share.share({ title: 'LetterScan', files: [res.uri] }); return 'shared'; } catch { return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000); // WebKit reads the blob late; revoking early breaks the download
  return 'downloaded';
}

export async function exportBackup(cards: SavedCard[], settings: Settings) {
  const file = await buildBackup(cards, settings);
  return deliverFile(new Blob([JSON.stringify(file)], { type: 'application/json' }), backupName());
}
