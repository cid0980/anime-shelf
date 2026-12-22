// A stand-in shelf and online copy for testing sync without a browser.
import { stamped } from '../lib/sync.js';

export function shelf() {
  const entries = new Map();
  return {
    raw: id => entries.get(id) || null,
    drop: id => entries.delete(id), // as if the device had lost it
    everything: () => [...entries.values()],
    all: () => [...entries.values()].filter(e => !e.deleted),
    write(list, { stamp = true, derived = false } = {}) {
      for (const item of list) entries.set(item.id, stamp ? stamped(item, entries.get(item.id), derived ? 0 : Date.now()) : item);
    },
  };
}

export const entry = (id, extra = {}) => ({ id: 't:' + id, title: id, n: null, status: 'watched', score: null, note: '', match: null, tried: false, added: 1, ...extra });

/** A device: its shelf and its memory of where the last sync stopped. */
export function device(remote, syncOnce, uid = 'me') {
  const local = shelf();
  let state = { uid, cursor: null };
  return { local, sync: full => syncOnce(local, remote, state, s => { state = s; }, full), put: e => local.write([e]), get: id => local.raw('t:' + id) };
}
