// What to watch next: what people who liked your anime also liked, leaving out what you already have.
import { recommendationsFor } from './anilist.js';
import { lookUp } from './assistant.js';
import { ownerOf, SERIES } from './franchise.js';
import { namesOf, normalize, similarity } from './parse.js';

const SEEDS = 24;
const known = e => e.match?.sure && e.match.id && (e.status === 'watched' || e.status === 'watching');

/** The anime to ask about: the best scored first, then a fresh handful from the rest each time. */
export function seedsOf(entries, random = Math.random) {
  const list = entries.filter(known);
  const loved = list.filter(e => e.score >= 8).sort(() => random() - 0.5).slice(0, SEEDS / 2);
  const rest = list.filter(e => !loved.includes(e) && !(e.score && e.score <= 5)).sort(() => random() - 0.5);
  return [...loved, ...rest].slice(0, SEEDS);
}

/** Saved without a sure poster, perhaps with the name cut short or spelt another way. */
const written = (media, title) => namesOf(media).some(name =>
  similarity(name, title) >= 0.85 || (normalize(title).split(' ').length >= 3 && normalize(name).startsWith(normalize(title) + ' ')));

/** Orders the recommendations: named by many of your anime, high up in their lists, and liked by many people. */
export function rank(seeds, lists, entries) {
  const mine = new Set(entries.flatMap(e => [e.match?.id, ...(e.also || []), ...(e.parts || []).map(p => p.id)]));
  const found = new Map();
  for (const seed of seeds) {
    (lists[seed.match.id] || []).forEach(({ rating, media }, i) => {
      if (!media || media.isAdult || media.status === 'NOT_YET_RELEASED' || mine.has(media.id) || !SERIES.has(media.format) && media.format !== 'MOVIE') return;
      // A later season is no place to start, and nothing that belongs to a story already on the list.
      const related = media.relations?.edges || [];
      if (related.some(r => r.relationType === 'PREQUEL' || r.relationType === 'PARENT' || mine.has(r.node.id))) return;
      const weight = Math.log2(2 + Math.max(rating, 0)) / (1 + i * 0.3) * (seed.score ? seed.score / 7 : 1)
        * (media.genres?.includes('Ecchi') ? 0.6 : 1); // she would rather not lead with those
      const hit = found.get(media.id) || found.set(media.id, { media, score: 0, from: null, best: 0 }).get(media.id);
      hit.score += weight;
      if (weight > hit.best) Object.assign(hit, { best: weight, from: seed });
    });
  }
  const unsure = entries.filter(e => !e.match?.sure);
  return [...found.values()].sort((a, b) => b.score - a.score)
    // The list may hold it under another name, without a confirmed poster.
    .filter(({ media }) => !ownerOf(media.id, entries) && !unsure.some(e => written(media, e.title))
      && ![media.title.english, media.title.romaji].filter(Boolean).some(t => lookUp(t, entries).kind === 'exact'));
}

/** [{media, from}], best first. `seeds` for "something like this one". */
export async function suggest(entries, seeds = seedsOf(entries)) {
  if (!seeds.length) return [];
  const lists = await recommendationsFor(seeds.map(e => e.match.id));
  return rank(seeds, lists, entries);
}
