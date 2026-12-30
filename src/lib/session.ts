// Keeps the card on screen across a reload (app update, iOS tab discard) for this browser tab only (sessionStorage).
// Cleared when the card closes. Photos are stored as data URLs when they fit; otherwise only the thumbnail is kept.
import { resetMarker } from './applock';
import type { ActionCard } from './types';

const KEY = 'action-card-current';
export interface SessionCard { revision?: number; card: ActionCard; thumbnail: string; photo?: Blob; morePhotos?: Blob[]; saved: boolean; existing?: boolean }

/** Complete only the submitted editor snapshot. Later local edits keep their fields and photos. */
export function afterSave(current: SessionCard | null, submitted: SessionCard, written: SessionCard, revision: number): SessionCard | null {
  if (!current || current.card.id !== submitted.card.id || current.revision !== submitted.revision) return current;
  if (current === submitted) return { ...written, revision, saved: true, existing: true };
  // A reopened saved snapshot must still conflict if it predates this write.
  return current.saved ? current : { ...current, revision, existing: true };
}

const toDataUrl = (b: Blob) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => bad(r.error); r.readAsDataURL(b); });
function fromDataUrl(u: unknown): Blob | undefined {
  if (typeof u !== 'string' || !u.startsWith('data:')) return undefined;
  const [head, b64] = u.split(',');
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: head.slice(5).split(';')[0] || 'image/jpeg' });
}

let revision = 0;
export async function rememberCurrent(c: SessionCard | null): Promise<boolean> {
  const ticket = ++revision;
  try {
    if (!c) { sessionStorage.removeItem(KEY); return true; }
    const base = { reset: resetMarker(), revision: c.revision, card: c.card, thumbnail: c.thumbnail, saved: c.saved, existing: c.existing };
    let photo: string | undefined, morePhotos: string[] | undefined;
    try {
      photo = c.photo ? await toDataUrl(c.photo) : undefined;
      morePhotos = c.morePhotos ? await Promise.all(c.morePhotos.map(toDataUrl)) : undefined;
    } catch { photo = undefined; morePhotos = undefined; }
    if (ticket !== revision) return false;
    try { sessionStorage.setItem(KEY, JSON.stringify({ ...base, photo, morePhotos })); }
    catch {
      sessionStorage.setItem(KEY, JSON.stringify(base));
      return false; // Keep the tab open while the full scan cannot be restored.
    }
    return (!c.photo || !!photo) && (!c.morePhotos?.length || !!morePhotos);
  } catch { return false; }
}

export function restoreCurrent(): SessionCard | null {
  try {
    // a fresh load or app start opens Home (saved cards stay under Saved); only an app-update reload reopens the card
    const fromUpdate = sessionStorage.getItem('letterscan-update-reload') === '1';
    sessionStorage.removeItem('letterscan-update-reload');
    if (!fromUpdate) { sessionStorage.removeItem(KEY); return null; }
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v?.card?.id || (v.reset ?? null) !== resetMarker()) {
      sessionStorage.removeItem(KEY);
      return null;
    }
    const more = Array.isArray(v.morePhotos) ? v.morePhotos.map(fromDataUrl).filter(Boolean) as Blob[] : undefined;
    return { revision: v.revision, card: v.card, thumbnail: v.thumbnail, photo: fromDataUrl(v.photo), morePhotos: more?.length ? more : undefined, saved: !!v.saved, existing: !!v.existing };
  } catch { return null; }
}

/** Ask the browser not to evict IndexedDB (saved cards). Safari may still evict for non-installed sites. */
export async function requestPersistentStorage(): Promise<boolean | null> {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : null; } catch { return null; }
}
export async function isStoragePersisted(): Promise<boolean | null> {
  try { return navigator.storage?.persisted ? await navigator.storage.persisted() : null; } catch { return null; }
}
export const isInstalled = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
