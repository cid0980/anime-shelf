import test from 'node:test';
import assert from 'node:assert/strict';
import { sorted, sectionOf, findOnShelf, duplicateGroups, watchedAll, newSeasons, needsCheck } from '../lib/shelf.js';
import { planImport, buildImport, textFromFile } from '../lib/import.js';
import { totals } from '../lib/stats.js';

let added = 0;
const entry = (title, extra = {}) => ({ id: 'id' + ++added, title, n: null, status: 'watched', score: null, match: null, added, ...extra });
const match = (id, en, extra = {}) => ({ id, en, ro: en, sure: true, minutes: 24, episodes: 12, genres: ['Action'], year: 2020, ...extra });

test('orders by number and groups in hundreds', () => {
  const list = [entry('b', { n: 2 }), entry('a', { n: 640 }), entry('c')];
  assert.deepEqual(sorted(list, 'new').map(e => e.title), ['c', 'a', 'b']);
  assert.deepEqual(sorted(list, 'old').map(e => e.title), ['b', 'a', 'c']);
  assert.equal(sectionOf(list[1], 'new'), '601 – 700');
  assert.equal(sectionOf(list[2], 'new'), 'Not numbered yet');
  assert.equal(sectionOf(entry('Éclair'), 'az'), 'E');
  assert.equal(sectionOf(entry('3-gatsu'), 'az'), '#');
});

test('answers "have I watched it?" by word, number, other name or near spelling', () => {
  const list = [entry('Frieren', { n: 5, match: match(1, 'Frieren: Beyond Journey’s End', { ro: 'Sousou no Frieren' }) }), entry('Mushishi', { n: 3 })];
  assert.equal(findOnShelf('journeys', list).hits[0].title, 'Frieren');
  assert.equal(findOnShelf('sousou', list).hits[0].title, 'Frieren');
  assert.equal(findOnShelf('#3', list).hits[0].title, 'Mushishi');
  const near = findOnShelf('mushisi', list);
  assert.ok(near.close);
  assert.equal(near.hits[0].title, 'Mushishi');
  assert.deepEqual(findOnShelf('kuroko', list).hits, []);
  const later = entry('Frieren Season 2', { status: 'planned' });
  assert.deepEqual(findOnShelf('frieren', [later, ...list]).hits.map(e => e.title), ['Frieren', 'Frieren Season 2']);
});

test('finds entries written twice, by name or by the same anime', () => {
  const list = [entry('Monster', { n: 4 }), entry('Monster (dub)', { n: 8 }), entry('AoT', { n: 1, match: match(9, 'Attack on Titan') }),
    entry('Shingeki no Kyojin', { n: 2, match: match(9, 'Attack on Titan') }), entry('Pluto', { n: 3 })];
  const groups = duplicateGroups(list).map(g => g.map(e => e.title).join('+')).sort();
  assert.deepEqual(groups, ['AoT+Shingeki no Kyojin', 'Monster+Monster (dub)']);
});

test('knows a poster still needs a look', () => {
  assert.ok(needsCheck(entry('x', { tried: true })));
  assert.ok(needsCheck(entry('x', { match: match(1, 'x', { sure: false }) })));
  assert.ok(!needsCheck(entry('x', { tried: true, noPoster: true })));
  assert.ok(!needsCheck(entry('x', { tried: false })));
});

const media = (id, title, extra = {}) => ({ id, type: 'ANIME', format: 'TV', status: 'FINISHED', duration: 24, title: { english: title, romaji: title }, startDate: { year: 2022 }, ...extra });

test('offers only sequels that are new to the shelf', () => {
  const list = [
    entry('Frieren', { n: 1, match: match(1, 'Frieren') }),
    entry('Haikyu (all seasons)', { n: 2, match: match(2, 'Haikyu') }),
    entry('Monster', { n: 3, status: 'planned', match: match(3, 'Monster') }),
    entry('Dr. Stone', { n: 4, match: match(4, 'Dr. Stone') }),
    entry('Dr. Stone Season 2', { n: 5, match: match(40, 'Dr. Stone: Stone Wars') }),
  ];
  const relations = {
    1: [{ type: 'SEQUEL', media: media(10, 'Frieren Season 2', { status: 'RELEASING' }) }, { type: 'SEQUEL', media: media(11, 'Frieren Mini', { format: 'ONA', duration: 2 }) },
      { type: 'PREQUEL', media: media(12, 'Frieren Zero') }, { type: 'SEQUEL', media: media(13, 'Frieren Special', { format: 'SPECIAL' }) }],
    2: [{ type: 'SEQUEL', media: media(20, 'Haikyu 2nd Season') }],
    3: [{ type: 'SEQUEL', media: media(30, 'Monster 2') }],
    4: [{ type: 'SEQUEL', media: media(40, 'Dr. Stone: Stone Wars') }],
    40: [{ type: 'SEQUEL', media: media(41, 'Dr. Stone: New World', { status: 'NOT_YET_RELEASED' }) }],
  };
  assert.ok(watchedAll(list[1]));
  assert.deepEqual(newSeasons(list, relations).map(x => x.media.id), [10, 41]);
  assert.deepEqual(newSeasons(list, relations, new Set([10])).map(x => x.media.id), [41]);
});

test('keeps your numbers on import and carries on from the last one', () => {
  const have = [entry('Monster', { n: 700 })];
  const plan = planImport('1) Mushishi\nPluto\n2) monster\n3) Mushishi', have);
  assert.equal(plan.already, 1);
  assert.equal(plan.fresh.length, 3);
  assert.equal(plan.repeated.length, 1);
  const made = buildImport(plan.fresh, 'watched', have, t => t + Math.random(), x => x);
  assert.deepEqual(made.map(e => e.n), [1, 701, 3]);
  assert.equal(buildImport(plan.fresh, 'planned', have, t => t, x => x)[1].n, null);
});

test('reads a Keep export and an app backup', () => {
  assert.equal(textFromFile('{"textContent":"1) A\\n2) B"}').text, '1) A\n2) B');
  assert.ok(textFromFile('{"app":"anime-shelf","entries":[]}').backup);
  assert.equal(textFromFile('1) A').text, '1) A');
});

test('totals', () => {
  const t = totals([entry('a', { score: 8, match: match(1, 'a') }), entry('b', { score: 6 }), entry('c', { status: 'planned', match: match(2, 'c') })]);
  assert.equal(t.watched, 2);
  assert.equal(t.episodes, 12);
  assert.equal(t.average, 7);
  assert.deepEqual(t.genres, [['Action', 1]]);
});
