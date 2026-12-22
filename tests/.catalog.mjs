import { readFileSync } from 'node:fs';
import { popular, searchMany } from '../lib/anilist.js';
import { findMatches } from '../lib/finder.js';
const items = JSON.parse(readFileSync('/tmp/bb/titles.json'));
const t0 = Date.now();
let pages = 0, done = 0, agree = 0, differ = [], hit = 0;
const left = [];
await findMatches(items, {
  popular: async p => { pages = p; const m = await popular(p); if (p % 10 === 0) console.log('page', p, 'settled', hit, Math.round((Date.now() - t0) / 1000) + 's'); return m; },
  search: async terms => terms.map(() => null),
  onResult: (x, found) => {
    if (!found) return left.push(x.title);
    hit++;
    if (x.id) found.media.id === x.id ? agree++ : differ.push(`${x.title} -> ${found.media.title.romaji} (${found.media.id}) not ${x.id}`);
  },
});
console.log('settled by popular pages', hit, 'of', items.length, 'pages', pages, Math.round((Date.now() - t0) / 1000) + 's');
console.log('same as the search found', agree, 'different', differ.length);
console.log(differ.slice(0, 15).join('\n'));
console.log('left for search', left.length, left.slice(0, 20).join(' | '));
