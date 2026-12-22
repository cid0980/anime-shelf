// The background job that finds posters and details for titles that have none yet.
import { popular, searchMany } from './anilist.js';
import { findMatches } from './finder.js';
import { slim } from './parse.js';
import * as store from './store.js';

let job = null;
let failed = false;
let again = 0; // a timer: a run that failed is tried again by itself
const listeners = new Set();
export const onProgress = fn => listeners.add(fn);
let finished = () => {};
export const onDone = fn => { finished = fn; };
const tell = () => listeners.forEach(fn => fn(status()));
const waiting = () => store.all().filter(e => !e.tried).sort((a, b) => (b.n || 0) - (a.n || 0));

export function status() {
  // The time left, at the pace so far. None until there is something to judge by.
  const left = job && job.done > 20 ? (job.total - job.done) * (Date.now() - job.began) / job.done : 0;
  return { running: !!job, done: job?.done || 0, total: job?.total || 0, waiting: waiting().length, failed, minutes: Math.ceil(left / 60000) };
}

export function start() {
  clearTimeout(again);
  if (job) return;
  failed = false;
  const items = waiting();
  if (!items.length || !navigator.onLine) return tell();
  const controller = new AbortController();
  const mine = job = { controller, done: 0, total: items.length, began: Date.now() };
  tell();
  findMatches(items, {
    search: searchMany,
    popular,
    signal: controller.signal,
    onResult: (entry, found) => {
      mine.done++;
      const cur = store.get(entry.id);
      if (cur && !cur.tried) store.write([{ ...cur, tried: true, match: found ? { ...slim(found.media), sure: found.sure } : null }], { derived: true });
      if (job === mine) tell();
    },
  }).then(() => {
    if (job !== mine) return;
    job = null;
    tell();
    if (items.length > 1) finished(items.length, items.filter(x => store.get(x.id) && !store.get(x.id).match).length);
    start(); // whatever was added while this run was going
  }).catch(() => {
    if (job !== mine) return;
    job = null;
    failed = !controller.signal.aborted;
    if (failed) again = setTimeout(start, 30000);
    tell();
  });
}

export function stop() {
  clearTimeout(again);
  job?.controller.abort();
  job = null;
  failed = false;
  tell();
}
export function restart() { stop(); start(); }
addEventListener('online', () => job || failed ? restart() : start());
