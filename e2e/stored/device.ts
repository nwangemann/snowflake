// What the page keeps on a device, as one JSON file: every record of its database and its settings
// in localStorage. `readDevice` takes it out of a browser and `fillDevice` puts it into another, by
// themselves: nothing here uses the app's own code, so what is compared is what is really stored.
// A picture is bytes in the database (an ArrayBuffer) and text in the file. One that is a Blob in the
// database, as an earlier version stored it, is told apart in the file by its `blob`, its type.

import type { Page } from '@playwright/test';

/** A picture as text. */
export interface Picture {
  base64: string;
  blob?: string;
}

/** A record of the `flakes` store as it is stored, with its picture as text. */
export interface StoredFlake {
  id: string;
  doc: { version: number; n: number; cuts: unknown[] };
  name: string;
  number: number;
  createdAt: number;
  thumb: Picture | null;
  folded?: true;
  redo?: unknown[];
  ordinal?: number;
  variantOf?: number | null;
  draft?: string;
}

/** The working document as it is stored. */
export interface StoredWork {
  doc: StoredFlake['doc'];
  redo: unknown[];
}

export interface StoredIndex {
  name: string;
  keyPath: string;
  unique: boolean;
}

export interface Device {
  /** The database's version and its stores, so that a later release meets them as they were. */
  database: {
    name: string;
    version: number;
    stores: { name: string; keyPath: string | null; indexes: StoredIndex[] }[];
  };
  /** The `work` store, by key. */
  work: Record<string, unknown> & { current: StoredWork; highest: number };
  /** The `flakes` store. */
  flakes: StoredFlake[];
  /** localStorage. */
  settings: Record<string, string>;
}

const DATABASE = 'snowflake';
const EMPTY_PAGE = '/empty-page';

/** Opens a page of the site with nothing on it: the app does not run, and its storage is at hand. */
export async function openEmptyPage(page: Page): Promise<void> {
  await page.route(`**${EMPTY_PAGE}`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>empty</title>' }),
  );
  await page.goto(EMPTY_PAGE);
}

// The functions below run in the page. Anything a JSON file would lose or change is an error.
const READ = `(async () => {
  const done = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const base64 = (buffer) => {
    let binary = '';
    for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
    return btoa(binary);
  };
  const text = async (value, path) => {
    if (value instanceof ArrayBuffer) return { base64: base64(value) };
    if (value instanceof Blob) return { blob: value.type, base64: base64(await value.arrayBuffer()) };
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0)) return value;
    if (Array.isArray(value))
      return Promise.all(value.map((part, i) => text(part, path + '[' + i + ']')));
    if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      const parts = await Promise.all(
        Object.entries(value).map(async ([key, part]) => [key, await text(part, path + '.' + key)]),
      );
      return Object.fromEntries(parts);
    }
    throw new Error('not kept by JSON: ' + path);
  };
  const db = await done(indexedDB.open('${DATABASE}'));
  try {
    const names = [...db.objectStoreNames];
    const tx = db.transaction(names);
    const stores = names.map((name) => {
      const store = tx.objectStore(name);
      const indexes = [...store.indexNames].map((index) => {
        const { keyPath, unique } = store.index(index);
        return { name: index, keyPath, unique };
      });
      return { name, keyPath: store.keyPath, indexes };
    });
    const [keys, values, flakes] = await Promise.all([
      done(tx.objectStore('work').getAllKeys()),
      done(tx.objectStore('work').getAll()),
      done(tx.objectStore('flakes').getAll()),
    ]);
    return {
      database: { name: db.name, version: db.version, stores },
      work: await text(Object.fromEntries(keys.map((key, i) => [key, values[i]])), 'work'),
      flakes: await text(flakes, 'flakes'),
      settings: { ...localStorage },
    };
  } finally {
    db.close();
  }
})()`;

const FILL = `async (device) => {
  const whole = (value) => {
    if (Array.isArray(value)) return value.map(whole);
    if (typeof value !== 'object' || value === null) return value;
    if (typeof value.base64 === 'string') {
      const { buffer } = Uint8Array.from(atob(value.base64), (letter) => letter.charCodeAt(0));
      return value.blob === undefined ? buffer : new Blob([buffer], { type: value.blob });
    }
    return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, whole(part)]));
  };
  const { name, version, stores } = device.database;
  for (const [key, value] of Object.entries(device.settings)) localStorage.setItem(key, value);
  await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      for (const { name, keyPath, indexes } of stores) {
        const store = request.result.createObjectStore(name, keyPath === null ? {} : { keyPath });
        for (const index of indexes)
          store.createIndex(index.name, index.keyPath, { unique: index.unique });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['work', 'flakes'], 'readwrite');
      const failed = () => {
        db.close();
        reject(tx.error ?? new Error('not stored'));
      };
      tx.onerror = failed;
      tx.onabort = failed;
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      for (const [key, value] of Object.entries(device.work))
        tx.objectStore('work').put(whole(value), key);
      for (const flake of device.flakes) tx.objectStore('flakes').put(whole(flake));
    };
  });
}`;

/** Everything the page has stored in this browser. */
export const readDevice = (page: Page): Promise<Device> => page.evaluate<Device>(READ);

/** Stores all of it in a browser that holds nothing yet. The page must be an empty one. */
export const fillDevice = (page: Page, device: Device): Promise<void> =>
  page.evaluate(`(${FILL})(${JSON.stringify(device)})`);

/** A fingerprint of the paper on the table, or of the open flake: every point of its outlines. */
export const paperOf = (page: Page): Promise<string> =>
  page.evaluate(`(async () => {
    const { papers } = window.__snow.store.getState().history;
    const bytes = new TextEncoder().encode(JSON.stringify(papers.at(-1)));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...digest.slice(0, 8)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  })()`);
