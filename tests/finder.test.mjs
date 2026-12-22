import test from 'node:test';
import assert from 'node:assert/strict';
import { findMatches } from '../lib/finder.js';

const anime = (id, english, extra = {}) => ({ id, title: { english, romaji: english }, synonyms: [], format: 'TV', popularity: 1000 - id, ...extra });

test('a long list is settled from the popular anime first, and only the rest is searched', async () => {
  const titles = [...Array(90)].map((_, i) => `Story Number ${i + 1}`);
  const items = [...titles, 'snk', 'something nobody watches', 'Haikyu (all seasons)'].map(title => ({ title }));
  const pages = [titles.slice(0, 50).map((t, i) => anime(i + 1, t)),
    [...titles.slice(50).map((t, i) => anime(i + 51, t)), anime(90, 'Attack on Titan', { synonyms: ['SnK', 'AoT'] }), anime(91, 'Haikyu!!', { synonyms: ['Haikyu'] })], []];
  const found = new Map(), searched = [];
  await findMatches(items, {
    long: 40,
    popular: async page => pages[page - 1] || [],
    search: async terms => { searched.push(...terms); return terms.map(() => []); },
    onResult: (item, hit) => found.set(item.title, hit?.media.id ?? null),
  });
  assert.equal(found.size, items.length);
  assert.equal(found.get('Story Number 7'), 7);
  assert.equal(found.get('Story Number 55'), 55);
  assert.equal(found.get('snk'), null); // three letters are too few to trust another name
  assert.equal(found.get('Haikyu (all seasons)'), 91);
  assert.ok(searched.every(t => !/^story number/i.test(t)), 'what was found is not searched again');
  assert.equal(found.get('something nobody watches'), null);
});

test('a very loose wording is only trusted when what it finds fits the title', async () => {
  const found = new Map();
  const answers = {
    "world's end": [anime(1, 'Arata naru Sekai', { synonyms: ['World\u2019s End'] })],
    'bunny girl senpai': [anime(2, 'Rascal Does Not Dream of Bunny Girl Senpai')],
    'Angels of death': [], 'angels of death': [anime(3, 'Angels of Death')],
  };
  await findMatches(["world's end harem", 'my bunny girl senpai', 'angel of death'].map(title => ({ title })), {
    search: async terms => terms.map(t => answers[t] || []),
    onResult: (item, hit) => found.set(item.title, hit?.media.id ?? null),
  });
  assert.equal(found.get("world's end harem"), null);
  assert.equal(found.get('my bunny girl senpai'), 2);
  assert.equal(found.get('angel of death'), 3);
});

test('a Latin word inside a Japanese name is not the whole name', async () => {
  const found = new Map();
  const other = anime(1, 'Otohime CONNECTION', { title: { romaji: 'Otohime CONNECTION', native: '\u4e59\u59ebCONNECTION' } });
  await findMatches([{ title: 'Sky of Connection' }], {
    search: async terms => terms.map(t => (t === 'of Connection' ? [other] : [])),
    onResult: (item, hit) => found.set(item.title, hit?.media.id ?? null),
  });
  assert.equal(found.get('Sky of Connection'), null);
});

test('what is left after a first import is searched at once, without the popular pages', async () => {
  let pages = 0, searched = 0;
  const items = [...Array(105)].map((_, i) => ({ title: `Odd Title ${i}` }));
  await findMatches(items, { popular: async () => { pages++; return []; }, search: async terms => { searched += terms.length; return terms.map(() => []); }, onResult: () => {} });
  assert.equal(pages, 0);
  assert.ok(searched >= 105);
});
