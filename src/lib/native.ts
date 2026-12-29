// Native (iOS app via Capacitor) features. The web/PWA build is unchanged: every function checks isNative() first
// and the plugin code is only imported (dynamic import) inside the native app. Everything stays on the device.
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { ActionCard } from './types';

export const isNative = (): boolean => Capacitor.isNativePlatform();

/** Minimal LocalNotifications adapter so reminder scheduling & cancellation can also be verified in unit tests. */
export interface NotifDriver {
  getPending?(): Promise<{ notifications: { id: number; schedule?: { at?: Date | string | number }; extra?: { owner?: string } }[] }>;
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  cancel(opts: { notifications: { id: number }[] }): Promise<unknown>;
  schedule(opts: { notifications: { id: number; extra?: { owner: string }; title: string; body: string; schedule: { at: Date; allowWhileIdle?: boolean } }[] }): Promise<unknown>;
}

let customNotifDriver: NotifDriver | null = null;
/** For unit tests only: inject a mock notification driver (pass null to restore). */
export function setNotifDriverForTests(driver: NotifDriver | null) { customNotifDriver = driver; }

async function getNotifDriver(): Promise<NotifDriver | null> {
  if (customNotifDriver) return customNotifDriver;
  if (!isNative()) return null;
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  // IMPORTANT: never return the Capacitor plugin proxy itself from an async function. The proxy turns every property
  // access (including `then`) into a native call, so the promise resolution would call LocalNotifications.then(),
  // which iOS rejects as unimplemented and which never settles the caller: "Remind me" then did nothing at all.
  // Copy the methods onto a plain object instead.
  const plugin = LocalNotifications as unknown as NotifDriver;
  return {
    getPending: () => plugin.getPending!(),
    checkPermissions: () => plugin.checkPermissions(),
    requestPermissions: () => plugin.requestPermissions(),
    cancel: (opts) => plugin.cancel(opts),
    schedule: (opts) => plugin.schedule(opts),
  };
}

