// What the screens ask of the shelf: searching, ordering, duplicates and new seasons. No DOM here.
import { normalize, similarity, tight } from './parse.js';
import { SERIES, isSeen, watchedAll, seriesName } from './franchise.js';

export { watchedAll };

export const STATUS = { watched: 'Watched', watching: 'Watching', planned: 'Plan to watch', dropped: 'Dropped' };
export const SORTS = { new: 'Newest number first', old: 'Oldest number first', az: 'A to Z', score: 'Your score', year: 'Release year' };

const keys = new WeakMap();
function namesOn(e) {
  // Its own names, and the names of its other parts, so that "Shippuden" finds "Naruto".
  if (!keys.has(e)) keys.set(e, {
    own: [e.title, e.match?.en, e.match?.ro].filter(Boolean).map(normalize),
    parts: (e.parts || []).flatMap(p => [p.t, p.r]).filter(Boolean).map(normalize),
  });
  return keys.get(e);
}
// What people type for long names.
const SHORT = {
  jjk: 'jujutsu kaisen', mha: 'my hero academia', bnha: 'my hero academia', aot: 'attack on titan', snk: 'attack on titan',
  sao: 'sword art online', opm: 'one punch man', fma: 'fullmetal alchemist', fmab: 'fullmetal alchemist', hxh: 'hunter x hunter',
  jjba: 'jojo', kny: 'demon slayer', tpn: 'the promised neverland', cote: 'classroom of the elite', sxf: 'spy x family',
  csm: 'chainsaw man', bsd: 'bungo stray dogs', dbz: 'dragon ball z', nge: 'neon genesis evangelion', ngnl: 'no game no life',
  tensura: 'that time i got reincarnated as a slime', oregairu: 'my teen romantic comedy snafu', tg: 'tokyo ghoul',
  danmachi: 'is it wrong to try to pick up girls in a dungeon',
};
/** "jjk" -> "jujutsu kaisen", "mha season 3" -> "my hero academia season 3", or null. */
export function spelledOut(q) {
  const [, short, rest = ''] = normalize(q).match(/^(.*?)( (?:(?:season|part|s) ?\d.*|\d(?:st|nd|rd|th) season|\d|movie|film|ova))?$/) || [];
  const long = SHORT[(short || '').replace(/ /g, '')];
  return long ? long + rest : null;
}
const MAYBE = 6;
const begins = (names, words) => {
  const have = names.join(' ').split(' ');
  return words.every(w => have.some(x => x.startsWith(w)));
};
/** How directly an entry answers what was typed: 0 is its very name, higher is further off, null not at all. */
function closeness(e, q, words) {
  const { own, parts } = namesOn(e), joined = q.replace(/ /g, '');
  if (own.some(n => n.replace(/ /g, '') === joined)) return 0;
  if (own.some(n => n.startsWith(q))) return 1;
  if (begins(own, words)) return 2;
  // One season or film has to have all the words itself: scattered over several they mean nothing.
  if (parts.some(n => n.startsWith(q))) return 3;
  if (parts.some(n => begins([n], words))) return 4;
  // With the spaces left out, or else in the middle of a word of one name, which is only a maybe.
  if (joined.length >= 4 && own.some(n => n.split(' ').some((_, i, w) => w.slice(i).join('').startsWith(joined)))) return 5;
  if (own.some(n => words.every(w => w.length >= 3 && n.includes(w)))) return MAYBE;
  return null;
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
  const long = spelledOut(q);
  if (long) {
    const found = findOnShelf(long, list);
    if (found.hits.length && !found.close) return found;
  }
  const number = q.trim().match(/^#?(\d+)$/);
  const text = normalize(q), words = text.split(' ').filter(Boolean);
  const how = new Map();
  for (const e of list) {
    const c = number && e.n === Number(number[1]) ? -1 : words.length ? closeness(e, text, words) : null;
    if (c !== null) how.set(e, c);
  }
  const hits = [...how.keys()];
  if (hits.length || normalize(q).length < 3) {
    const found = sorted(hits, 'new').sort((a, b) => how.get(a) - how.get(b) || seen[a.status] - seen[b.status]);
    // `best`: those that answer as directly as the first. Only they can say "you've watched this".
    return { hits: found, best: found.filter(e => how.get(e) === how.get(found[0])), close: hits.length > 0 && hits.every(e => how.get(e) === MAYBE) };
  }
  // A typing slip rarely lands on the first letter, so a weak likeness without it is only chance.
  const like = name => { const s = similarity(q, name); return s >= 0.65 || normalize(name || '')[0] === text[0] ? s : 0; };
  const near = list
    // The series names of its seasons and films count for a little less: "narutp" is Naruto, saved as "Naruto Shippuden".
    .map(e => [e, Math.max(like(e.title), like(e.match?.en), like(e.match?.ro), ...(e.parts || []).map(p => 0.95 * like(seriesName(p.t))))])
    .filter(x => x[1] >= 0.55).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
  return { hits: near, best: [], close: true };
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
  // What is out: newest first. What is coming: soonest first, and last of all what has no date.
  const when = (a, b) => a.s === 'NOT_YET_RELEASED' ? (a.y || 9999) - (b.y || 9999) : (b.y || 9999) - (a.y || 9999);
  return [...found.values()].sort((a, b) => rank(a.part) - rank(b.part) || when(a.part, b.part) || b.part.id - a.part.id);
}
