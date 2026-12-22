import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank } from '../lib/suggest.js';

const media = (id, english, extra = {}) => ({ id, format: 'TV', status: 'FINISHED', title: { english, romaji: english }, relations: { edges: [] }, ...extra });
const entry = (title, n, extra = {}) => ({ id: 't:' + title, title, n, status: 'watched', score: null, added: n, ...extra });

test('nothing already on the list is suggested, also when it is saved without a poster', () => {
  const list = [entry('Mushishi', 1, { match: { id: 1, sure: true } }), entry('the wrong way to use healing', 2)];
  const seeds = [list[0]];
  const lists = { 1: [
    { rating: 90, media: media(2, 'The Wrong Way to Use Healing Magic') },
    { rating: 80, media: media(3, 'Natsume’s Book of Friends') },
    { rating: 70, media: media(4, 'Mushishi: The Next Passage', { relations: { edges: [{ relationType: 'PREQUEL', node: { id: 1 } }] } }) },
  ] };
  assert.deepEqual(rank(seeds, lists, list).map(x => x.media.id), [3]);
});