/** Deterministic positive 32-bit notification IDs for any key (card id, followup:<id>, renewal:<id>). */
export function notifIdsForKey(key: string, slots = 6): number[] {
  const base = (Math.abs([...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % 100_000_000) * 10;
  return Array.from({ length: slots }, (_, i) => base + i + 1);
}

/** Native camera (the photo library goes through the web view's own picker). Returns null if the user cancels. */
export async function nativePhoto(from: 'camera'): Promise<File | null> {
  const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
  try {
    const p = await Camera.getPhoto({ source: from === 'camera' ? CameraSource.Camera : CameraSource.Photos, resultType: CameraResultType.DataUrl, quality: 90, width: 3000, height: 3000, correctOrientation: true, saveToGallery: false });
    if (!p.dataUrl) return null;
    // Decode the data: URL directly. fetch(dataUrl) is blocked by the app's Content-Security-Policy
    // (connect-src 'self' does not allow data:), so every native camera photo failed with "Load failed" (WebKit)
    // or "Failed to fetch" (Chromium/Android WebView).
    let blob: Blob;
    try { blob = dataUrlToBlob(p.dataUrl); } catch (e) { throw new CameraError('decode', (e as Error)?.message ?? String(e)); }
    return new File([blob], `photo.${p.format || 'jpeg'}`, { type: blob.type || 'image/jpeg' });
  } catch (e) {
    if (e instanceof CameraError) throw e;
    const msg = (e as Error)?.message ?? String(e);
    if (/cancel/i.test(msg)) return null;
    throw new CameraError(/denied|permission/i.test(msg) ? 'denied' : 'camera', msg);
  }
}

/** Which step of the native camera failed: opening/taking (camera), permission denied, or turning the result into a file (decode). */
export class CameraError extends Error {
  constructor(public readonly step: 'camera' | 'denied' | 'decode', msg: string) { super(msg); this.name = 'CameraError'; }
}

/** data:[<mime>][;base64],<data> -> Blob, without fetch (which the CSP blocks for data: URLs). */
export function dataUrlToBlob(dataUrl: string): Blob {
  const m = /^data:([^;,]*)?((?:;[^;,]*)*),([\s\S]*)$/.exec(dataUrl);
  if (!m) throw new Error('camera result is not a data URL');
  const type = m[1] || 'image/jpeg';
  let bytes: Uint8Array<ArrayBuffer>;
  if (/;base64/i.test(m[2] ?? '')) {
    const bin = atob(m[3].replace(/\s/g, ''));
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    const txt = decodeURIComponent(m[3]);
    bytes = new Uint8Array(txt.length);
    for (let i = 0; i < txt.length; i++) bytes[i] = txt.charCodeAt(i) & 0xff;
  }
  if (!bytes.length) throw new Error('camera result is empty');
  return new Blob([bytes], { type });
}

// The old modulo is a divisor of the new one. Both releases used ten slots per hash.
export function deadlineIds(id: string) {
  const current = notifIdsForKey(id);
  return [...new Set([...current, ...current.map(n => n % 10_000_000)])];
}

let queue = Promise.resolve();
function serialized<T>(work: () => Promise<T>) {
  const result = queue.then(work);
  queue = result.then(() => {}, () => {});
  return result;
}

type Request = Parameters<NotifDriver['schedule']>[0]['notifications'][number];
interface ReconcileResult { count: number; denied: boolean; at: number[] }
function reconcile(owner: string, ids: number[], requests: Request[] = []): Promise<ReconcileResult> {
  return serialized(async () => {
    const none = (denied = false): ReconcileResult => ({ count: 0, denied, at: [] });
    const driver = await getNotifDriver();
    if (!driver) return none();
    const pending = (await driver.getPending?.())?.notifications ?? [];
    const other = pending.filter(p => p.extra?.owner ? p.extra.owner !== owner : !ids.includes(p.id));
    const remove = new Set(ids.filter(id => !other.some(p => p.id === id)));
    for (const p of pending) if (p.extra?.owner === owner) remove.add(p.id);
    const used = new Set(other.map(p => p.id));
    for (const req of requests) {
      while (used.has(req.id)) req.id = req.id === 2147483647 ? 1 : req.id + 1;
      used.add(req.id);
      req.extra = { owner };
    }
    let denied = false;
    if (requests.length && (await driver.checkPermissions()).display !== 'granted'
      && (await driver.requestPermissions()).display !== 'granted') { requests = []; denied = true; }

    // Preserve requests without a readable trigger. Rank all other app alerts by local fire time.
    const ranked = [...other, ...requests].sort((a, b) =>
      (+new Date(a.schedule?.at ?? 0) || 0) - (+new Date(b.schedule?.at ?? 0) || 0));
    for (const p of ranked.slice(64)) if (other.includes(p)) remove.add(p.id);
    if (remove.size) await driver.cancel({ notifications: [...remove].map(id => ({ id })) });
    const keep = new Set(ranked.slice(0, 64));
    const notifications = requests.filter(r => keep.has(r));
    if (!notifications.length) return none(denied);
    await driver.schedule({ notifications });
    let ok = notifications;
    if (driver.getPending) {
      const after = await driver.getPending();
      ok = notifications.filter(n => after.notifications.some(p => p.id === n.id));
    }
    return { count: ok.length, denied: false, at: ok.map(n => +new Date(n.schedule.at)).sort((a, b) => a - b) };
  });
}

export function cancelAllReminders() {
  return serialized(async () => {
    const driver = await getNotifDriver();
    if (!driver) return;
    if (!driver.getPending) throw new Error('Cannot enumerate reminders');
    const { notifications } = await driver.getPending();
    if (notifications.length) await driver.cancel({ notifications: notifications.map(({ id }) => ({ id })) });
  });
}

export const cancelDeadlineReminders = (id: string) => reconcile('deadline:' + id, deadlineIds(id)).then(r => r.count);
export const cancelFollowUpReminder = (id: string) => reconcile('followup:' + id, notifIdsForKey('followup:' + id, 2)).then(r => r.count);
export const cancelRenewalReminders = (id: string) => reconcile('renewal:' + id, notifIdsForKey('renewal:' + id, 8)).then(r => r.count);
export async function cancelCardReminders(id: string) {
  await Promise.all([cancelDeadlineReminders(id), cancelFollowUpReminder(id)]);
}

function stages(iso: string, days: readonly number[], ids: number[], title: string, body: (n: number) => string, now: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return [...new Set(days)].slice(0, ids.length).map((n, i) => ({
    id: ids[i], title, body: body(n), schedule: { at: new Date(y, m - 1, d - n, 9), allowWhileIdle: true },
  })).filter(r => +r.schedule.at > now);
}

export async function reconcileCardReminders(before: ActionCard | undefined, card: ActionCard, replacedId?: string) {
  const work: Promise<unknown>[] = [];
  if (replacedId) work.push(cancelCardReminders(replacedId));
  if (card.status === 'paid' || card.status === 'resolved') work.push(cancelCardReminders(card.id));
  else {
    const previousDate = before?.deadline.value ?? card.deadlineReminder?.iso;
    if (previousDate && previousDate !== card.deadline.value) work.push(cancelDeadlineReminders(card.id));
    if (before?.followUpIso && !card.followUpIso) work.push(cancelFollowUpReminder(card.id));
  }
  await Promise.all(work);
}

export async function scheduleDeadlineReminders(card: ActionCard, title: string, body: string, bodyToday: string, daysBefore: readonly number[] = [3, 0], now = Date.now()) {
  if (!card.deadline.value || card.status === 'paid' || card.status === 'resolved') return 0;
  return (await scheduleDeadlineReminderResult(card, title, body, bodyToday, daysBefore, now)).count;
}

export type DeadlineReminderStatus = 'set' | 'denied' | 'past' | 'unavailable' | 'failed';
export interface DeadlineReminderResult { status: DeadlineReminderStatus; count: number; at: number[] }

/** When every chosen "days before" slot (and 9:00 on the deadline day) has already passed but the deadline day is
 *  today or later, still set one sensible reminder: 9:00 on the day before, 9:00 on the deadline day, or, on the
 *  deadline day itself, about 2 hours from now (15 minutes from now if the day is nearly over). */
function fallbackDeadlineStage(iso: string, id: number, title: string, body: string, bodyToday: string, now: number): Request[] {
  const [y, m, d] = iso.split('-').map(Number);
  const endOfDay = new Date(y, m - 1, d, 23, 59, 59).getTime();
  if (endOfDay <= now) return [];
  const mk = (at: number, today: boolean): Request[] => [{ id, title, body: today ? bodyToday : body, schedule: { at: new Date(at), allowWhileIdle: true } }];
  const dayBefore = new Date(y, m - 1, d - 1, 9).getTime();
  if (dayBefore > now) return mk(dayBefore, false);
  const morning = new Date(y, m - 1, d, 9).getTime();
  if (morning > now) return mk(morning, true);
  const twoHours = now + 2 * 3600_000;
  const at = twoHours < endOfDay - 60_000 ? twoHours : Math.min(now + 15 * 60_000, endOfDay - 30_000);
  return at > now ? mk(at, true) : [];
}

/** Same as scheduleDeadlineReminders, but says why nothing was set (denied / past / unavailable / failed). */
export async function scheduleDeadlineReminderResult(card: ActionCard, title: string, body: string, bodyToday: string, daysBefore: readonly number[] = [3, 0], now = Date.now()): Promise<DeadlineReminderResult> {
  const iso = card.deadline.value;
  if (!iso || card.status === 'paid' || card.status === 'resolved') return { status: 'unavailable', count: 0, at: [] };
  const ids = notifIdsForKey(card.id);
  let list: Request[] = stages(iso, daysBefore.length ? daysBefore : [3, 0], ids, title, n => n ? body : bodyToday, now);
  if (!list.length) list = fallbackDeadlineStage(iso, ids[0], title, body, bodyToday, now);
  const [y, m, d] = iso.split('-').map(Number);
  const past = !list.length && new Date(y, m - 1, d, 23, 59, 59).getTime() <= now;
  try {
    const r = await reconcile('deadline:' + card.id, deadlineIds(card.id), list);
    if (r.count) return { status: 'set', count: r.count, at: r.at };
    if (r.denied) return { status: 'denied', count: 0, at: [] };
    if (past) return { status: 'past', count: 0, at: [] };
    // Nothing scheduled: on the web there is no notification driver at all.
    return { status: (await getNotifDriver()) ? 'failed' : 'unavailable', count: 0, at: [] };
  } catch {
    return { status: 'failed', count: 0, at: [] };
  }
}

export function scheduleFollowUpReminder(id: string, iso: string, title: string, body: string, now = Date.now()) {
  const key = 'followup:' + id, ids = notifIdsForKey(key, 2);
  return reconcile(key, ids, stages(iso, [0], ids, title, () => body, now)).then(r => r.count);
}

export function scheduleRenewalReminders(id: string, iso: string, days: readonly number[], title: string, body: (n: number) => string, now = Date.now()) {
  const key = 'renewal:' + id, ids = notifIdsForKey(key, 8);
  let list = stages(iso, days, ids, title, body, now);
  if (days.length && !list.length) {
    list = stages(iso, [1], ids, title, body, now);
    if (!list.length) list = stages(iso, [0], ids, title, body, now);
  }
  return reconcile(key, ids, list).then(r => r.count);
}

// ---- Optional native Face ID / Touch ID bridge hook (iOS LocalAuthentication plugin) ----
interface BiometricAuthPlugin {
  isAvailable(): Promise<{ available: boolean; biometryType?: 'faceId' | 'touchId' | 'none' }>;
  authenticate(opts: { reason: string }): Promise<{ verified: boolean }>;
}
const BiometricAuth = registerPlugin<BiometricAuthPlugin>('BiometricAuth');

export async function checkBiometricAvailable(): Promise<{ available: boolean; biometryType: 'faceId' | 'touchId' | 'none' }> {
  if (!isNative() || !Capacitor.isPluginAvailable('BiometricAuth')) {
    return { available: false, biometryType: 'none' };
  }
  try {
    const res = await BiometricAuth.isAvailable();
    return { available: !!res?.available, biometryType: res?.biometryType ?? 'none' };
  } catch {
    return { available: false, biometryType: 'none' };
  }
}

export async function tryBiometricUnlock(reason: string): Promise<boolean> {
  if (!isNative() || !Capacitor.isPluginAvailable('BiometricAuth')) return false;
  try {
    const res = await BiometricAuth.authenticate({ reason });
    return !!res?.verified;
  } catch {
    return false;
  }
}

export async function nativeShareText(title: string, text: string): Promise<'shared' | 'failed'> {
  try { const { Share } = await import('@capacitor/share'); await Share.share({ title, text, dialogTitle: title }); return 'shared'; } catch { return 'failed'; }
}

/** Save the PDF in the app's cache folder and open the iOS share sheet (Save to Files, Mail, Print...). */
export async function nativeSharePdf(blob: Blob, name: string): Promise<'shared' | 'cancelled'> {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const data = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => bad(r.error); r.readAsDataURL(blob); });
  const res = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
  try { await Share.share({ title: 'LetterScan', files: [res.uri] }); return 'shared'; } catch { return 'cancelled'; }
}

