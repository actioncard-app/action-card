import { openDB, type IDBPDatabase } from 'idb';
import type { SavedCard } from './types';

let dbp: Promise<IDBPDatabase> | null = null;
function db() {
  dbp ??= openDB('action-card', 1, {
    upgrade(d) {
      const s = d.createObjectStore('cards', { keyPath: 'id' });
      s.createIndex('createdAt', 'createdAt');
    },
  }).catch(error => { dbp = null; throw error; });
  return dbp;
}
// Photos are stored as ArrayBuffer + MIME type, not as Blob: WebKit refuses Blobs in IndexedDB in ephemeral /
// private-browsing contexts ("Error preparing Blob/File data to be stored in object store"), which made Save fail
// in Playwright WebKit and would fail in Safari private tabs. ArrayBuffers work in every engine.
interface StoredPhoto { buf: ArrayBuffer; type: string }
type Stored = Omit<SavedCard, 'photo' | 'morePhotos'> & { photo?: StoredPhoto | Blob; morePhotos?: (StoredPhoto | Blob)[] };
const put = async (b: Blob): Promise<StoredPhoto> => ({ buf: await b.arrayBuffer(), type: b.type });
const get = (p: StoredPhoto | Blob): Blob => (p instanceof Blob ? p : new Blob([p.buf], { type: p.type }));
async function toStored(c: SavedCard): Promise<Stored> {
  return { ...c, photo: c.photo ? await put(c.photo) : undefined, morePhotos: c.morePhotos ? await Promise.all(c.morePhotos.map(put)) : undefined };
}
function fromStored(s: Stored): SavedCard {
  return { ...s, photo: s.photo ? get(s.photo) : undefined, morePhotos: s.morePhotos?.map(get) };
}
// A stale editor may update an existing row only. Check and write in one transaction.
export function mergeSavedUpdate(previous: Stored | undefined, next: Stored): Stored & { revision: number } {
  if (!previous) throw new Error('This saved letter was deleted.');
  if ((previous.revision ?? 0) !== (next.revision ?? 0)) {
    throw new Error('This letter has changed. Reopen it from Saved before editing again.');
  }
  return {
    ...next,
    revision: (previous.revision ?? 0) + 1,
    photo: next.photo ?? previous.photo,
    morePhotos: next.morePhotos ?? previous.morePhotos,
  };
}

export async function saveCard(c: SavedCard, existing = false) {
  const record = await toStored(c);
  const database = await db();
  if (!existing) {
    await database.add('cards', { ...record, revision: 1 });
    return 1;
  }
  const tx = database.transaction('cards', 'readwrite');
  const previous: Stored | undefined = await tx.store.get(record.id);
  const updated = mergeSavedUpdate(previous, record);
  await Promise.all([tx.store.put(updated), tx.done]);
  return updated.revision;
}
// Convert blobs before opening the transaction. IndexedDB may close an idle
// transaction while a FileReader or Blob.arrayBuffer() promise is pending.
export async function addRestoredCards(cards: SavedCard[]) {
  if (!cards.length) return;
  const records = await Promise.all(cards.map(toStored));
  const tx = (await db()).transaction('cards', 'readwrite');
  await Promise.all([...records.map(record => tx.store.add({ ...record, revision: 1 })), tx.done]);
}

export async function replaceCard(old: SavedCard, next: SavedCard) {
  const record = await toStored(next);
  const tx = (await db()).transaction('cards', 'readwrite');
  const previous: Stored | undefined = await tx.store.get(old.id);
  if (!previous || (previous.revision ?? 0) !== (old.revision ?? 0)) throw new Error('The saved letter changed. Try saving again.');
  await Promise.all([tx.store.add({ ...record, revision: 1 }), tx.store.delete(old.id), tx.done]);
  return 1;
}

export async function listCards(): Promise<SavedCard[]> {
  const all = (await (await db()).getAllFromIndex('cards', 'createdAt')) as Stored[];
  return all.map(fromStored).reverse();
}
export async function getCard(id: string): Promise<SavedCard | undefined> {
  const s = (await (await db()).get('cards', id)) as Stored | undefined;
  return s && fromStored(s);
}
export async function deleteCard(id: string) { await (await db()).delete('cards', id); }
export async function clearAll() { await (await db()).clear('cards'); }
