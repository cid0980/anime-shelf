import { test } from 'node:test';
import assert from 'node:assert/strict';
import { understand, lookUp, sameName, greeting, isRequest } from '../lib/assistant.js';
import { tidyPlan } from '../lib/shelf.js';

const says = (text, intent, name) => {
  const got = understand(text);
  assert.equal(got.intent, intent, text);
  if (name !== undefined) assert.equal(got.name, name, text);
  return got;
};

test('a question about an anime, however it is put', () => {
  for (const [text, name] of [
    ['did i watch this anime "Naruto"', 'Naruto'],
    ['Did I watch Naruto?', 'Naruto'],
    ['did I watch the anime Monster', 'Monster'],
    ['have i seen death note', 'death note'],
    ['hey Mahiru, did i ever watch Clannad before?', 'Clannad'],
    ['is one piece on my list', 'one piece'],
    ['do I have the anime called Monster?', 'Monster'],
    ['naruto watched?', 'naruto'],
    ['can you check if i watched steins;gate', 'steins;gate'],
    ['what about bleach', 'bleach'],
    ['I watched Your Name?', 'Your Name'],
    ['Frieren', 'Frieren'],
    ['did i watch ‘Hyouka’ or not', 'Hyouka'],
  ]) says(text, 'check', name);
});

test('titles that look like commands stay titles', () => {
  for (const title of ['Another', 'Last Exile', 'How Not to Summon a Demon Lord', 'Hey Arnold', 'So I’m a Spider', 'No.6', 'Kino’s Journey'])
    says(title, 'check', title.replace('’', "'"));
});

test('no name given', () => {
  says('did i watch this anime?', 'check', '');
  says('did i watch it', 'check', '');
});

test('other things she can do', () => {
  says('how many anime have I watched?', 'count');
  says('what did i watch last', 'last');
  says('What should I watch tonight?', 'pick');
  says('Suggest something', 'suggest');
  says('recommend me an anime', 'suggest');
  says('anime like Frieren', 'suggest', 'frieren');
  says('did I watch Like a Dragon?', 'check', 'Like a Dragon');
  says('any new seasons?', 'seasons');
  says('hi mahiru', 'greet');
  says('thank you!', 'thanks');
  says('yes', 'yes');
  says('nope', 'no');
  says('add it', 'yes');
  says('season 2?', 'follow', 'season 2');
});

test('adding', () => {
  assert.equal(says('add Frieren to my list', 'add', 'Frieren').status, 'watched');
  assert.equal(says('i watched your name', 'add', 'your name').status, 'watched');
  assert.equal(says('mark "Monster" as watched', 'add', 'Monster').status, 'watched');
  assert.equal(says('add bleach to plan to watch', 'add', 'bleach').status, 'planned');
  assert.equal(says('plan to watch Bleach', 'add', 'Bleach').status, 'planned');
  assert.equal(says('save Bleach to watch later', 'add', 'Bleach').status, 'planned');
});

let added = 0;
const entry = (title, extra = {}) => ({ id: 'a' + ++added, title, n: added, status: 'watched', match: null, added, ...extra });
const list = [
  entry('Cowboy Bebop'),
  entry('Naruto Shippuden'),
  entry('One Piece'),
  entry('One Punch Man'),
  entry('Steins;Gate'),
  entry('Frieren', { match: { en: 'Frieren: Beyond Journey’s End', ro: 'Sousou no Frieren' } }),
  entry('Haikyu (all seasons)'),
  entry('Monster', { status: 'planned' }),
];
const found = name => {
  const { kind, entries } = lookUp(name, list);
  return [kind, ...entries.map(e => e.title)];
};

test('sure only when the shelf really has it', () => {
  assert.deepEqual(found('cowboy bebop'), ['exact', 'Cowboy Bebop']);
  assert.deepEqual(found('Sousou no Frieren'), ['exact', 'Frieren']);
  assert.deepEqual(found('monster'), ['exact', 'Monster']);
  assert.deepEqual(found('#2'), ['exact', 'Naruto Shippuden']);
  assert.deepEqual(found('naruto'), ['partial', 'Naruto Shippuden']);
  assert.equal(found('one')[0], 'many');
  assert.deepEqual(found('haikyu season 3'), ['covered', 'Haikyu (all seasons)']);
  assert.equal(found('cowbow bebop')[0], 'close');
  assert.notEqual(found('ate')[0], 'partial');
  assert.deepEqual(found('vinland saga'), ['none']);
});

