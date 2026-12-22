import test from 'node:test';
import assert from 'node:assert/strict';
import { parseList, normalize, searchTerms, similarity, pickMatch, writtenAs } from '../lib/parse.js';

test('reads numbered, bulleted and plain lines', () => {
  const got = parseList('Anime list:\r\n640) Mushishi\n 12. Monster\n- [x] Pluto\n• Baccano!\n3-gatsu no Lion\n\n7]Frieren');
  assert.deepEqual(got, [
    { n: 640, title: 'Mushishi' }, { n: 12, title: 'Monster' }, { n: null, title: 'Pluto' },
    { n: null, title: 'Baccano!' }, { n: null, title: '3-gatsu no Lion' }, { n: 7, title: 'Frieren' },
  ]);
});

test('keeps brackets in the title', () => {
  assert.equal(parseList("1) Haikyu (all seasons, movie)")[0].title, 'Haikyu (all seasons, movie)');
});

test('normalizes accents, apostrophes and punctuation', () => {
  assert.equal(normalize('Fiancé’s Café: Re!'), 'fiances cafe re');
  assert.equal(normalize('Gintama & Friends'), 'gintama and friends');
});

test('search terms drop accents and offer other wordings', () => {
  const q = searchTerms('Yakuza Fiancé: Raise wa Tanin ga Ii').map(t => t.q);
  assert.equal(q[0], 'Yakuza Fiance: Raise wa Tanin ga Ii');
  assert.ok(searchTerms("Aishen (cupid's chocolate)").some(t => t.q === "cupid's chocolate"));
  assert.ok(!searchTerms('Haikyu (all seasons)').some(t => t.q === 'all seasons'));
  assert.ok(searchTerms('So Sick to Call This Love, Koikimo').some(t => t.q === 'Koikimo'));
});

test('similarity', () => {
  assert.equal(similarity('Toilet-Bound Hanako-kun', 'Toilet-bound Hanako-kun'), 1);
  assert.ok(similarity('The Unaware Atelier Master', 'The Unaware Atelier Meister') > 0.8);
  assert.ok(similarity('Monster', 'Mushishi') < 0.3);
});

const media = (id, english, popularity, format = 'TV', synonyms = []) => ({ id, title: { english, romaji: english }, popularity, format, synonyms });

test('prefers the well-known first season over a promo or a sequel', () => {
  const got = pickMatch('school days', [media(1, 'School Days', 17000, 'ONA'), media(2, 'School Days (TV)', 130000), media(3, 'School Days: Valentine Days', 12000, 'OVA')]);
  assert.equal(got.media.id, 2);
  assert.ok(got.sure);
  assert.equal(pickMatch('Haikyu', [media(5, 'Haikyu!! 2nd Season', 300000), media(4, 'Haikyu!!', 500000)]).media.id, 4);
});

test('gives up on unrelated results', () => {
  assert.equal(pickMatch('Zzyzx Road Stories', [media(1, 'Monster', 1000)]), null);
});

test('an official title beats a nickname of something obscure', () => {
  const got = pickMatch('Demon Slayer', [
    media(1, 'Onigiri', 9000, 'TV_SHORT', ['Demon Slayer']),
    media(2, 'Demon Slayer -Kimetsu no Yaiba- The Movie: Mugen Train', 520000, 'MOVIE'),
    media(3, 'Demon Slayer: Kimetsu no Yaiba', 1000000),
  ]);
  assert.equal(got.media.id, 3);
  assert.ok(got.sure);
  // A nickname still finds its anime when nothing is really called that.
  assert.equal(pickMatch('KnY', [media(3, 'Demon Slayer: Kimetsu no Yaiba', 1000000, 'TV', ['KnY'])]).media.id, 3);
});

test('a name saved cut short is still the same anime', () => {
  const media = { title: { english: 'The Wrong Way to Use Healing Magic', romaji: 'Chiyu Mahou no Machigatta Tsukaikata' }, synonyms: [] };
  assert.ok(writtenAs(media, 'the wrong way to use healing'));
  assert.ok(writtenAs(media, 'chiyu mahou no machigatta tsukaikata'));
  assert.ok(!writtenAs(media, 'the wrong way'));
  assert.ok(!writtenAs({ title: { english: 'Sword Art Online Alternative: Gun Gale Online' } }, 'sword art online'));
});
