// Pure helpers: reading a pasted list, comparing titles, choosing the best AniList match.

/** Lines such as "640) Title", "12. Title", "- [x] Title" or just "Title". */
export function parseList(text) {
  const items = [];
  for (const raw of String(text).split(/\r?\n/)) {
    let line = raw.replace(/\u00a0/g, ' ').trim();
    line = line.replace(/^(?:[-*•]\s+)?(?:\[[ xX]?\]|[☐☑])\s*/, '').replace(/^[-*•]\s+/, '').trim();
    if (!line) continue;
    // ")" and "]" may touch the title; ".", ":" and "-" need a space, so "3-gatsu no Lion" stays whole.
    const m = line.match(/^(\d{1,5})\s*(?:[)\]]\s*|[.:\-–]\s+)(.*)$/);
    const n = m ? Number(m[1]) : null;
    const title = (m ? m[2] : line).trim();
    if (!title) continue;
    if (n === null && /:$/.test(title)) continue; // a heading such as "Anime list:"
    items.push({ n, title });
  }
  return items;
}

// Latin accents only: AniList's search finds nothing for "Fiancé" written with the accent.
export function plain(s) {
  return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/[’`]/g, "'");
}

export function normalize(s) {
  return plain(s)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/'/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

// Without the spaces too, so that "rezero" is "Re:Zero" and "one punchman" is "One Punch Man".
export const tight = s => normalize(s).replace(/ /g, '');

const ANNOTATION = /^(all\b.*|complete\b.*|season\b.*|s\d+\b.*|\d+(st|nd|rd|th)?\s*seasons?\b.*|movies?\b.*|ovas?\b.*|uncensored|censored|dub(bed)?|sub(bed)?|re-?watch.*|both\b.*)$/i;

/**
 * Searches to try for one line, best first. `w` is how much a result that resembles this
 * wording counts; 0 marks a loosened search that only helps to find candidates.
 */
export function searchTerms(title) {
  const full = plain(title).trim();
  const inside = [...full.matchAll(/[([]([^()[\]]{3,})[)\]]/g)].map(m => m[1].trim());
  const written = full.replace(/\s*[([][^()[\]]*[)\]]/g, ' ').replace(/~/g, ' ').replace(/\s+/g, ' ').trim() || full;
  const bare = written.replace(/^(.{3,}?)\s+(?:the\s+)?anime$/i, '$1'); // "overtake anime" is Overtake!, not its "mini anime"
  const terms = [{ q: bare, w: 1 }];
  const add = (q, w, strict) => {
    q = q.trim();
    if (normalize(q).length > 3 && !terms.some(t => t.q.toLowerCase() === q.toLowerCase())) terms.push(strict ? { q, w, strict } : { q, w });
  };
  for (const x of inside) if (!ANNOTATION.test(x)) add(x, 0.95);
  if (written !== bare) add(written, 1);
  add(bare.split(/\s*(?::|\s-|\.\.\.|,)\s*/)[0], 0.85);
  if (bare.includes(',')) add(bare.split(',').pop(), 0.85);
  const words = bare.split(' ');
  // Only for searching (w 0): AniList finds nothing when one word is spelt another way ("Rokujyoma"), so
  // some are left out. And "angel of death" is "Angels of Death" there, which only the plural finds.
  // The `strict` ones are the loosest: what only they find has to fit the whole title to be trusted.
  if (words.length >= 3) add(words.slice(0, -1).join(' '), 0, words.length === 3);
  if (words.length >= 5) add(words.slice(0, 3).join(' '), 0);
  if (words.length >= 3) add(words.slice(1).join(' '), 0, true);
  if (words.length >= 2) add([words[0].endsWith('s') ? words[0].slice(0, -1) : words[0] + 's', ...words.slice(1)].join(' '), 0, true);
  return terms;
}

function bigrams(s) {
  const out = new Map();
  const t = s.replace(/ /g, '');
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return out;
}

// Titles are compared again and again while typing, so each is prepared once.
const prepared = new Map();
function prepare(title) {
  let p = prepared.get(title);
  if (!p) {
    const x = normalize(title), pairs = bigrams(x);
    let total = 0;
    for (const v of pairs.values()) total += v;
    if (prepared.size > 8000) prepared.clear();
    prepared.set(title, p = { x, tight: x.replace(/ /g, ''), pairs, total });
  }
  return p;
}

/** 0..1 similarity of two titles. */
export function similarity(a, b) {
  const p = prepare(a), q = prepare(b), x = p.x, y = q.x;
  if (!x || !y) return 0;
  if (x === y || p.tight === q.tight) return 1;
  let common = 0;
  for (const [g, v] of p.pairs) common += Math.min(v, q.pairs.get(g) || 0);
  let score = p.total + q.total ? (2 * common) / (p.total + q.total) : 0;
  // A shorter title that the longer one starts with is very likely the same series.
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  if (s.length >= 5 && l.startsWith(s + ' ')) score = Math.max(score, 0.7);
  return Math.min(score, 0.99);
}

const tidy = n => n.replace(/\s*\((TV|OVA|ONA|\d{4})\)\s*$/i, '');
export function namesOf(media) {
  return [media.title?.english, media.title?.romaji, media.title?.native, ...(media.synonyms || [])].filter(Boolean).map(tidy);
}

const numbers = s => (s.match(/\d+|\b(?:ii|iii|iv)\b/g) || []).join();
/** `saved` is `name` cut short or spelt a little differently: "the wrong way to use healing" for "…Healing Magic". */
export function nearly(saved, name) {
  const short = normalize(saved), full = normalize(name), words = short.split(' ').length;
  if (numbers(short) !== numbers(full)) return false; // a later season is something else
  return similarity(saved, name) >= 0.9 || (words >= 3 && full.startsWith(short + ' ') && full.split(' ').length - words <= 2);
}
export const writtenAs = (media, title) => namesOf(media).some(name => nearly(title, name));

const SMALL = new Set('a an the of on in to my is and or for with it'.split(' '));
/** One of its names has every word of the title that says something ("bunny girl senpai"). */
export function covers(media, title) {
  const words = normalize(title).split(' ').filter(w => w.length > 1 && !SMALL.has(w));
  return words.length > 0 && namesOf(media).some(name => {
    const have = normalize(name).split(' ');
    return words.every(w => have.some(x => x.startsWith(w) || w === x + 's'));
  });
}

/** The short form people say: "Demon Slayer: Kimetsu no Yaiba" is "Demon Slayer". */
export const shortName = title => String(title).split(/:\s+|\s+-\s*(?=\p{Lu})/u)[0];

/** An anime's names with how much each one says: its titles, their short forms, then nicknames. */
function weighted(media) {
  const titles = [media.title?.english, media.title?.romaji, media.title?.native].filter(Boolean).map(tidy);
  return [
    ...titles.map(name => ({ name, w: 1 })),
    ...titles.filter(t => shortName(t) !== t).map(t => ({ name: shortName(t), w: 0.97, short: true })),
    ...(media.synonyms || []).map(s => ({ name: tidy(s), w: 0.93 })),
  ];
}

const OTHER_SCRIPT = /(?!\p{Script=Latin})\p{L}/u;

/** Picks the most likely candidate. Returns {media, sim, sure} or null. */
export function pickMatch(title, candidates) {
  const wanted = [{ q: title, w: 1 }, ...searchTerms(title).filter(t => t.w > 0)];
  let best = null;
  candidates.forEach((media, i) => {
    let sim = 0;
    for (const { name, w: nw, short } of weighted(media)) {
      // A shortened wording is not compared with a shortened title: too little would be left to tell them apart.
      // A Japanese name is only for comparing with Japanese: "乙姫CONNECTION" is not "Sky of Connection".
      for (const { q, w } of wanted) if ((!short || w >= 0.95) && (!OTHER_SCRIPT.test(name) || OTHER_SCRIPT.test(q))) sim = Math.max(sim, w * nw * similarity(q, name));
    }
    // Near ties go to the series most people mean (usually the first season), then to the search's order.
    const pop = media.popularity || 0;
    const rank = sim + (0.08 * pop) / (pop + 200000) - i * 0.008 + (media.format === 'TV' ? 0.02 : 0);
    if (!best || rank > best.rank) best = { media, sim, rank };
  });
  if (!best || best.sim < 0.42) return null;
  return { media: best.media, sim: best.sim, sure: best.sim >= 0.72 };
}

/** The part of an AniList entry the app keeps. */
export function slim(media) {
  return {
    id: media.id,
    en: media.title?.english || '',
    ro: media.title?.romaji || '',
    cover: media.coverImage?.medium || '',
    big: media.coverImage?.large || media.coverImage?.medium || '',
    color: media.coverImage?.color || '',
    year: media.seasonYear || media.startDate?.year || null,
    format: media.format || '',
    episodes: media.episodes || null,
    minutes: media.duration || null,
    genres: (media.genres || []).slice(0, 6),
  };
}
