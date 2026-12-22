// Finds posters for many titles at once. A long list (a fresh import) is first compared with the most watched anime,
// fetched fifty at a time. What is left is searched title by title: its best search first, and only the
// ones still unsure again with other wordings.
import { searchTerms, pickMatch, namesOf, normalize, covers } from './parse.js';

const bare = name => normalize(name).replace(/ /g, '');

/** For one name somebody is waiting on: other wordings are tried until there is enough. The likeliest comes first. */
export async function searchLoosely(title, { search, enough = found => !!pickMatch(title, found)?.sure, tries = 4, ...options }) {
  const found = new Map();
  for (const { q } of searchTerms(title).slice(0, tries)) {
    for (const media of await search(q, options)) if (!found.has(media.id)) found.set(media.id, media);
    if (enough([...found.values()])) break;
  }
  const best = pickMatch(title, [...found.values()])?.media.id;
  return [...found.values()].sort((a, b) => (b.id === best) - (a.id === best));
}

/** Settles the titles that are exactly a name of a popular anime, and returns the others. */
async function fromPopular(items, { popular, onResult, signal, pages }) {
  let left = items.map(item => ({ item, names: searchTerms(item.title).filter(t => t.w >= 0.95).map(t => bare(t.q)).filter(Boolean) }));
  let dry = 0;
  for (let page = 1; page <= pages && left.length > 24 && (page <= 30 || dry < 8); page++) {
    let media;
    try { media = await popular(page, { signal }); } catch (err) { if (signal?.aborted) throw err; break; }
    if (signal?.aborted) return [];
    if (!media.length) break;
    // Its own titles count before other names, and a popular anime before a lesser one.
    const found = new Map();
    for (const m of media) for (const t of [m.title.english, m.title.romaji]) if (t && !found.has(bare(t))) found.set(bare(t), m);
    for (const m of media) for (const t of namesOf(m)) if (bare(t).length >= 4 && !found.has(bare(t))) found.set(bare(t), m);
    const before = left.length;
    left = left.filter(x => {
      const name = x.names.find(n => found.has(n));
      if (name) onResult(x.item, { media: found.get(name), sim: 1, sure: true });
      return !name;
    });
    dry = before === left.length ? dry + 1 : 0;
  }
  return left.map(x => x.item);
}

export async function findMatches(items, { search, popular, onResult, signal, batch = 8, pages = 90, long = 200 }) {
  // What is left after that is not among the popular ones: going through them again would find nothing and
  // hold up every title, each time the app is opened.
  if (popular && items.length > long) items = await fromPopular(items, { popular, onResult, signal, pages });
  const queue = items.map(item => ({ item, terms: searchTerms(item.title), next: 0, best: null }));
  while (queue.length) {
    if (signal?.aborted) return;
    const group = queue.splice(0, batch);
    const lists = await search(group.map(x => x.terms[x.next].q), { signal });
    group.forEach((x, i) => {
      const found = pickMatch(x.item.title, lists[i] || []);
      // What a very loose wording turned up has to be beyond doubt, or cover the whole title: better no
      // poster than another anime's.
      const trusted = found && (!x.terms[x.next].strict || found.sure || covers(found.media, x.item.title));
      if (trusted && (!x.best || found.sim > x.best.sim)) x.best = found;
      x.next++;
      if (!x.best?.sure && x.next < x.terms.length) queue.push(x);
      else onResult(x.item, x.best);
    });
  }
}
