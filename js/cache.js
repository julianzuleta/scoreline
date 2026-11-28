// Tiny key/value cache: IndexedDB with an in-memory fallback.
// Finished matchdays are immutable, so they are cached "forever"; live/upcoming
// payloads are stored with a timestamp and callers decide the TTL.

const DB_NAME = 'scoreline';
const STORE = 'kv';
const mem = new Map();
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function tx(db, mode, fn) {
  return new Promise((resolve) => {
    try {
      const t = db.transaction(STORE, mode);
      const store = t.objectStore(STORE);
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

/** @returns {Promise<{value:any, ts:number}|undefined>} */
export async function cacheGet(key) {
  if (mem.has(key)) return mem.get(key);
  const db = await openDb();
  if (!db) return undefined;
  const rec = await tx(db, 'readonly', (s) => s.get(key));
  if (rec) mem.set(key, rec);
  return rec;
}

export async function cacheSet(key, value) {
  const rec = { value, ts: Date.now() };
  mem.set(key, rec);
  const db = await openDb();
  if (db) await tx(db, 'readwrite', (s) => s.put(rec, key));
  return rec;
}

export async function cacheClear() {
  mem.clear();
  const db = await openDb();
  if (db) await tx(db, 'readwrite', (s) => s.clear());
}
