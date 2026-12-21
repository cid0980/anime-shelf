// Finds posters for many titles at once: every title gets its best search first,
// and only the ones still unsure are searched again with other wordings.
import { searchTerms, pickMatch } from './parse.js';

export async function findMatches(items, { search, onResult, signal, batch = 8 }) {
  const queue = items.map(item => ({ item, terms: searchTerms(item.title), next: 0, best: null }));
  while (queue.length) {
    if (signal?.aborted) return;
    const group = queue.splice(0, batch);
    const lists = await search(group.map(x => x.terms[x.next].q), { signal });
    group.forEach((x, i) => {
      const found = pickMatch(x.item.title, lists[i] || []);
      if (found && (!x.best || found.sim > x.best.sim)) x.best = found;
      x.next++;
      if (!x.best?.sure && x.next < x.terms.length) queue.push(x);
      else onResult(x.item, x.best);
    });
  }
}
