export function totals(list) {
  const watched = list.filter(e => e.status === 'watched');
  const episodes = watched.reduce((a, e) => a + (e.match?.episodes || 0), 0);
  const hours = watched.reduce((a, e) => a + (e.match?.episodes || 0) * (e.match?.minutes || 24), 0) / 60;
  const scored = watched.filter(e => e.score);
  const average = scored.length ? scored.reduce((a, e) => a + e.score, 0) / scored.length : 0;
  const count = new Map();
  for (const e of watched) for (const g of e.match?.genres || []) count.set(g, (count.get(g) || 0) + 1);
  const genres = [...count].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { watched: watched.length, episodes, hours, average, genres };
}
