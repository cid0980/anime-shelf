// One anime is the whole story: its seasons, movies and extras. A sequel that goes by another
// name (Boruto) and spin-offs stay separate anime. No screen code and no network here.
import { normalize } from './parse.js';

const KIN = new Set(['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'SUMMARY', 'COMPILATION', 'CONTAINS', 'ALTERNATIVE']);
export const SERIES = new Set(['TV', 'TV_SHORT', 'ONA']);

const MARKER = / (?:(?:season|part|cour) \d+|\d+(?:st|nd|rd|th) season|(?:first|second|third|fourth|fifth|final) season|the final|the movie|movie|ii|iii|iv)\b.*$/;

/** The name a story goes by: "Naruto: Shippuden" and "Mob Psycho 100 II" lose their endings. */
export function seriesName(title) {
  const head = String(title || '').split(/:\s+|\s+-\s*(?=\p{Lu})/u)[0];
  return normalize(head.replace(/\s*[([][^()[\]]*[)\]]/g, '') || head)
    .replace(MARKER, '')
    .replace(/(\p{L}{3})\d$/u, '$1') // "Rotten2"
    .replace(/ [2-9]$/, '');
}

const titlesOf = m => [m.title?.english, m.title?.romaji].filter(Boolean);
export const seriesNames = m => [...new Set(titlesOf(m).map(seriesName).filter(n => n.length > 1))];
const kinOf = edges => edges.filter(x => KIN.has(x.type) && x.media.type === 'ANIME' && !x.media.isAdult && x.media.format !== 'MUSIC');

/** Whether media goes by one of these names. `series` holds the names of every series met so far. */
export function fits(names, media, series = new Set()) {
  const own = seriesNames(media);
  if (own.some(n => names.includes(n))) return true;
  const titles = titlesOf(media).map(normalize);
  if (titles.some(t => names.some(n => t.startsWith(n + ' ') || (t.startsWith(n) && /^\d/.test(t.slice(n.length)))))) return true;
  // "Road to Ninja: Naruto the Movie" is Naruto's. "Boruto: Naruto the Movie" is Boruto's, a series of its own.
  return !own.some(n => series.has(n)) && titles.some(t => names.some(n => `${t} `.includes(` ${n} the movie `)));
}

/** What the app keeps about one part of a story. */
export const part = m => ({
  id: m.id, t: m.title?.english || m.title?.romaji || '', r: m.title?.romaji || '',
  f: m.format || '', y: m.seasonYear || m.startDate?.year || null, s: m.status || '',
  e: m.episodes || null, d: m.duration || null, c: m.coverImage?.medium || '',
  // Still going, with no length announced: how many have aired so far.
  ...(!m.episodes && m.status === 'RELEASING' ? { a: m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : 0 } : {}),
});

// A web series with full-length episodes is a season like a TV one (many are streamed only).
export const full = p => p.f === 'TV' || (p.f === 'ONA' && (p.e == null || p.e >= 6) && (p.d == null || p.d >= 15));
const rank = p => (p.s === 'NOT_YET_RELEASED' ? 10 : 0) + (full(p) ? 0 : SERIES.has(p.f) ? 1 : p.f === 'MOVIE' ? 2 : 3);
const asPart = m => ({ f: m?.format, e: m?.episodes, d: m?.minutes });
/** The part that gives the story its name and cover: the first season that is out. */
export const mainOf = parts => [...parts].sort((a, b) => rank(a) - rank(b) || (a.y || 9999) - (b.y || 9999) || a.id - b.id)[0];
export const mainMedia = members => members.find(m => m.id === mainOf(members.map(part)).id);

/**
 * The whole story around each seed. lookup(ids) gives {id: [{type, media}]}, up to 50 ids a call.
 * Returns Map(seed id -> media of every part, the seed included).
 */
export async function families(seeds, lookup, { depth = 12 } = {}) {
  const relations = new Map(), series = new Set();
  const note = m => { if (SERIES.has(m.format)) for (const n of seriesNames(m)) series.add(n); };
  async function load(ids) {
    const need = [...new Set(ids)].filter(id => !relations.has(id));
    for (let i = 0; i < need.length; i += 50) {
      const batch = need.slice(i, i + 50);
      const found = await lookup(batch);
      for (const id of batch) {
        relations.set(id, kinOf(found[id] || []));
        relations.get(id).forEach(x => note(x.media));
      }
    }
  }
  await load(seeds.map(s => s.id));
  const stories = seeds.map(seed => {
    const names = seriesNames(seed);
    // A film may be titled after its own story: take the series it hangs from, if its title names it.
    if (!SERIES.has(seed.format)) {
      const whole = titlesOf(seed).map(t => ` ${normalize(t)} `);
      for (const { type, media } of relations.get(seed.id)) {
        if (type === 'PARENT' || type === 'PREQUEL') names.push(...seriesNames(media).filter(n => whole.some(t => t.includes(` ${n} `))));
      }
    }
    return { seed, names, members: new Map([[seed.id, seed]]), edge: [seed.id] };
  });
  for (let level = 0; level < depth && stories.some(s => s.edge.length); level++) {
    await load(stories.flatMap(s => s.edge));
    for (const s of stories) {
      const next = [];
      for (const id of s.edge) {
        for (const { type, media } of relations.get(id)) {
          if (s.members.has(media.id)) {
            if (media.id === s.seed.id) s.members.set(media.id, media); // AniList's own details of it are fuller
            continue;
          }
          if (!fits(s.names, media, series)) {
            // Upwards a name may only get shorter: "Dragon Ball Z" comes from "Dragon Ball".
            const shorter = type === 'PREQUEL' || type === 'PARENT' ? seriesNames(media).filter(n => n.length > 3 && s.names.some(x => x.startsWith(n + ' '))) : [];
            if (!shorter.length) continue;
            s.names.push(...shorter);
          }
          s.members.set(media.id, media);
          next.push(media.id);
        }
      }
      s.edge = next;
    }
  }
  return new Map(stories.map(s => [s.seed.id, [...s.members.values()]]));
}

/** Search results, one item per story. Each result carries AniList's relations.edges. */
export function group(results) {
  const near = m => kinOf((m.relations?.edges || []).map(e => ({ type: e.relationType, media: e.node }))).map(x => x.media);
  const series = new Set();
  for (const m of [...results, ...results.flatMap(near)]) if (SERIES.has(m.format)) for (const n of seriesNames(m)) series.add(n);
  const stories = [];
  for (const media of results) {
    const names = seriesNames(media);
    const kin = near(media).filter(n => fits(names, n, series) || fits(seriesNames(n), media, series));
    const ids = [media.id, ...kin.map(n => n.id)];
    const found = stories.filter(s => ids.some(id => s.members.has(id)) && (fits(s.names, media, series) || fits(names, s.first, series)));
    const story = found[0] || { first: media, names: [], members: new Map(), listed: new Set() };
    if (!found.length) stories.push(story);
    for (const other of found.slice(1)) { // two groups turn out to be one story
      other.members.forEach((m, id) => story.members.has(id) || story.members.set(id, m));
      other.listed.forEach(id => story.listed.add(id));
      story.names.push(...other.names);
      stories.splice(stories.indexOf(other), 1);
    }
    story.names = [...new Set([...story.names, ...names])];
    story.members.set(media.id, media); // the result itself has the fullest details
    story.listed.add(media.id);
    for (const n of kin) if (!story.members.has(n.id)) story.members.set(n.id, n);
  }
  return stories.map(s => {
    const members = [...s.members.values()];
    return { main: mainMedia(members), members, first: s.first };
  });
}

// ---- entries on the shelf

const ORDER = { watched: 0, watching: 1, dropped: 2, planned: 3 };
export const idsOf = e => new Set([e.match?.id, ...(e.also || []), ...(e.parts || []).map(p => p.id)].filter(Boolean));
const marked = (e, id) => e.match?.id === id || !!e.also?.includes(id);

/** The entry a part belongs to, if any. */
export function ownerOf(id, list) {
  const order = e => (marked(e, id) ? 0 : 10) + ORDER[e.status];
  return list.filter(e => idsOf(e).has(id)).sort((a, b) => order(a) - order(b))[0] || null;
}

/** "(all seasons, movie)" means the sequels are already watched too. */
export const watchedAll = e => /[([][^)\]]*\b(all|complete|completed)\b[^)\]]*[)\]]/i.test(e.title);

