/** A small promise wrapper over IndexedDB. Everything the app keeps in the browser goes through here. */

export type StoreName = 'assets' | 'files' | 'scenes' | 'films';
const NAMES: StoreName[] = ['assets', 'files', 'scenes', 'films'];

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('keygrip', 1);
    r.onupgradeneeded = () => { for (const n of NAMES) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; resolve(r.result); };
    r.onerror = () => { opening = null; reject(r.error ?? new Error('The browser refused to open its storage.')); };
  }));
}

async function run<T>(store: StoreName, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode), request = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error?.name === 'QuotaExceededError' ? new Error('The browser is out of storage space for this site. Remove a few items from the library and try again.') : tx.error ?? new Error('Saving failed.'));
  });
}

export const db = {
  get: <T>(store: StoreName, key: string) => run<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>),
  all: <T>(store: StoreName) => run<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>),
  put: (store: StoreName, key: string, value: unknown) => run(store, 'readwrite', (s) => s.put(value, key)),
  remove: (store: StoreName, key: string) => run(store, 'readwrite', (s) => s.delete(key)),
};

/** Settings small enough for localStorage, tolerant of private windows that forbid it. */
export const prefs = {
  get<T>(key: string, fallback: T): T { try { const v = localStorage.getItem(`keygrip.${key}`); return v === null ? fallback : (JSON.parse(v) as T); } catch { return fallback; } },
  set(key: string, value: unknown) { try { localStorage.setItem(`keygrip.${key}`, JSON.stringify(value)); } catch { /* storage is off; the setting lasts for this visit */ } },
};
