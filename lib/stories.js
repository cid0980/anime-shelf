// The background job that learns which other parts belong to each anime on the shelf
// (seasons, movies, extras), and looks again weekly so that new seasons are noticed.
import { relationsFor } from './anilist.js';
import { families, part } from './franchise.js';
import * as store from './store.js';

const WEEK = 7 * 24 * 3600e3;
let job = null, failed = false, again = false;
const listeners = new Set();
export const onProgress = fn => listeners.add(fn);
export const status = () => ({ running: !!job, done: job?.done || 0, total: job?.total || 0, failed });
const tell = () => listeners.forEach(fn => fn(status()));

const seed = m => ({ id: m.id, type: 'ANIME', format: m.format, seasonYear: m.year, duration: m.minutes, episodes: m.episodes, title: { english: m.en, romaji: m.ro }, coverImage: { medium: m.cover } });
/** An entry whose poster is settled, and so whose story can be looked up. */
const known = e => e.match?.sure && e.match.id;
/** Compared by value: the online copy hands fields back in another order. */
const sig = parts => JSON.stringify(parts?.map(p => [p.id, p.t, p.r, p.f, p.y, p.s, p.e, p.d, p.c, p.a]));

/** Entries whose seasons and films are not known yet. */
export const unread = () => store.all().filter(e => known(e) && !e.parts);

/** Looks up what these belong to and saves it. */
async function read(batch, checked, lookup = relationsFor) {
  const found = await families(batch.map(e => seed(e.match)), lookup);
  const changed = [];
  for (const e of batch) {
    const now = store.get(e.id);
    if (!now || now.match?.id !== e.match.id) continue; // removed or given another poster meanwhile
    checked[e.match.id] = Date.now();
    const parts = found.get(e.match.id).map(part).sort((a, b) => (a.y || 9999) - (b.y || 9999) || a.id - b.id);
    if (sig(parts) !== sig(now.parts)) changed.push({ ...now, parts });
  }
  store.write(changed, { derived: true });
  await store.setMeta('stories', checked);
}

/** For a question about some entries: those are read now, ahead of the background job. */
export async function learn(list) {
  const due = list.filter(e => known(e) && !e.parts);
  // No pause between requests: someone is waiting for the answer.
  if (due.length) await read(due.slice(0, 50), (await store.getMeta('stories')) || {}, ids => relationsFor(ids, { gap: 0 }));
}

/** Fills in the parts of new entries, and refreshes those not checked for a week. `all` checks every one. */
export async function start({ all = false } = {}) {
  if (job) { again = true; return; }
  if (!navigator.onLine) return;
  const mine = job = { done: 0, total: 0 };
  failed = false;
  try {
    const checked = (await store.getMeta('stories')) || {};
    // New entries (a search adds only the parts it happened to list), then the watched ones once a week.
    // (and once, those still airing whose episodes so far were never counted).
    const due = store.all().filter(e => known(e) && (!e.parts || !checked[e.match.id]
      || e.parts.some(p => p.id === e.match.id && p.s === 'RELEASING' && !p.e && p.a === undefined)
      || ((e.status === 'watched' || e.status === 'watching') && (all || Date.now() - checked[e.match.id] >= WEEK))));
    mine.total = due.length;
    if (due.length) tell();
    for (let i = 0; i < due.length; i += 50) {
      const batch = due.slice(i, i + 50);
      await read(batch, checked);
      mine.done = i + batch.length;
      tell();
    }
  } catch {
    failed = true;
  }
  job = null;
  tell();
  if (again && !failed) { again = false; start(); }
}

addEventListener('online', () => start());
