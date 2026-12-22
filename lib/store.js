// The shelf lives in IndexedDB on this device, with a copy in memory so searching is instant.
// Deleting only marks an entry, so that syncing can carry the removal to other devices.
import { titleKey } from './keys.js';
import { stamped } from './sync.js';

const entries = new Map();
const listeners = new Set();
let db = null;
let channel = null;

const wait = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
const table = mode => db.transaction('entries', mode).objectStore('entries');
const emit = (ids, info) => listeners.forEach(fn => fn(ids, info));

export async function init() {
  const open = indexedDB.open('anime-shelf', 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('entries', { keyPath: 'id' });
    open.result.createObjectStore('meta'); // things that can be fetched again, and sync bookkeeping
  };
  db = await wait(open);
  db.onversionchange = () => db.close();
  for (const e of await wait(table('readonly').getAll())) entries.set(e.id, e);
  if ('BroadcastChannel' in globalThis) {
    channel = new BroadcastChannel('anime-shelf');
    channel.onmessage = async ev => {
      for (const id of ev.data) {
        const e = await wait(table('readonly').get(id));
        if (e) entries.set(id, e);
      }
      emit(ev.data, { from: 'tab' });
    };
  }
}

export const onChange = fn => listeners.add(fn);
export const everything = () => [...entries.values()];
export const all = () => everything().filter(e => !e.deleted);
export const raw = id => entries.get(id) || null;
export const get = id => { const e = entries.get(id); return e && !e.deleted ? e : null; };

/** `derived`: something the app looked up itself. It must not outrank an edit made on another device. */
export function write(list, { stamp = true, from = 'local', derived = false } = {}) {
  if (!list.length) return;
  const now = Date.now();
  const tx = db.transaction('entries', 'readwrite');
  for (const item of list) {
    const e = stamp ? stamped(item, entries.get(item.id), derived ? 0 : now) : item;
    entries.set(e.id, e);
    tx.objectStore('entries').put(e);
  }
  const ids = list.map(e => e.id);
  tx.oncomplete = () => channel?.postMessage(ids);
  tx.onabort = () => emit(ids, { from: 'error', error: tx.error });
  emit(ids, { from });
}
export const put = e => write([e]);
export function remove(id) {
  const e = get(id);
  if (e) write([{ ...e, deleted: true }]);
  return e;
}

export { titleKey };

/** An id from the title, so the same anime added on two devices becomes one entry. */
export function freeId(title, taken = new Set()) {
  const base = 't:' + titleKey(title);
  let id = base, k = 1;
  while (taken.has(id) || get(id)) id = base + '~' + ++k;
  return id;
}

export function make({ id, title, n = null, status = 'watched', score = null, note = '', match = null, tried = false }) {
  return { id: id || freeId(title), title: title.trim(), n, status, score, note, match, tried, added: Date.now(), updated: Date.now() };
}

export const findTitle = title => { const k = titleKey(title); return k ? all().find(e => titleKey(e.title) === k) || null : null; };
export const findMedia = mediaId => all().find(e => e.match?.id === mediaId) || null;
export const nextNumber = () => all().reduce((m, e) => Math.max(m, e.n || 0), 0) + 1;

export const getMeta = key => wait(db.transaction('meta').objectStore('meta').get(key));
export const setMeta = (key, value) => wait(db.transaction('meta', 'readwrite').objectStore('meta').put(value, key));