test('a season or film counts as the anime it belongs to', () => {
  const naruto = entry('Naruto', { match: { id: 1, en: 'Naruto', ro: 'NARUTO' }, parts: [
    { id: 1, t: 'Naruto', r: 'NARUTO' }, { id: 2, t: 'Naruto: Shippuden', r: 'NARUTO: Shippuuden' }, { id: 3, t: 'Road to Ninja: Naruto the Movie', r: '' }] });
  const got = name => { const r = lookUp(name, [list[0], naruto]); return [r.kind, r.entries[0]?.title, r.part?.id ?? null]; };
  assert.deepEqual(got('shippuden'), ['partial', 'Naruto', 2]);
  assert.deepEqual(got('Naruto Shippuden'), ['exact', 'Naruto', 2]);
  assert.deepEqual(got('road to ninja'), ['partial', 'Naruto', 3]);
  assert.deepEqual(got('naruto'), ['exact', 'Naruto', null]);
});

test('short forms and numbers', () => {
  assert.deepEqual(found('opm'), ['exact', 'One Punch Man']);
  assert.equal(lookUp('86', [...list, entry('86: Eighty-Six')]).entries[0].title, '86: Eighty-Six');
  assert.equal(lookUp('number 3', list).kind, 'none'); // "number" is stripped before the shelf is asked
  assert.deepEqual(understand('what is number 3?'), { intent: 'number', n: 3 });
  for (const said of ['what is 797', 'What is in my 797th', '797th', 'whats my 797th anime?', 'show me number 797', 'which anime is #797', 'what is in 797th place on my list']) {
    assert.deepEqual(understand(said), { intent: 'number', n: 797 }, said);
  }
  assert.equal(understand('did I watch 86?').intent, 'check');
  assert.equal(understand('list 10 to 50').intent, 'list');
  assert.deepEqual(understand('join naruto movies'), { intent: 'join', name: 'naruto' });
  assert.deepEqual(understand('Can you merge all seasons?'), { intent: 'join', name: '' });
  assert.deepEqual(understand('why are naruto and the movies separate'), { intent: 'join', name: 'naruto' });
  assert.deepEqual(understand('fix my list'), { intent: 'join', name: '' });
  for (const title of ['Club to Death Angel Dokuro-chan', 'Together with you', 'did I watch Split Second?']) assert.notEqual(understand(title).intent, 'join', title);
  assert.deepEqual(found('#3'), ['exact', 'One Piece']);
});

test('the same anime under another of its names', () => {
  const media = { title: { english: 'Attack on Titan', romaji: 'Shingeki no Kyojin' }, synonyms: ['SnK'] };
  assert.ok(sameName('shingeki no kyojin', media));
  assert.ok(sameName('snk', media));
  assert.ok(!sameName('attack on titan season 3', media));
});

test('greets by the time of day', () => {
  assert.equal(greeting(8), 'Good morning');
  assert.equal(greeting(13), 'Good afternoon');
  assert.equal(greeting(23), 'Good evening');
});

test('asking for part of the list, or for what is there twice', () => {
  const list = text => { const got = understand(text); assert.equal(got.intent, 'list', text); const { intent, ...rest } = got; return rest; };
  assert.deepEqual(list('Can list 10 to 50 from list'), { from: 10, to: 50 });
  assert.deepEqual(list('show me 50-10'), { from: 10, to: 50 });
  assert.deepEqual(list('between 5 and 9'), { from: 5, to: 9 });
  assert.deepEqual(list('show my first 20'), { first: 20 });
  assert.deepEqual(list('my last 5 anime'), { last: 5 });
  assert.deepEqual(list('what am i watching'), { status: 'watching' });
  assert.deepEqual(list('show my plan to watch'), { status: 'planned' });
  assert.deepEqual(list('list'), {});
  for (const text of ['Can you check for duplicate names?', 'any duplicates?', 'is anything saved twice']) says(text, 'duplicates');
  says('next', 'more');
  for (const name of ['86', '12-sai', 'Kaiju No. 8', 'did i watch 3 to 4']) says(name, 'check');
  assert.ok(isRequest('Can you delete Naruto') && isRequest('list 10 to 50') && !isRequest('Naruto'));
});

