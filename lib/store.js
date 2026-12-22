// The shelf lives in IndexedDB on this device, with a copy in memory so searching is instant.
// Deleting only marks an entry, so that syncing can carry the removal to other devices.
import { titleKey } from './keys.js';
import { stamped } from './sync.js';
import { tidyPlan } from './shelf.js';
import * as keep from './keep.js';

const entries = new Map();
const listeners = new Set();
let db = null;
let channel = null;
let copying = 0; // a timer: the spare copy is written shortly after a change

const saveCopy = () => { if (copying) { clearTimeout(copying); copying = 0; keep.keepCopy([...entries.values()]); } };
const copySoon = () => { copying ||= setTimeout(saveCopy, 1500); };

const wait = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
const table = mode => db.transaction('entries', mode).objectStore('entries');
const emit = (ids, info) => listeners.forEach(fn => fn(ids, info));

let opened; // called once the database is open
const isOpen = new Promise(ok => { opened = ok; });
const unwritten = new Map(); // changed while it was still opening

/** Puts the spare copy on screen while the database opens. True if there is anything to show. */
export function preview() {
  for (const e of keep.copy()) entries.set(e.id, e);
  return all().length > 0;
}

/** `fresh`: the database did not exist. `restored`: how many came back from the spare copy. */
export async function init() {
  const open = indexedDB.open('anime-shelf', 1);
  let fresh = false;
  open.onupgradeneeded = () => {
    fresh = true;
    open.result.createObjectStore('entries', { keyPath: 'id' });
    open.result.createObjectStore('meta'); // things that can be fetched again, and sync bookkeeping
  };
  db = await wait(open);
  db.onversionchange = () => db.close();
  const kept = new Map((await wait(table('readonly').getAll())).map(e => [e.id, e]));
  // The spare copy is written without `parts` when there is no room for them. Nothing ever removes them,
  // so what comes from the copy must not take them out of the database.
  const whole = e => (e.parts || !kept.get(e.id)?.parts ? e : { ...e, parts: kept.get(e.id).parts });
  // What the spare copy has and the database hasn't, or has newer: the phone cleared it or lost writes.
  const spare = keep.copy().filter(e => !unwritten.has(e.id) && (!kept.has(e.id) || e.updated > kept.get(e.id).updated)).map(whole);
  // An entry already on screen stays the same object unless the database has something else, so its row stays.
  for (const e of kept.values()) {
    const shown = entries.get(e.id);
    if (!shown || shown.updated < e.updated || (shown.updated === e.updated && !shown.parts !== !e.parts)) entries.set(e.id, e);
  }
  if (unwritten.size) {
    const tx = db.transaction('entries', 'readwrite');
    for (const e of unwritten.values()) {
      if (entries.get(e.id) !== e) continue;
      entries.set(e.id, whole(e));
      tx.objectStore('entries').put(entries.get(e.id));
    }
    unwritten.clear();
  }
  opened();
  if (spare.length) write(spare, { stamp: false, from: 'restore' });
  else if (entries.size) copySoon();
  globalThis.addEventListener?.('pagehide', saveCopy);
  // A phone may end an app it has put away without saying so, so the copy is made as it leaves the screen.
  globalThis.document?.addEventListener('visibilitychange', () => document.hidden && saveCopy());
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
  return { fresh, restored: spare.filter(e => !e.deleted).length };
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
  const tx = db?.transaction('entries', 'readwrite');
  for (const item of list) {
    const e = stamp ? stamped(item, entries.get(item.id), derived ? 0 : now) : item;
    entries.set(e.id, e);
    if (tx) tx.objectStore('entries').put(e);
    else unwritten.set(e.id, e);
  }
  const ids = list.map(e => e.id);
  if (tx) {
    tx.oncomplete = () => channel?.postMessage(ids);
    tx.onabort = () => emit(ids, { from: 'error', error: tx.error });
  }
  emit(ids, { from });
  copySoon();
}
export const put = e => write([e]);
/** After adding or removing: numbers with none missing or used twice. `undo` puts the old ones back. */
export function tidyNumbers() {
  const plan = tidyPlan(all());
  const set = pairs => write(pairs.flatMap(([id, n]) => (raw(id) ? [{ ...raw(id), n }] : [])));
  const before = plan.map(x => [x.entry.id, x.entry.n]);
  set(plan.map(x => [x.entry.id, x.to]));
  return { changed: plan.length, undo: () => set(before) };
}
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

export const getMeta = async key => { await isOpen; return wait(db.transaction('meta').objectStore('meta').get(key)); };
export const setMeta = async (key, value) => { await isOpen; return wait(db.transaction('meta', 'readwrite').objectStore('meta').put(value, key)); };
