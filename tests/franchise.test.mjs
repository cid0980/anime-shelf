import { test } from 'node:test';
import assert from 'node:assert/strict';
import { families, group, fits, seriesName, ownerOf, isSeen, joinGroups, join, mainOf, part } from '../lib/franchise.js';

// Shaped like AniList's answers, cut down to what matters.
const media = (id, english, format = 'TV', year = 2010, status = 'FINISHED') =>
  ({ id, type: 'ANIME', format, seasonYear: year, status, title: { english, romaji: english }, coverImage: { medium: '' } });
const anime = [
  media(1, 'Naruto', 'TV', 2002),
  media(2, 'Naruto: Shippuden', 'TV', 2007),
  media(3, 'Naruto the Movie: Legend of the Stone of Gelel', 'MOVIE', 2005),
  media(4, 'Road to Ninja: Naruto the Movie', 'MOVIE', 2012),
  media(5, 'Boruto: Naruto Next Generations', 'TV', 2017),
  media(6, 'Boruto: Naruto the Movie', 'MOVIE', 2015),
  media(7, 'NARUTO Spin-Off: Rock Lee & His Ninja Pals', 'TV', 2012),
  media(11, 'The Angel Next Door Spoils Me Rotten', 'TV', 2023),
  media(12, 'The Angel Next Door Spoils Me Rotten2', 'TV', 2026),
  media(21, 'Attack on Titan', 'TV', 2013),
  media(22, 'Attack on Titan Season 2', 'TV', 2017),
  media(23, 'Attack on Titan Season 3', 'TV', 2018),
  media(24, 'Attack on Titan: Junior High', 'TV', 2015),
  media(25, 'Attack on Titan Final Season', 'TV', 2020),
  media(31, 'Dragon Ball', 'TV', 1986),
  media(32, 'Dragon Ball Z', 'TV', 1989),
  media(33, 'Dragon Ball GT', 'TV', 1996),
];
const by = id => anime.find(m => m.id === id);
const links = [
  [1, 'SEQUEL', 2], [1, 'SIDE_STORY', 3], [2, 'SIDE_STORY', 4], [2, 'SEQUEL', 5], [2, 'SEQUEL', 6], [6, 'SEQUEL', 5], [2, 'OTHER', 7],
  [11, 'SEQUEL', 12], [31, 'SEQUEL', 32], [32, 'SEQUEL', 33], [21, 'SEQUEL', 22], [22, 'SEQUEL', 23], [23, 'SEQUEL', 25], [21, 'SPIN_OFF', 24],
];
const back = { SEQUEL: 'PREQUEL', SIDE_STORY: 'PARENT', SPIN_OFF: 'PARENT', OTHER: 'OTHER' };
const edges = id => links.flatMap(([a, type, b]) => (a === id ? [{ type, media: by(b) }] : b === id ? [{ type: back[type], media: by(a) }] : []));
let calls = 0;
const lookup = async ids => { calls++; return Object.fromEntries(ids.map(id => [id, edges(id)])); };
const familyOf = async id => [...(await families([by(id)], lookup)).get(id)].map(m => m.id).sort((a, b) => a - b);

test('the name a story goes by', () => {
  assert.equal(seriesName('Naruto: Shippuden'), 'naruto');
  assert.equal(seriesName('The Angel Next Door Spoils Me Rotten2'), 'the angel next door spoils me rotten');
  assert.equal(seriesName('Attack on Titan Season 3 Part 2'), 'attack on titan');
  assert.equal(seriesName('Mob Psycho 100 II'), 'mob psycho 100');
  assert.equal(seriesName('Demon Slayer -Kimetsu no Yaiba- The Movie: Mugen Train'), 'demon slayer');
  assert.equal(seriesName('Re:ZERO -Starting Life in Another World- Season 2'), 're zero');
});

test('Naruto, Shippuden and the movies are one anime; Boruto is another', async () => {
  assert.deepEqual(await familyOf(1), [1, 2, 3, 4]);
  assert.deepEqual(await familyOf(2), [1, 2, 3, 4]);
  assert.deepEqual(await familyOf(4), [1, 2, 3, 4]);
  assert.deepEqual(await familyOf(5), [5, 6]);
  assert.ok(!fits(['naruto'], by(6), new Set(['boruto'])));
});

test('seasons are one anime, spin-offs are not', async () => {
  assert.deepEqual(await familyOf(11), [11, 12]);
  assert.deepEqual(await familyOf(12), [11, 12]);
  assert.deepEqual(await familyOf(22), [21, 22, 23, 25]);
});

