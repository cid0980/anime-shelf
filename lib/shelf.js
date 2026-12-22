// What the screens ask of the shelf: searching, ordering, duplicates and new seasons. No DOM here.
import { normalize, similarity, tight } from './parse.js';
import { SERIES, isSeen, watchedAll } from './franchise.js';

export { watchedAll };

export const STATUS = { watched: 'Watched', watching: 'Watching', planned: 'Plan to watch', dropped: 'Dropped' };
export const SORTS = { new: 'Newest number first', old: 'Oldest number first', az: 'A to Z', score: 'Your score', year: 'Release year' };

const keys = new WeakMap();
function searchKey(e) {
  // The names of its other parts too, so that "Shippuden" finds "Naruto".
  if (!keys.has(e)) keys.set(e, normalize([e.title, e.match?.en, e.match?.ro, ...(e.parts || []).flatMap(p => [p.t, p.r])].filter(Boolean).join(' / ')));
  return keys.get(e);
}

const byNumber = (a, b) => (b.n ?? 1e9) - (a.n ?? 1e9) || b.added - a.added;
const sorters = {
  new: byNumber,
  old: (a, b) => (a.n ?? 1e9) - (b.n ?? 1e9) || a.added - b.added,
  az: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }),
  score: (a, b) => (b.score || 0) - (a.score || 0) || byNumber(a, b),
  year: (a, b) => (b.match?.year || 0) - (a.match?.year || 0) || byNumber(a, b),
};
export const sorted = (list, sort) => [...list].sort(sorters[sort] || byNumber);

/** A poster that may be wrong, or none found, and not yet settled by hand. */
export const needsCheck = e => e.match ? !e.match.sure : !!e.tried && !e.noPoster;

/** Heading a row falls under, so a list of hundreds stays readable. */
export function sectionOf(e, sort) {
  if (sort === 'az') return /\p{L}/u.test([...e.title][0]) ? [...e.title.normalize('NFKD')][0].toUpperCase() : '#';
  if (sort === 'score') return e.score ? `Scored ${e.score}` : 'No score yet';
  if (sort === 'year') return e.match?.year ? String(e.match.year) : 'Year unknown';
  if (!e.n) return 'Not numbered yet';
  const from = Math.floor((e.n - 1) / 100) * 100 + 1;
  return `${from} – ${from + 99}`;
}

const seen = { watched: 0, watching: 1, dropped: 2, planned: 3 };

/** "Have I watched it?": by number, by every word, else the closest names. */
export function findOnShelf(q, list) {
  const number = q.trim().match(/^#?(\d+)$/);
  const words = normalize(q).split(' ').filter(Boolean);
  const joined = tight(q);
  const unspaced = e => joined.length >= 4 && [e.title, e.match?.en, e.match?.ro].some(t => t && tight(t).includes(joined));
  const hits = list.filter(e => (number && e.n === Number(number[1])) || (words.length && words.every(w => searchKey(e).includes(w))) || unspaced(e));
  if (hits.length || normalize(q).length < 3) return { hits: sorted(hits, 'new').sort((a, b) => seen[a.status] - seen[b.status]), close: false };
  const near = list
    .map(e => [e, Math.max(similarity(q, e.title), similarity(q, e.match?.en), similarity(q, e.match?.ro))])
    .filter(x => x[1] >= 0.55).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
  return { hits: near, close: true };
}

export const baseTitle = t => normalize(String(t).replace(/\s*[([][^()[\]]*[)\]]/g, ''));

/**
 * Numbers running 1, 2, 3… with none missing or used twice: [{ entry, to }] for those that have to change.
 * The second of two with one number first fills an empty number, then whatever is still empty closes up.
 */
export function tidyPlan(list) {
  const numbered = sorted(list.filter(e => e.n), 'old');
  const at = new Map(), taken = new Set(), extra = [];
  for (const e of numbered) {
    if (taken.has(e.n)) extra.push(e);
    else { taken.add(e.n); at.set(e.id, e.n); }
  }
  let free = 1;
  for (const e of extra) {
    while (taken.has(free)) free++;
    taken.add(free);
    at.set(e.id, free);
  }
  return [...numbered].sort((a, b) => at.get(a.id) - at.get(b.id))
    .map((entry, i) => ({ entry, to: i + 1 })).filter(x => x.to !== x.entry.n);
}

/** Entries that may be the same anime written twice: same poster match, or same name outside brackets. */
export function duplicateGroups(list) {
  const parent = new Map(list.map(e => [e.id, e.id]));
  const root = id => { while (parent.get(id) !== id) id = parent.get(id); return id; };
  const seen = new Map();
  for (const e of list) {
    for (const key of [e.match?.id && 'm' + e.match.id, 't' + baseTitle(e.title)]) {
      if (!key || key === 't') continue;
      if (seen.has(key)) parent.set(root(e.id), root(seen.get(key)));
      else seen.set(key, e.id);
    }
  }
  const groups = new Map();
  for (const e of list) groups.set(root(e.id), [...(groups.get(root(e.id)) || []), e]);
  return [...groups.values()].filter(g => g.length > 1).map(g => sorted(g, 'old'));
}

/**
 * Seasons (and new films) of what was watched that aren't marked yet, for the Seasons page.
 * hidden: ids the user dismissed. Each is {from: entry, part}.
 */
export function newSeasons(list, hidden = new Set(), year = new Date().getFullYear()) {
  const marked = new Set(list.flatMap(e => [e.match?.id, ...(e.also || [])]).filter(Boolean));
  const names = new Set(list.map(e => baseTitle(e.title)));
  const found = new Map();
  for (const e of list) {
    if (!e.match || !e.parts || !['watched', 'watching'].includes(e.status)) continue;
    for (const p of e.parts) {
      if (marked.has(p.id) || hidden.has(p.id) || found.has(p.id) || isSeen(e, p, year)) continue;
      if (!SERIES.has(p.f) && p.f !== 'MOVIE') continue; // specials and extras aren't seasons
      // Mini episodes made to promote a series are not a new season.
      if (p.d > 0 && p.d <= 6 && (e.match.minutes || 24) > 6) continue;
      if ([p.t, p.r].some(t => t && names.has(baseTitle(t)))) continue;
      found.set(p.id, { from: e, part: p });
    }
  }
  const rank = p => (p.s === 'RELEASING' ? 0 : p.s === 'FINISHED' ? 1 : 2);
  return [...found.values()].sort((a, b) => rank(a.part) - rank(b.part) || (b.part.y || 9999) - (a.part.y || 9999) || b.part.id - a.part.id);
}
