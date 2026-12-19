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
  return LocalNotifications as unknown as NotifDriver;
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
    const blob = await (await fetch(p.dataUrl)).blob();
    return new File([blob], `photo.${p.format || 'jpeg'}`, { type: blob.type || 'image/jpeg' });
  } catch (e) {
    if (/cancel/i.test((e as Error).message)) return null;
    throw e;
  }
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
function reconcile(owner: string, ids: number[], requests: Request[] = []) {
  return serialized(async () => {
    const driver = await getNotifDriver();
    if (!driver) return 0;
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
    if (requests.length && (await driver.checkPermissions()).display !== 'granted'
      && (await driver.requestPermissions()).display !== 'granted') requests = [];

    // Preserve requests without a readable trigger. Rank all other app alerts by local fire time.
    const ranked = [...other, ...requests].sort((a, b) =>
      (+new Date(a.schedule?.at ?? 0) || 0) - (+new Date(b.schedule?.at ?? 0) || 0));
    for (const p of ranked.slice(64)) if (other.includes(p)) remove.add(p.id);
    if (remove.size) await driver.cancel({ notifications: [...remove].map(id => ({ id })) });
    const keep = new Set(ranked.slice(0, 64));
    const notifications = requests.filter(r => keep.has(r));
    if (!notifications.length) return 0;
    await driver.schedule({ notifications });
    if (!driver.getPending) return notifications.length;
    const after = await driver.getPending();
    return notifications.filter(n => after.notifications.some(p => p.id === n.id)).length;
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

export const cancelDeadlineReminders = (id: string) => reconcile('deadline:' + id, deadlineIds(id));
export const cancelFollowUpReminder = (id: string) => reconcile('followup:' + id, notifIdsForKey('followup:' + id, 2));
export const cancelRenewalReminders = (id: string) => reconcile('renewal:' + id, notifIdsForKey('renewal:' + id, 8));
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
  return reconcile('deadline:' + card.id, deadlineIds(card.id),
    stages(card.deadline.value, daysBefore, notifIdsForKey(card.id), title, n => n ? body : bodyToday, now));
}

export function scheduleFollowUpReminder(id: string, iso: string, title: string, body: string, now = Date.now()) {
  const key = 'followup:' + id, ids = notifIdsForKey(key, 2);
  return reconcile(key, ids, stages(iso, [0], ids, title, () => body, now));
}

export function scheduleRenewalReminders(id: string, iso: string, days: readonly number[], title: string, body: (n: number) => string, now = Date.now()) {
  const key = 'renewal:' + id, ids = notifIdsForKey(key, 8);
  let list = stages(iso, days, ids, title, body, now);
  if (days.length && !list.length) {
    list = stages(iso, [1], ids, title, body, now);
    if (!list.length) list = stages(iso, [0], ids, title, body, now);
  }
  return reconcile(key, ids, list);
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
  const { Share } = await import('@capacitor/share');
  try { await Share.share({ title, text, dialogTitle: title }); return 'shared'; } catch { return 'failed'; }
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
      const blob = typeof res.data === 'string' ? new Blob([Uint8Array.from(atob(res.data), (c) => c.charCodeAt(0))], { type }) : res.data;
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
