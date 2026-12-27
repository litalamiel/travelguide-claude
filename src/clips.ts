// Story videos a creator uploads (downloaded from their Instagram highlight).
// They are kept in this browser's IndexedDB (too big for localStorage) and, with an account, online too.
const DB = 'travelmaps-clips';
const STORE = 'clips';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Video storage is unavailable in this browser.'));
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { resolve(req.result); db.close(); };
    tx.onerror = tx.onabort = () => { reject(tx.error ?? new Error('Couldn’t save the video.')); db.close(); };
  });
}

export const newClipId = () => 'clip_' + Math.random().toString(36).slice(2, 10);
export const saveClip = (id: string, blob: Blob) => run('readwrite', (s) => s.put(blob, id)).then(() => id);
let source: ((id: string) => Promise<Blob | undefined>) | undefined;
/** Where to get a video that isn't on this device (set when accounts are on). */
export const setClipSource = (fn: typeof source) => { source = fn; };
/** The video, from this browser or else from the account. */
export async function getClip(id: string, online = true): Promise<Blob | undefined> {
  const here = await run<Blob | undefined>('readonly', (s) => s.get(id) as IDBRequest<Blob | undefined>).catch(() => undefined);
  if (here || !online || !source) return here;
  const got = await source(id);
  // Kept for next time. A full browser only means it's loaded again.
  if (got) await saveClip(id, got).catch(() => undefined);
  return got;
}
export const deleteClip = (id: string) => run('readwrite', (s) => s.delete(id)).then(() => undefined);

export const clearClips = () => run('readwrite', (s) => s.clear()).then(() => undefined);

const BACKUP = 'backup:before-account';
/** One copy of the work as it was before it first moved into an account. A later call doesn't replace it. */
export async function backupOnce(work: unknown) {
  if (!(await run('readonly', (s) => s.getKey(BACKUP)))) await run('readwrite', (s) => s.put(JSON.stringify(work), BACKUP));
}

/** A portrait JPEG from about half a second into the video, for thumbnails, pins and the place's photo.
 * 540 wide is sharp on phones and about the size of the photos people add themselves. */
export function videoThumb(blob: Blob, w = 540): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    const done = (fn: () => void) => { URL.revokeObjectURL(url); fn(); };
    v.onloadedmetadata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
    v.onseeked = () => {
      const scale = Math.min(1, w / (v.videoWidth || w));
      const c = document.createElement('canvas');
      c.width = Math.round((v.videoWidth || w) * scale); c.height = Math.round((v.videoHeight || w * 16 / 9) * scale);
      c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
      done(() => resolve(c.toDataURL('image/jpeg', 0.78)));
    };
    v.onerror = () => done(() => reject(new Error('This video format can’t be read in this browser.')));
  });
}
