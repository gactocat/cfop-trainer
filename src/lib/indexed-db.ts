// Opening and reading IndexedDB without waiting forever. WebKit (Safari, the
// iOS app's WKWebView) can leave an open or a read without any answer, most
// often after the app comes back from the background; a screen waiting on it
// would wait for good. Both end with an error after a while instead, so the
// caller can go on without the data and try again later.

/** How long an open, or a read, may take before it is given up. */
export const IDB_TIMEOUT_MS = 5000;

/** Settle with `promise`, or fail with a timeout after `ms`. */
export function within<T>(promise: Promise<T>, ms = IDB_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new DOMException('IndexedDB did not answer', 'TimeoutError')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}

/**
 * Open a database, creating its stores in `upgrade`. A connection that
 * answers after the timeout is closed at once. `onVersionChange` runs when
 * the database is to be deleted (developer mode's reset) after the
 * connection is closed, so the caller forgets it.
 */
export function openDatabase(name: string, version: number, upgrade: (db: IDBDatabase) => void, onVersionChange: () => void): Promise<IDBDatabase> {
  let late = false;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => {
      const db = request.result;
      if (late) {
        db.close();
        return;
      }
      // Let the database be deleted instead of blocking it.
      db.onversionchange = () => { db.close(); onVersionChange(); };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  return within(opening).catch((error: unknown) => {
    late = true;
    throw error;
  });
}