export async function tapFeedback() {
  if (!isNative()) return;
  try { const { Haptics, ImpactStyle } = await import('@capacitor/haptics'); await Haptics.impact({ style: ImpactStyle.Light }); } catch { /* optional */ }
}

/** Copy text to the clipboard: native clipboard in the iOS app, else the web Clipboard API, else a hidden textarea. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (isNative()) { const { Clipboard } = await import('@capacitor/clipboard'); await Clipboard.write({ string: text }); return true; }
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}

/** iOS: open the system "New Event" sheet (EventKitUI) prefilled with the deadline as an all-day event with two alerts.
 *  The user confirms in the system sheet, so no full calendar access is needed. Returns false if cancelled/unavailable. */
export async function addToCalendarNative(title: string, iso: string, notes: string): Promise<'added' | 'cancelled' | 'failed'> {
  try {
    const { CapacitorCalendar } = await import('@ebarooni/capacitor-calendar');
    const [y, m, d] = iso.split('-').map(Number);
    const start = new Date(y, m - 1, d, 9, 0, 0).getTime();
    const res = await CapacitorCalendar.createEventWithPrompt({ title, startDate: start, endDate: start + 3600_000, isAllDay: true, description: notes, alerts: [-3 * 1440, 0] });
    return res?.id ? 'added' : 'cancelled';
  } catch { return 'failed'; }
}

