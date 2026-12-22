import test from 'node:test';
import assert from 'node:assert/strict';
import { sorted, sectionOf, findOnShelf, duplicateGroups, watchedAll, newSeasons, needsCheck, spelledOut } from '../lib/shelf.js';
import { planImport, buildImport, markParts, textFromFile } from '../lib/import.js';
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
  const whole = entry('Naruto', { parts: [{ id: 2, t: 'Naruto: Shippuden', r: 'NARUTO: Shippuuden' }] });
  assert.equal(findOnShelf('shippuden', [whole]).hits[0].title, 'Naruto');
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

const part = (id, t, extra = {}) => ({ id, t, r: t, f: 'TV', y: 2026, s: 'FINISHED', d: 24, c: '', ...extra });

test('offers only seasons that are new to the shelf', () => {
  const list = [
    entry('Frieren', { n: 1, match: match(1, 'Frieren'), parts: [
      part(1, 'Frieren', { y: 2023 }), part(10, 'Frieren Season 2', { s: 'RELEASING' }), part(11, 'Frieren Mini', { f: 'ONA', d: 2 }),
      part(12, 'Frieren Recap', { y: 2024 }), part(13, 'Frieren Special', { f: 'SPECIAL' })] }),
    entry('Haikyu (all seasons)', { n: 2, match: match(2, 'Haikyu'), parts: [part(2, 'Haikyu', { y: 2014 }), part(20, 'Haikyu 2nd Season'), part(21, 'Haikyu Next', { s: 'NOT_YET_RELEASED' })] }),
    entry('Monster', { n: 3, status: 'planned', match: match(3, 'Monster'), parts: [part(3, 'Monster'), part(30, 'Monster 2')] }),
    entry('Dr. Stone', { n: 4, match: match(4, 'Dr. Stone'), also: [40], parts: [part(4, 'Dr. Stone'), part(40, 'Dr. Stone: Stone Wars'), part(41, 'Dr. Stone: New World', { s: 'NOT_YET_RELEASED', y: 2027 })] }),
  ];
  assert.ok(watchedAll(list[1]));
  const ids = hidden => newSeasons(list, hidden, 2026).map(x => x.part.id);
  assert.deepEqual(ids(), [10, 21, 41]); // airing first, then what is coming, soonest first; old, mini, special, marked and planned ones are left out
  assert.deepEqual(ids(new Set([10])), [21, 41]);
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

test('a season or film of something watched is not a new anime when a list is imported', () => {
  const naruto = { id: 't:naruto', title: 'Naruto', status: 'watched', match: { id: 20 }, parts: [
    { id: 20, t: 'Naruto', y: 2002, s: 'FINISHED' },
    { id: 1735, t: 'Naruto: Shippuden', r: 'Naruto: Shippuuden', y: 2007, s: 'FINISHED' },
    { id: 9, t: 'Naruto Next', s: 'NOT_YET_RELEASED' },
  ] };
  const plan = planImport('1) Naruto Shippuden\n2) Naruto Next', [naruto]);
  // A film joined into its series is still there under the name it was written with.
  const gone = [{ title: 'Road to Ninja (2012)', deleted: true, match: { id: naruto.match.id } }, { title: 'Removed one', deleted: true, match: { id: -1 } }];
  const again = planImport('Road to Ninja (2012)\nRemoved one', [naruto], gone);
  assert.deepEqual([again.already, again.fresh.map(x => x.title)], [1, ['Removed one']]);
  assert.equal(plan.already, 1);
  assert.deepEqual(plan.fresh.map(x => x.title), ['Naruto Next']);
  // Only planned to watch, so none of it is there yet.
  assert.equal(planImport('Naruto Shippuden', [{ ...naruto, status: 'planned' }]).already, 0);
});

test('the anime itself comes first, words are not gathered from different films, and nicknames work', () => {
  const boruto = entry('boruto', { n: 4, match: match(1, 'Boruto: Naruto Next Generations') });
  const naruto = entry('Naruto shippuden', { n: 2, match: match(2, 'Naruto: Shippuden'), parts: [{ id: 3, t: 'Naruto' }] });
  assert.equal(findOnShelf('naruto', [boruto, naruto]).hits[0].title, 'Naruto shippuden');
  const piece = entry('One piece', { n: 1, parts: [{ id: 5, t: 'One Piece: Blue Sea' }, { id: 6, t: 'One Piece: Locked Room' }] });
  const lock = entry('Blue Lock', { n: 23 });
  assert.deepEqual(findOnShelf('blue lock', [piece, lock]).hits.map(e => e.title), ['Blue Lock']);
  const jjk = entry('Jujutsu Kaisen', { n: 10 });
  assert.equal(findOnShelf('jjk', [piece, jjk]).hits[0].title, 'Jujutsu Kaisen');
});

test('a match inside a word is only a maybe, and nicknames keep what follows them', () => {
  const roll = entry('roll over and die', { n: 747, match: match(1, 'Roll Over and Die: My Cursed Sword!', { ro: 'Yuusha Party wo Tsuihou' }) });
  assert.deepEqual(findOnShelf('sword art', [roll]).hits, []);
  assert.ok(findOnShelf('arty', [roll]).close || !findOnShelf('arty', [roll]).hits.length);
  assert.equal(spelledOut('mha season 3'), 'my hero academia season 3');
  assert.equal(spelledOut('jjk'), 'jujutsu kaisen');
  assert.equal(spelledOut('jjk fans'), null);
});

test('a pasted season of something watched is marked under it, however it is spaced or cut', () => {
  const dan = { id: 't:dandadan', title: 'Dandadan', status: 'watched', match: { id: 1 }, parts: [{ id: 2, t: 'DAN DA DAN Season 2', y: 2999, s: 'FINISHED' }] };
  const jjk = { id: 't:jjk', title: 'Jujutsu Kaisen', status: 'watched', match: { id: 3 }, also: [4], parts: [{ id: 4, t: 'JUJUTSU KAISEN Season 3: The Culling Game', y: 2999, s: 'FINISHED' }] };
  const plan = planImport('1) Dandadan Season 2\n2) Jujutsu Kaisen Season 3\n3) Pluto', [dan, jjk]);
  assert.deepEqual(plan.fresh.map(x => x.title), ['Pluto']);
  assert.equal(plan.already, 1);
  assert.deepEqual(plan.marks.map(m => m.part.id), [2]);
  assert.deepEqual(markParts(plan.marks).after[0].also, [2]);
});

test('only the closest matches can answer yes', () => {
  const list = [entry('Mononoke', { n: null, status: 'planned' }), entry('The Morose Mononokean', { n: 451 })];
  const found = findOnShelf('mononoke', list);
  assert.equal(found.hits.length, 2);
  assert.deepEqual(found.best.map(e => e.title), ['Mononoke']);
});
