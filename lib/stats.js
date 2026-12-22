import { SERIES, isSeen } from './franchise.js';

/** What counts as watched of one entry: the anime itself, plus its other seasons. [episodes, minutes each] */
function watchedOf(e) {
  const own = [[e.match?.episodes || 0, e.match?.minutes || 24]];
  const others = (e.parts || []).filter(p => p.id !== e.match?.id && (e.also?.includes(p.id) || (SERIES.has(p.f) && isSeen(e, p))));
  return own.concat(others.map(p => [p.e || (p.f === 'MOVIE' ? 1 : 0), p.d || 24]));
}

export function totals(list) {
  const watched = list.filter(e => e.status === 'watched');
  const seen = watched.flatMap(watchedOf);
  const episodes = seen.reduce((a, [n]) => a + n, 0);
  const hours = seen.reduce((a, [n, minutes]) => a + n * minutes, 0) / 60;
  const scored = watched.filter(e => e.score);
  const average = scored.length ? scored.reduce((a, e) => a + e.score, 0) / scored.length : 0;
  const count = new Map();
  for (const e of watched) for (const g of e.match?.genres || []) count.set(g, (count.get(g) || 0) + 1);
  const genres = [...count].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { watched: watched.length, episodes, hours, average, genres };
}
