// Native (iOS app via Capacitor) features. The web/PWA build is unchanged: every function checks isNative() first
// and the plugin code is only imported (dynamic import) inside the native app. Everything stays on the device.
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { ActionCard } from './types';

export const isNative = (): boolean => Capacitor.isNativePlatform();

/** Minimal LocalNotifications adapter so reminder scheduling & cancellation can also be verified in unit tests. */
export interface NotifDriver {
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  cancel(opts: { notifications: { id: number }[] }): Promise<unknown>;
  schedule(opts: { notifications: { id: number; title: string; body: string; schedule: { at: Date; allowWhileIdle?: boolean } }[] }): Promise<unknown>;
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

const notifId = (card: ActionCard, k: number) => notifIdsForKey(card.id, 6)[k - 1];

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

/** On-device reminders for the deadline: by default 3 days before and on the day (Pro: own schedule), at 09:00 local time. No server involved.
 *  Returns how many were scheduled (0 if permission was refused or all times are in the past). */
export async function scheduleDeadlineReminders(card: ActionCard, title: string, body: string, bodyToday: string, daysBefore: readonly number[] = [3, 0], now = Date.now()): Promise<number> {
  if (!card.deadline.value) return 0;
  const driver = await getNotifDriver();
  if (!driver) return 0;
  let perm = await driver.checkPermissions();
  if (perm.display !== 'granted') perm = await driver.requestPermissions();
  if (perm.display !== 'granted') return 0;
  const [y, m, d] = card.deadline.value.split('-').map(Number);
  const at = (n: number) => new Date(y, m - 1, d - n, 9, 0, 0);
  const list = daysBefore.slice(0, 6).map((n, i) => ({ k: i + 1, when: at(n), body: n === 0 ? bodyToday : body })).filter((x) => x.when.getTime() > now);
  await driver.cancel({ notifications: notifIdsForKey(card.id, 6).map((id) => ({ id })) }).catch(() => {});
  if (!list.length) return 0;
  await driver.schedule({ notifications: list.map((x) => ({ id: notifId(card, x.k), title, body: x.body, schedule: { at: x.when, allowWhileIdle: true } })) });
  return list.length;
}

/** Cancel all previously scheduled deadline and follow-up notifications for a card (call on delete, deadline edit, or paid/resolved). */
export async function cancelCardReminders(cardId: string): Promise<void> {
  const driver = await getNotifDriver();
  if (!driver) return;
  const ids = [...notifIdsForKey(cardId, 6), ...notifIdsForKey(`followup:${cardId}`, 2)];
  await driver.cancel({ notifications: ids.map((id) => ({ id })) }).catch(() => {});
}

/** Schedule a single follow-up reminder (at 09:00 local time on iso) after marking a letter as replied. */
export async function scheduleFollowUpReminder(cardId: string, iso: string, title: string, body: string, now = Date.now()): Promise<number> {
  if (!iso) return 0;
  const driver = await getNotifDriver();
  if (!driver) return 0;
  let perm = await driver.checkPermissions();
  if (perm.display !== 'granted') perm = await driver.requestPermissions();
  if (perm.display !== 'granted') return 0;
  const [y, m, d] = iso.split('-').map(Number);
  const when = new Date(y, m - 1, d, 9, 0, 0);
  const ids = notifIdsForKey(`followup:${cardId}`, 2);
  await driver.cancel({ notifications: ids.map((id) => ({ id })) }).catch(() => {});
  if (when.getTime() <= now) return 0;
  await driver.schedule({ notifications: [{ id: ids[0], title, body, schedule: { at: when, allowWhileIdle: true } }] });
  return 1;
}

/** Schedule multi-stage reminders (e.g. 180, 90, 60, 30, 14, 7 days before targetIso) for a renewal/expiry item. */
export async function scheduleRenewalReminders(
  renewalId: string,
  targetIso: string,
  reminderDays: readonly number[],
  title: string,
  bodyForDays: (days: number) => string,
  now = Date.now(),
): Promise<number> {
  if (!targetIso) return 0;
  const driver = await getNotifDriver();
  if (!driver) return 0;
  let perm = await driver.checkPermissions();
  if (perm.display !== 'granted') perm = await driver.requestPermissions();
  if (perm.display !== 'granted') return 0;
  const [y, m, d] = targetIso.split('-').map(Number);
  const ids = notifIdsForKey(`renewal:${renewalId}`, 8);
  await driver.cancel({ notifications: ids.map((id) => ({ id })) }).catch(() => {});
  const stages = [...new Set(reminderDays)].sort((a, b) => b - a).slice(0, 8);
  const list = stages
    .map((days, i) => ({ id: ids[i], when: new Date(y, m - 1, d - days, 9, 0, 0), body: bodyForDays(days) }))
    .filter((x) => x.when.getTime() > now);
  if (!list.length) return 0;
  await driver.schedule({ notifications: list.map((x) => ({ id: x.id, title, body: x.body, schedule: { at: x.when, allowWhileIdle: true } })) });
  return list.length;
}

/** Cancel all scheduled notifications for a renewal/expiry item. */
export async function cancelRenewalReminders(renewalId: string): Promise<void> {
  const driver = await getNotifDriver();
  if (!driver) return;
  const ids = notifIdsForKey(`renewal:${renewalId}`, 8);
  await driver.cancel({ notifications: ids.map((id) => ({ id })) }).catch(() => {});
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
export async function listenOpenFile(onFile: (f: File) => void): Promise<void> {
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
  App.addListener('appUrlOpen', (e) => { open(e.url); });
  const launch = await App.getLaunchUrl().catch(() => undefined);
  open(launch?.url);
}