/** Marked, or finished before this year: those count as watched along with the story. */
export const isSeen = (e, p, year = new Date().getFullYear()) => marked(e, p.id) || (p.s === 'FINISHED' && ((!!p.y && p.y < year) || watchedAll(e)));

/** Entries that are parts of one story, saved separately. */
export function joinGroups(list) {
  const parent = new Map(list.map(e => [e.id, e.id]));
  const root = id => { while (parent.get(id) !== id) id = parent.get(id); return id; };
  const first = new Map();
  for (const e of list) {
    if (e.match && !e.match.sure) continue; // a poster nobody has confirmed says nothing
    for (const id of idsOf(e)) {
      if (first.has(id)) parent.set(root(e.id), root(first.get(id)));
      else first.set(id, e.id);
    }
  }
  const groups = new Map();
  for (const e of list) groups.set(root(e.id), [...(groups.get(root(e.id)) || []), e]);
  // Only different parts: the same anime written twice is listed with the duplicates instead.
  return [...groups.values()].filter(g => new Set(g.map(e => e.match?.id)).size > 1).map(g => g.sort((a, b) => (a.n ?? 1e9) - (b.n ?? 1e9) || a.added - b.added));
}

/** Makes one entry of a group: {keep, gone}. It takes the lowest number and the furthest status. */
export function join(group) {
  const parts = [...new Map(group.flatMap(e => e.parts || []).map(p => [p.id, p])).values()];
  const main = parts.length ? mainOf(parts).id : null;
  // Without the first series on the list, another series stands for the story before any film does.
  const base = group.find(e => e.match?.id === main)
    || [...group].sort((a, b) => rank(asPart(a.match)) - rank(asPart(b.match)) || (a.match?.year || 9999) - (b.match?.year || 9999))[0];
  const numbers = group.map(e => e.n).filter(Boolean);
  const also = [...new Set(group.filter(e => e.status !== 'planned').flatMap(e => [e.match?.id, ...(e.also || [])]))].filter(id => id && id !== base.match?.id);
  const keep = {
    ...base,
    title: base.title.replace(/\s*(?:[-:]\s*)?(?:season ?\d+|\d+(?:st|nd|rd|th) season|part ?\d+)$/i, '') || base.title,
    n: numbers.length ? Math.min(...numbers) : null,
    status: [...group].sort((a, b) => ORDER[a.status] - ORDER[b.status])[0].status,
    score: base.score ?? group.find(e => e.score)?.score ?? null,
    note: [...new Set(group.map(e => e.note).filter(Boolean))].join('\n'),
    added: Math.min(...group.map(e => e.added)),
    also,
    parts,
  };
  return { keep, gone: group.filter(e => e.id !== base.id) };
}
