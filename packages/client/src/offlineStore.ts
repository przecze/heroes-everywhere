// What this browser keeps for play without a connection, named in one place: the service worker's caches
// (public/sw.js is plain script and names them again: the names there and here must stay the same, byte for
// byte, or the files already downloaded are lost) and the browser databases (IndexedDB) the page keeps:
// heroes-saves (saves.ts), heroes-cloud-out (cloudSaves.ts), heroes-outbox (feedback/outbox.ts) and
// heroes-timeline (timeline/store.ts), each opened the same way here.
import { movedDb } from "./movedDb.ts";

/** The service worker's caches: the game's files, its videos and music, the app itself. */
export const CACHE = { game: "heroes-game-files-v1", media: "heroes-media-v1", app: "heroes-app-v1" } as const;

/** One request in one store of a database, answered with its result. */
export type StoreRequest = <T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => Promise<T>;

/**
 * A browser database at version 1 (`create` makes its stores the first time), moved from its earlier name
 * first (movedDb.ts). It's opened once and kept open; opened again after a failure, or when another tab
 * needs it closed. Every request rejects without IndexedDB (a private window, an old browser).
 */
export function idbStore(name: string, create: (db: IDBDatabase) => void): StoreRequest {
  let opening: Promise<IDBDatabase> | null = null;
  const open = () =>
    (opening ??= movedDb(name)
      .then(
        () =>
          new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open(name, 1);
            req.onupgradeneeded = () => create(req.result);
            req.onsuccess = () => {
              const d = req.result;
              // (Let go when another tab upgrades or deletes it, or the browser closes it: the next request opens it again.)
              d.onversionchange = () => (d.close(), (opening = null));
              d.onclose = () => (opening = null);
              resolve(d);
            };
            req.onerror = () => reject(req.error);
          }),
      )
      .catch((e) => {
        opening = null;
        throw e;
      }));
  return <T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) =>
    open().then(
      (d) =>
        new Promise<T>((resolve, reject) => {
          let req: IDBRequest<T>;
          try {
            req = fn(d.transaction(store, mode).objectStore(store));
          } catch (e) {
            // (Closed under us: opened again next time.)
            opening = null;
            return reject(e);
          }
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        }),
    );
}