test('a name typed without its spaces is still found', () => {
  const list = [{ id: 'a', n: 76, title: 'Re:Zero', status: 'watched' }, { id: 'b', n: 5, title: 'One Punch Man', status: 'watched' }];
  assert.equal(lookUp('rezero', list).entries[0].id, 'a');
  assert.equal(lookUp('rezero', list).kind, 'exact');
  assert.equal(lookUp('onepunchman', list).entries[0].id, 'b');
});

test('numbers are put in order, changing as few as possible', () => {
  const e = (id, n, added = 0) => ({ id, n, title: id, status: 'watched', added });
  const plan = list => tidyPlan(list).map(x => [x.entry.id, x.to]);
  // doubles fill the empty numbers first
  assert.deepEqual(plan([e('a', 1), e('b', 2), e('c', 2, 1), e('d', 4), e('f', 4, 1), e('g', 5)]), [['c', 3], ['f', 6]]);
  // then what is still empty closes up
  assert.deepEqual(plan([e('a', 1), e('b', 3), e('c', 4)]), [['b', 2], ['c', 3]]);
  assert.deepEqual(plan([e('a', 1), e('b', 2)]), []);
  for (const said of ['fix my numbers', 'Fix the numbers', 'can you renumber them', 'no empty numbers']) assert.equal(understand(said).intent, 'renumber', said);
  assert.equal(understand('fix my list').intent, 'join');
});

test('a name saved cut short is known without a poster or internet', () => {
  const list = [{ id: 'h', title: 'the wrong way to use healing', n: 330, status: 'watched', match: null }];
  const got = lookUp('The Wrong Way to Use Healing Magic', list);
  assert.equal(got.kind, 'exact');
  assert.equal(got.entries[0].id, 'h');
  assert.notEqual(lookUp('The Wrong Way to Use Healing Magic Season 2', list).kind, 'exact');
  assert.notEqual(lookUp('the wrong way', list).kind, 'exact');
});

test('everyday sentences are requests, not titles', () => {
  const asked = (text, want) => assert.deepEqual(understand(text), want, text);
  for (const text of ['what have i dropped', 'What did I drop?', 'which ones have i dropped']) asked(text, { intent: 'list', status: 'dropped' });
  for (const text of ['what do i plan to watch', 'what’s left to watch', 'what did i plan to watch?']) asked(text, { intent: 'list', status: 'planned' });
  for (const text of ['my favourites', 'what did i rate highest']) asked(text, { intent: 'list', top: true });
  for (const text of ['which did i rate 10?', 'what did i give a 10', 'show my anime rated 10']) asked(text, { intent: 'scored', score: 10 });
  asked('which anime did i give 7', { intent: 'scored', score: 7 });
  for (const text of ['how many episodes have i watched', 'how much time have i spent watching anime', 'how many hours of anime have i watched in total', 'my stats']) asked(text, { intent: 'stats', about: 'time' });
  asked('what is my favorite genre?', { intent: 'stats', about: 'genre' });
  asked('what is my average score', { intent: 'stats', about: 'score' });
  for (const text of ['what is my longest anime', 'which anime has the most episodes']) asked(text, { intent: 'longest' });
  asked('what is the oldest anime on my list', { intent: 'oldest' });
  for (const text of ['which anime are airing now?', 'what is airing', 'is anything airing right now']) asked(text, { intent: 'airing' });
  asked('how many romance anime have i watched', { intent: 'find', what: 'romance', genre: true });
  asked('do i have any horror anime', { intent: 'find', what: 'horror', genre: true });
  for (const text of ['recommend me a romance anime', 'suggest some romance', 'romance anime suggestions']) asked(text, { intent: 'suggest', genre: 'romance' });
  asked('suggest something funny', { intent: 'suggest', genre: 'comedy' });
  asked('how many episodes does Re:Zero have?', { intent: 'length', name: 're:zero' });
  asked('how many episodes is one piece', { intent: 'length', name: 'one piece' });
  asked('how many movies have i watched', { intent: 'films' });
  assert.equal(understand('did i watch horror stories').intent, 'check'); // a name that only begins like a kind
  for (const text of ['any gaps in my numbers?', 'is any number missing', 'fix my number gaps']) asked(text, { intent: 'renumber' });
  asked('what did i watch yesterday?', { intent: 'day', day: 'yesterday' });
  asked('remove Naruto from my list', { intent: 'remove', name: 'naruto' });
  asked('I’m watching Frieren now', { intent: 'add', status: 'watching', name: 'Frieren' });
  asked('i dropped Bleach', { intent: 'add', status: 'dropped', name: 'Bleach' });
  asked('add Frieren to watching', { intent: 'add', status: 'watching', name: 'Frieren' });
  assert.notEqual(understand('i am watching it').intent, 'add');
});

