// What the screens ask of the shelf: searching, ordering, duplicates and new seasons. No DOM here.
import { normalize, similarity } from './parse.js';

export const STATUS = { watched: 'Watched', watching: 'Watching', planned: 'Plan to watch', dropped: 'Dropped' };
export const SORTS = { new: 'Newest number first', old: 'Oldest number first', az: 'A to Z', score: 'Your score', year: 'Release year' };

const keys = new WeakMap();
function searchKey(e) {
  if (!keys.has(e)) keys.set(e, normalize([e.title, e.match?.en, e.match?.ro].filter(Boolean).join(' / ')));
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
  const hits = list.filter(e => (number && e.n === Number(number[1])) || (words.length && words.every(w => searchKey(e).includes(w))));
  if (hits.length || normalize(q).length < 3) return { hits: sorted(hits, 'new').sort((a, b) => seen[a.status] - seen[b.status]), close: false };
  const near = list
    .map(e => [e, Math.max(similarity(q, e.title), similarity(q, e.match?.en), similarity(q, e.match?.ro))])
    .filter(x => x[1] >= 0.55).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
  return { hits: near, close: true };
}

export const baseTitle = t => normalize(String(t).replace(/\s*[([][^()[\]]*[)\]]/g, ''));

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

/** "(all seasons, movie)" means the sequels are already watched too. */
export const watchedAll = e => /[([][^)\]]*\b(all|complete|completed)\b[^)\]]*[)\]]/i.test(e.title);

// Mini episodes made to promote a series are not a new season.
const promo = (media, from) => media.duration > 0 && media.duration <= 6 && (from.match.minutes || 24) > 6;

/**
 * Sequels of what was watched that are not on the shelf yet.
 * relations: {mediaId: [{type, media}]}; hidden: media ids the user dismissed.
 */
export function newSeasons(list, relations, hidden = new Set()) {
  const haveIds = new Set(list.map(e => e.match?.id).filter(Boolean));
  const haveNames = new Set(list.flatMap(e => [baseTitle(e.title)]));
  const found = new Map();
  for (const e of list) {
    if (!e.match || watchedAll(e) || !['watched', 'watching'].includes(e.status)) continue;
    for (const { type, media } of relations[e.match.id] || []) {
      if (type !== 'SEQUEL' || media.type !== 'ANIME' || media.isAdult || ['MUSIC', 'SPECIAL'].includes(media.format)) continue;
      if (haveIds.has(media.id) || hidden.has(media.id) || found.has(media.id) || promo(media, e)) continue;
      if ([media.title?.english, media.title?.romaji].some(t => t && haveNames.has(baseTitle(t)))) continue;
      found.set(media.id, { from: e, media });
    }
  }
  const when = m => (m.startDate?.year || m.seasonYear || 0) * 10000 + (m.startDate?.month || 0) * 100 + (m.startDate?.day || 0);
  const rank = m => (m.status === 'RELEASING' ? 0 : m.status === 'FINISHED' ? 1 : 2);
  return [...found.values()].sort((a, b) => rank(a.media) - rank(b.media) || when(b.media) - when(a.media));
}
