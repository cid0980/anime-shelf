import test from 'node:test';
import assert from 'node:assert/strict';
import { episodesOf, lengthOf, totals } from '../lib/stats.js';
import { part } from '../lib/franchise.js';
import { newSeasons } from '../lib/shelf.js';

const media = (id, extra) => ({ id, title: { romaji: 'x ' + id }, format: 'TV', seasonYear: 2000, status: 'FINISHED', duration: 24, ...extra });

test('a show still airing counts the episodes that are out', () => {
  const main = part(media(1, { episodes: null, status: 'RELEASING', nextAiringEpisode: { episode: 1181 } }));
  assert.equal(main.a, 1180);
  const e = { id: 'a', title: 'x', status: 'watched', match: { id: 1, format: 'TV', episodes: null, minutes: 24 }, parts: [main, part(media(2, { episodes: 21 }))] };
  assert.equal(episodesOf(e), 1201);
  assert.deepEqual(lengthOf(e), { episodes: 1201, seasons: 2, airing: true });
  assert.equal(totals([e]).episodes, 1201);
  // Not counted yet (saved before this was kept): better to give no number than a wrong one.
  assert.equal(lengthOf({ ...e, parts: [{ ...main, a: undefined }, e.parts[1]] }).episodes, 0);
  assert.equal(part(media(3, { episodes: 12, status: 'RELEASING' })).a, undefined);
});

test('what is coming is listed soonest first', () => {
  const coming = (id, y) => part(media(id, { seasonYear: y, status: 'NOT_YET_RELEASED', episodes: 12 }));
  const e = { id: 'a', title: 'x', status: 'watched', match: { id: 1 }, parts: [coming(2, null), coming(3, 2028), coming(4, 2027), part(media(5, { seasonYear: 2027, status: 'RELEASING', episodes: 12 }))] };
  assert.deepEqual(newSeasons([e], new Set(), 2027).map(x => x.part.id), [5, 4, 3, 2]);
});

test('the word "anime" after a name is not part of it', async () => {
  const { pickMatch, searchTerms } = await import('../lib/parse.js');
  assert.equal(searchTerms('overtake anime')[0].q, 'overtake');
  const show = media(1, { title: { romaji: 'Overtake!' } }), mini = media(2, { title: { romaji: 'Overtake! Extra' }, synonyms: ['Overtake! Mini Anime'], format: 'ONA' });
  assert.equal(pickMatch('overtake anime', [mini, show]).media.id, 1);
});
