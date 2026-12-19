const DB_NAME = 'rehearse-db';
const DB_VERSION = 1;

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('songs')) {
        db.createObjectStore('songs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('sections')) {
        const s = db.createObjectStore('sections', { keyPath: 'id' });
        s.createIndex('by_songId', 'songId', { unique: false });
      }
      if (!db.objectStoreNames.contains('markers')) {
        const s = db.createObjectStore('markers', { keyPath: 'id' });
        s.createIndex('by_songId', 'songId', { unique: false });
      }
      if (!db.objectStoreNames.contains('practiceLogs')) {
        const s = db.createObjectStore('practiceLogs', { keyPath: 'id' });
        s.createIndex('by_songId', 'songId', { unique: false });
        s.createIndex('by_date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('files')) {
        const s = db.createObjectStore('files', { keyPath: 'id' });
        s.createIndex('by_songId', 'songId', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txPromise(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        try {
          result = fn(store, tx);
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
        tx.onerror = () => reject(tx.error || (result && result.error));
        tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
      })
  );
}

export function getAll(storeName) {
  return txPromise(storeName, 'readonly', (store) => store.getAll());
}

export function getOne(storeName, key) {
  return txPromise(storeName, 'readonly', (store) => store.get(key));
}

export function getByIndex(storeName, indexName, value) {
  return txPromise(storeName, 'readonly', (store) => store.index(indexName).getAll(value));
}

export function putOne(storeName, record) {
  return txPromise(storeName, 'readwrite', (store) => store.put(record)).then(() => record);
}

export function deleteOne(storeName, key) {
  return txPromise(storeName, 'readwrite', (store) => store.delete(key));
}

export async function deleteSongCascade(songId) {
  const [sections, markers, logs, files] = await Promise.all([
    getByIndex('sections', 'by_songId', songId),
    getByIndex('markers', 'by_songId', songId),
    getByIndex('practiceLogs', 'by_songId', songId),
    getByIndex('files', 'by_songId', songId)
  ]);

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['songs', 'sections', 'markers', 'practiceLogs', 'files'], 'readwrite');
    tx.objectStore('songs').delete(songId);
    for (const r of sections) tx.objectStore('sections').delete(r.id);
    for (const r of markers) tx.objectStore('markers').delete(r.id);
    for (const r of logs) tx.objectStore('practiceLogs').delete(r.id);
    for (const r of files) tx.objectStore('files').delete(r.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function seedIfNeeded(createSeedFn) {
  const seeded = await getOne('meta', 'seeded');
  if (seeded && seeded.value) return false;
  const existingSongs = await getAll('songs');
  if (existingSongs.length === 0) {
    const { song, sections } = createSeedFn();
    await putOne('songs', song);
    for (const sec of sections) {
      await putOne('sections', sec);
    }
  }
  await putOne('meta', { key: 'seeded', value: true });
  return true;
}