/** iOS "Open in LetterScan" / share from Files or Mail (CFBundleDocumentTypes in Info.plist): the system passes a
 *  file:// URL (copied into the app's Inbox). Read it and hand it to the normal pipeline. NOT VERIFIED on a device. */
let launchChecked = false;
export async function listenOpenFile(onFile: (f: File) => void) {
  if (!isNative()) return;
  const [{ App }, { Filesystem }] = await Promise.all([import('@capacitor/app'), import('@capacitor/filesystem')]);
  const open = async (url: string | undefined) => {
    if (!url || !/^file:/i.test(url)) return;
    try {
      const res = await Filesystem.readFile({ path: url });
      const name = decodeURIComponent(url.split('/').pop() || 'document');
      const type = /\.pdf$/i.test(name) ? 'application/pdf' : /\.png$/i.test(name) ? 'image/png' : /\.(heic|heif)$/i.test(name) ? 'image/heic' : 'image/jpeg';
      const blob = typeof res.data === 'string' ? new Blob([Uint8Array.from(atob(res.data.replace(/\s/g, '')), (c) => c.charCodeAt(0))], { type }) : res.data;
      onFile(new File([blob], name, { type }));
    } catch (e) { console.warn('[open-in] could not read', url, e); }
  };
  const listener = await App.addListener('appUrlOpen', (e) => { open(e.url); });
  if (!launchChecked) {
    launchChecked = true;
    const launch = await App.getLaunchUrl().catch(() => undefined);
    open(launch?.url);
  }
  return listener;
}