test('a later series with a longer name still leads back to the first', async () => {
  assert.deepEqual(await familyOf(32), [31, 32, 33]);
  assert.deepEqual(await familyOf(31), [31, 32, 33]);
});

test('many stories share their lookups', async () => {
  calls = 0;
  const all = await families([by(1), by(11), by(21)], lookup);
  assert.equal(all.get(21).length, 4);
  assert.ok(calls <= 4, `${calls} calls`);
});

test('the first TV series names the story', () => {
  assert.equal(mainOf([4, 3, 2, 1].map(id => part(by(id)))).id, 1);
});

test('search results become one row per story', () => {
  const result = id => ({ ...by(id), relations: { edges: edges(id).map(x => ({ relationType: x.type, node: x.media })) } });
  const rows = group([2, 1, 5, 3, 4, 6].map(result));
  assert.deepEqual(rows.map(r => [r.main.id, r.members.map(m => m.id).sort((a, b) => a - b)]), [
    [1, [1, 2, 3, 4]],
    [5, [5, 6]],
  ]);
  // only a later season found: the row is still named after the first one
  assert.deepEqual(group([result(12)]).map(r => r.main.id), [11]);
});

let added = 0;
const entry = (title, matchId, extra = {}) => ({
  id: 't:' + title, title, n: ++added, status: 'watched', score: null, note: '', added,
  match: matchId ? { id: matchId, year: by(matchId).seasonYear, sure: true } : null, ...extra,
});
const story = ids => ids.map(id => part(by(id)));

test('a part belongs to its entry, and old finished parts count as watched', () => {
  const list = [entry('Naruto', 1, { parts: story([1, 2, 3, 4]) })];
  assert.equal(ownerOf(2, list)?.title, 'Naruto');
  assert.equal(ownerOf(5, list), null);
  assert.ok(isSeen(list[0], part(by(2)), 2026));
  assert.ok(!isSeen(entry('Mahiru', 11), part(by(12)), 2026));
  assert.ok(isSeen(entry('Mahiru', 11, { also: [12] }), part(by(12)), 2026));
});

test('parts saved separately are joined under the first number', () => {
  const list = [
    entry('The Angel Next Door Spoils Me Rotten Season 2', 12, { parts: story([11, 12]), note: 'again!' }),
    entry('Monster', null),
    entry('The Angel Next Door Spoils Me Rotten', 11, { parts: story([11, 12]), score: 9, status: 'watching' }),
  ];
  const groups = joinGroups(list);
  assert.equal(groups.length, 1);
  const { keep, gone } = join(groups[0]);
  assert.equal(keep.title, 'The Angel Next Door Spoils Me Rotten');
  assert.equal(keep.match.id, 11);
  assert.equal(keep.n, list[0].n);
  assert.equal(keep.status, 'watched');
  assert.equal(keep.score, 9);
  assert.deepEqual(keep.also, [12]);
  assert.deepEqual(gone.map(e => e.match.id), [12]);
});

test('without the first season on the list, the series names the entry, not a film', () => {
  const saved = (title, id) => entry(title, id, { parts: story([1, 2, 3]), match: { id, year: by(id).seasonYear, format: by(id).format, sure: true } });
  const list = [saved('Naruto the Movie: Legend of the Stone of Gelel', 3), saved('Naruto: Shippuden', 2)];
  const { keep, gone } = join(list);
  assert.equal(keep.title, 'Naruto: Shippuden');
  assert.equal(keep.match.id, 2);
  assert.deepEqual(keep.also, [3]);
  assert.deepEqual(gone.map(e => e.match.id), [3]);
});

test('a season that is out names the anime, not an announced one; a full web series counts as a season', () => {
  const season1 = { id: 1, f: 'ONA', s: 'FINISHED', y: 2026, e: 12, d: 24 };
  const part2 = { id: 2, f: 'TV', s: 'NOT_YET_RELEASED', y: 2027, e: 12, d: 24 };
  assert.equal(mainOf([part2, season1]).id, 1);
  assert.equal(mainOf([{ ...part2, s: 'FINISHED' }, season1]).id, 1);
  const promo = { id: 3, f: 'ONA', s: 'FINISHED', y: 2019, e: 3, d: 2 };
  assert.equal(mainOf([promo, { id: 4, f: 'TV', s: 'FINISHED', y: 2020, e: 12, d: 24 }]).id, 4);
});