test('nicknames, films, finding by a word, and "the one with"', () => {
  const list = [{ id: 'a', title: 'my hero academia', n: 6, status: 'watched', match: null }];
  assert.equal(lookUp('mha', list).kind, 'exact');
  assert.deepEqual(understand('how many movies'), { intent: 'films' });
  assert.deepEqual(understand('which anime has a slime?'), { intent: 'find', what: 'slime' });
  assert.deepEqual(understand('show my romance anime'), { intent: 'find', what: 'romance' });
  assert.equal(understand('show me my anime').intent, 'list');
  assert.equal(understand('did i watch the one with the death note').name, 'death note');
});

test('counting, years, releases and wiping are questions, not titles', () => {
  const asked = (text, want) => assert.deepEqual(understand(text), want, text);
  asked('who are you?', { intent: 'who' });
  asked('delete everything', { intent: 'wipe' });
  asked('clear my list', { intent: 'wipe' });
  asked('how many do i have', { intent: 'count' });
  asked('how many in 2024', { intent: 'year', year: 2024 });
  asked('anime from 2019', { intent: 'year', year: 2019 });
  asked('how many are dropped', { intent: 'list', status: 'dropped' });
  asked('is jjk season 3 out?', { intent: 'out', name: 'jjk season 3' });
  asked('is there a season 2 of dandadan', { intent: 'out', name: 'dandadan season 2' });
  asked('any new seasons of jjk', { intent: 'out', name: 'jjk' });
  asked('frieren next season', { intent: 'out', name: 'frieren' });
  asked('any new seasons?', { intent: 'seasons' });
  assert.equal(understand('tell me about frieren').name, 'frieren');
});

test('a score, a note or a change can be said', () => {
  const asked = (text, want) => assert.deepEqual(understand(text), want, text);
  for (const text of ['rate frieren 10', 'give Frieren a 10', 'i rate frieren 10 out of 10', 'set frieren’s score to 10']) asked(text, { intent: 'rate', name: 'frieren', score: 10 });
  asked('rate Re:Zero', { intent: 'rate', name: 're:zero', score: null });
  asked('rate 86 9', { intent: 'rate', name: '86', score: 9 });
  asked('what did i give Re Zero?', { intent: 'scoreOf', name: 're zero' });
  asked('is Frieren good?', { intent: 'scoreOf', name: 'frieren' });
  asked('add a note to Re:Zero: The Best one', { intent: 'note', name: 'Re:Zero', text: 'The Best one' });
  asked('add a note to Frieren', { intent: 'note', name: 'Frieren', text: null });
  asked('what is my note on frieren', { intent: 'noteOf', name: 'frieren' });
  asked('how do i add an anime', { intent: 'howto', what: 'add' });
  asked('how to back up my list?', { intent: 'howto', what: 'back up' });
  asked('undo', { intent: 'undo' });
  asked('what is Frieren about?', { intent: 'about', name: 'frieren' });
  asked('when was frieren released', { intent: 'when', name: 'frieren' });
  asked('change Frieren to dropped', { intent: 'add', status: 'dropped', name: 'Frieren' });
  asked('move Frieren to plan to watch', { intent: 'add', status: 'planned', name: 'Frieren' });
  assert.equal(understand('give me something new').intent, 'suggest');
  assert.equal(understand('is frieren on my list').intent, 'check');
});
