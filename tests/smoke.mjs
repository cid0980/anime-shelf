// Opens the built site on a phone-sized screen and uses it the way its owner would.
// AniList is replaced by a stand-in so the run does not depend on their service.
import { readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { URL_, serve, standIn } from './helpers.mjs';

const [site = '_site', shots = 'shots'] = process.argv.slice(2);
// Set to stand for a half-arrived update: the server then has a module the kept copy doesn't match.
let halfNew = false;
let next = 0; // set to publish a newer version
const server = await serve(site, (path, body) => {
  if (halfNew && path === '/views/more.js') return 'export const nothing = 1;';
  if (next && path === '/sw.js') return String(body).replace(/const VERSION = '[^']*'/, `const VERSION = 'next${next}'`);
  if (next && path === '/index.html') return String(body).replace('<title>', `<title>v${next} `);
  return body;
});
await mkdir(shots, { recursive: true });

const browser = await chromium.launch();
const phone = { ...devices['Pixel 7'], serviceWorkers: 'block', acceptDownloads: true, reducedMotion: 'reduce' };
const context = await browser.newContext({ ...phone, colorScheme: 'dark' });
await standIn(context);
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(e.message));

async function shot(name) {
  // Let the posters that are on screen arrive first.
  await page.waitForFunction(() => [...document.querySelectorAll('.poster img')].every(i => {
    const r = i.getBoundingClientRect();
    return !r.width || r.bottom < 0 || r.top > innerHeight || i.complete;
  }));
  await page.screenshot({ path: join(shots, name + '.png'), animations: 'disabled' });
  assert.doesNotMatch(await page.locator('body').innerText(), /\[object /, name); // nothing printed as code
}
const tab = name => page.locator('.nav').getByRole('button', { name, exact: true }).click();
const button = name => page.getByRole('button', { name, exact: true });
const items = page.locator('#view-shelf .item');
const item = (title, not) => items.filter({ hasText: title }).filter(not ? { hasNotText: not } : {});
const sub = () => page.locator('#sub').textContent();
const pictured = selector => page.waitForFunction(s => document.querySelector(s)?.naturalWidth > 0, selector);

await page.goto(URL_);
await page.getByRole('heading', { name: 'Start your shelf' }).waitFor();
await pictured('.welcome img');
await shot('01-empty');

// Paste the note.
const list = ['1) Cowboy Bebop', '2) Steins;Gate', '3) Mushishi', '4) Monster', '5) Frieren', '6) Haikyu (all seasons)', '7) Nothing Real', '8) Monster'].join('\n');
await button('Paste your list').click();
await page.locator('textarea.paste').fill(list);
await page.getByText('8 to add').waitFor();
await page.getByText('Written twice').waitFor();
await shot('02-import');
await button('Add 8 to shelf').click();
await page.waitForFunction(() => document.querySelectorAll('#view-shelf .item').length === 8 && document.querySelectorAll('#view-shelf .poster img').length === 7, null, { timeout: 30000 });
await page.locator('#sheet').waitFor({ state: 'hidden' });
assert.match(await sub(), /^Good (morning|afternoon|evening) · 8 watched$/);
assert.match(await items.first().textContent(), /Monster.*#8/);
await item('Nothing Real').getByText('No poster found').waitFor();
await page.getByRole('tab', { name: /Check posters/ }).waitFor();
assert.match(await page.locator('header.top').evaluate(el => getComputedStyle(el).backgroundImage), /art\/hero\.webp/);
assert.equal(await page.evaluate(async () => (await fetch('art/hero.webp')).status), 200);
await shot('03-shelf');

// Have I watched it?
await tab('Search');
const q = page.locator('#q');
const bar = await page.locator('#searchView .bar').boundingBox();
assert.ok(bar.height >= 56 && bar.y >= 0, 'the search box is not squashed');
await q.fill('bebop');
await page.getByText('You’ve watched this').waitFor();
await pictured('.verdict.yes img');
await shot('04-search-yes');
await q.fill('mushisi');
await page.getByText('Closest on your shelf').waitFor();
await pictured('.verdict.maybe img');
await shot('04b-search-close');
await q.fill('#3');
assert.equal(await page.locator('#local .row').count(), 1);
await q.fill('Monster');
await page.locator('#online .have').first().waitFor();
assert.match(await page.locator('#online .have').first().textContent(), /#4/);

// Add from the results: one tap, or open it and pick how.
await q.fill('Vinland Saga');
await page.getByText('Not on your shelf').waitFor();
await pictured('.verdict.no img');
await shot('04c-search-no');
await button('Add Vinland Saga as watched').waitFor();
assert.equal(await page.locator('#online .result').count(), 1); // both seasons are one anime
await page.getByText('One anime with its seasons').waitFor();
await button('Add Vinland Saga as watched').click();
await page.getByText('Added as #9').waitFor();
await page.locator('#online .have').first().waitFor();
await shot('05-search-add');
await q.fill('Dororo');
await page.locator('#online .result .open').click();
await page.getByText('Add as', { exact: true }).waitFor();
await page.getByText('Counted as one anime with: Dororo Season 2').waitFor();
await shot('06-add-options');
await page.locator('#panel').getByRole('button', { name: 'Watching', exact: true }).click();
await page.getByText('Added as watching').waitFor();
await page.locator('#sheet').waitFor({ state: 'hidden' });
await page.goBack();
await page.locator('#searchView').waitFor({ state: 'hidden' });
assert.match(await sub(), /· 9 watched$/);

// Score, note and status; they survive a restart.
const vinland = () => item('Vinland Saga').getByRole('button');
await vinland().click();
await page.locator('.scores').getByRole('button', { name: '9', exact: true }).click();
await page.getByRole('textbox', { name: 'Note' }).fill('Watched with subtitles.');
await shot('07-detail');
await button('Close').click();
await page.locator('#sheet').waitFor({ state: 'hidden' });
await page.reload();
await items.first().waitFor();
assert.equal(await items.count(), 10);
assert.match(await item('Vinland Saga').textContent(), /#9.*9/);
await vinland().click();
assert.equal(await page.getByRole('textbox', { name: 'Note' }).inputValue(), 'Watched with subtitles.');

// Changing status keeps the note.
await page.getByRole('textbox', { name: 'Note' }).fill('Watched twice.');
await page.locator('#panel').getByRole('button', { name: 'Dropped', exact: true }).click();
assert.equal(await page.getByRole('textbox', { name: 'Note' }).inputValue(), 'Watched twice.');
await page.locator('#panel').getByRole('button', { name: 'Watched', exact: true }).click();
assert.equal(await page.getByRole('textbox', { name: 'Note' }).inputValue(), 'Watched twice.');

// Remove and undo.
await button('Remove').click();
await page.waitForFunction(() => document.querySelectorAll('#view-shelf .item').length === 9);
await button('Undo').click();
await page.waitForFunction(() => document.querySelectorAll('#view-shelf .item').length === 10);

// Order and poster wall.
await button('Change the order').click();
await page.locator('#panel').getByRole('button', { name: 'A to Z' }).click();
await page.locator('#sheet').waitFor({ state: 'hidden' });
assert.match(await items.first().textContent(), /Cowboy Bebop/);
await button('Show as posters').click();
await shot('08-posters');
await button('Show as a list').click();

// New seasons: only real sequels that aren't marked. Marking one keeps the count.
const seasonsNav = page.locator('.nav [data-tab="seasons"]');
await page.waitForFunction(() => document.querySelector('.nav [data-tab="seasons"]').classList.contains('new')); // something new is out
await tab('Seasons');
await page.waitForFunction(() => !document.querySelector('.nav [data-tab="seasons"]').classList.contains('new'));
assert.equal(await seasonsNav.getAttribute('aria-current'), '');
const season = page.locator('#view-seasons .item');
await season.filter({ hasText: 'Steins;Gate Next' }).waitFor();
await season.filter({ hasText: 'Frieren Season 2' }).waitFor();
assert.equal(await season.count(), 2);
assert.match(await season.first().textContent(), /Frieren Season 2.*Airing now.*New in Frieren/);
assert.equal(await button('Mark Steins;Gate Next as watched').count(), 0);
await shot('09-seasons');
await season.filter({ hasText: 'Steins;Gate Next' }).locator('.poster').click(); // the cover opens the anime
await page.locator('#panel').waitFor();
assert.match(await page.locator('#panel').innerHTML(), /Steins;Gate/);
await page.goBack();
await page.locator('#panel').waitFor({ state: 'hidden' });
// Something saved in the background while the finger is down must not lose the tap.
const mark = button('Mark Frieren Season 2 as watched');
await mark.scrollIntoViewIfNeeded();
const spot = await mark.boundingBox();
await page.mouse.move(spot.x + spot.width / 2, spot.y + spot.height / 2);
await page.mouse.down();
await page.evaluate(async () => { const s = await import('./lib/store.js'); s.write([{ ...s.all()[0] }], { derived: true }); await new Promise(r => setTimeout(r, 200)); });
await page.mouse.up();
await page.getByText('Counted under Frieren').waitFor();
await page.waitForFunction(() => document.querySelectorAll('#view-seasons .item').length === 1);
// Only what was tapped changes: nothing on the screen rises in or loads again.
assert.equal(await page.evaluate(() => document.getAnimations().filter(a => a.animationName === 'rise').length), 0);
assert.equal(await page.locator('#view-seasons .poster img:not(.in)').count(), 0);

// Ask her.
await tab('Mahiru');
const chat = page.locator('#chatView');
const say = async text => { await page.locator('#chatInput').fill(text); await page.locator('#chatForm button').click(); };
const answer = async text => {
  await chat.locator('.msg.her:not(.typing) .bubble').filter({ hasText: text }).last().waitFor();
  return chat.locator('.msg.her').last();
};
await answer('Ask me if you’ve watched something');
await say('did i watch this anime "cowboy bebop"');
const yes = await answer('Yes!');
assert.match(await yes.locator('.cover').textContent(), /Cowboy Bebop.*#1/);
await shot('14-chat-yes');
await say('did I watch mushisi?');
await answer('did you mean this one?');
assert.match(await chat.locator('.msg.her').last().locator('.cover').textContent(), /Mushishi/);
await shot('14b-chat-unsure');
await chat.getByRole('button', { name: 'Yes, that one' }).click();
await answer('Yes!');
await say('Frieren Season 2');
await answer('is part of “Frieren”');
await say('did I watch Pluto?');
await answer('You haven’t watched it yet');
await shot('14c-chat-no');
await chat.getByRole('button', { name: 'Plan to watch' }).click();
await answer('plan-to-watch list for you');
await say('any new seasons?');
const news = await answer('new');
await news.getByRole('button', { name: /Seasons/ }).click();
await chat.waitFor({ state: 'hidden' });
await page.locator('#view-seasons .item').first().waitFor();
await tab('Mahiru');
await say('how many have I watched?');
await answer('You’ve watched 9 anime so far.');
await say('thank you');
await answer('You’re very welcome');
await say('suggest something new');
const ideas = await answer('You haven’t seen these');
assert.equal(await ideas.locator('.cover').count(), 3);
assert.match(await ideas.locator('.cover').first().textContent(), /Planetes.*Because you watched/);
await shot('14g-chat-suggest');
await ideas.getByRole('button', { name: 'Show me more' }).click();
assert.match(await (await answer(/Barakamon/)).locator('.cover').first().textContent(), /Barakamon/);
// Adding from a card in the chat answers there.
await chat.locator('.msg.her .cover').filter({ hasText: 'Barakamon' }).last().click();
await page.locator('#panel').getByRole('button', { name: 'Planned', exact: true }).click();
await page.locator('#panel').waitFor({ state: 'hidden' });
await answer('plan-to-watch list');
await page.getByRole('button', { name: 'Undo' }).click();
await chat.locator('.msg.her .cover[data-media]').filter({ hasText: 'Barakamon' }).last().click();
await page.locator('#panel').getByRole('button', { name: 'Watching', exact: true }).click();
await page.locator('#panel').waitFor({ state: 'hidden' });
await answer('written it down as watching');
await page.getByRole('button', { name: 'Undo' }).click();
await say('Can list 2 to 4 from list');
const some = await answer('numbers 2 to 4');
assert.equal(await some.locator('.rows li').count(), 3);
await shot('14d-chat-list');
await say('what is 3');
const third = await answer('Number 3 is');
assert.match(await third.locator('.cover').textContent(), /#3/);
await shot('14f-chat-number');
await page.locator('#chatAll').click();
await page.locator('.deed').filter({ hasText: 'Did I watch…' }).click();
await page.locator('#panel').waitFor({ state: 'hidden' });
assert.equal(await page.locator('#chatInput').inputValue(), 'Did I watch ');
await page.locator('#chatAll').click();
await shot('14h-chat-all');
await page.locator('.deed').filter({ hasText: 'Fix my numbers' }).click();
await page.locator('#panel').waitFor({ state: 'hidden' });
await answer(/number/i);
await page.locator('#chatInput').fill('');
await say('Can you check for duplicate names?');
await answer(/twice|in parts/);
await shot('14e-chat-duplicates');
await page.goBack();
await chat.waitFor({ state: 'hidden' });

// Back returns to the shelf.
await page.goBack();
await page.locator('#view-shelf').waitFor();

// Totals, duplicates, backup.
await tab('More');
await page.getByText('You watch most').waitFor();
await shot('10-more');
await page.getByRole('button', { name: /Possible duplicates/ }).click();
await page.locator('#panel .group').waitFor();
assert.equal(await page.locator('#panel .group .row').count(), 2);
await shot('11-duplicates');
await page.locator('#panel .group .row').first().getByRole('button', { name: 'Remove' }).click();
await page.getByText('No duplicates.').waitFor();
await button('Close').click();
await page.locator('#sheet').waitFor({ state: 'hidden' });
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Back up to a file/ }).click()]);
const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
assert.equal(backup.entries.length, 10);

// Importing the same note again adds only what is new.
await page.getByRole('button', { name: /Add your list/ }).click();
await page.locator('textarea.paste').fill(list + '\n9) Vinland Saga\n10) Trigun');
await page.getByText('1 to add').waitFor();
await button('Close').click();
await page.locator('#sheet').waitFor({ state: 'hidden' });

// Light look, chosen in the app.
await page.locator('#view-more').getByRole('button', { name: 'Light', exact: true }).click();
await tab('Shelf');
await items.first().waitFor();
await shot('12-light');
await tab('Search');
await q.fill('frie');
await page.locator('#online .result').first().waitFor();
await shot('13-light-search');

// Shared text opens the import.
await page.goto(URL_ + '?text=' + encodeURIComponent('11) Trigun\n12) Planetes'));
await button('Add 2 to shelf').waitFor();
assert.deepEqual(errors, []);

// A note that lists two seasons as two anime: one tap makes them one.
const other = await browser.newContext({ ...phone, colorScheme: 'light' });
await standIn(other);
const two = await other.newPage();
two.setDefaultTimeout(15000);
two.on('pageerror', e => errors.push(e.message));
await two.goto(URL_);
await two.getByRole('button', { name: 'Paste your list' }).click();
await two.locator('textarea.paste').fill('1) Mushishi\n2) Mushishi Season 2\n3) Monster');
await two.getByRole('button', { name: 'Add 3 to shelf' }).click();
// Once matching is done she is asked about it by itself; closing it leaves a line on the shelf.
await two.locator('#panel .group').waitFor();
await two.screenshot({ path: join(shots, '15-join.png'), animations: 'disabled' });
await two.getByRole('button', { name: 'Close' }).click();
await two.locator('.nav').getByRole('button', { name: 'Mahiru' }).click();
await two.locator('#chatInput').fill('join mushishi seasons');
await two.locator('#chatForm button').click();
await two.locator('#chatView .msg.her:not(.typing)').filter({ hasText: 'saved apart' }).last().waitFor();
await two.screenshot({ path: join(shots, '15b-chat-join.png'), animations: 'disabled' });
await two.goBack();
await two.locator('#chatView').waitFor({ state: 'hidden' });
await two.getByRole('button', { name: /saved in parts/ }).click();
await two.getByRole('button', { name: 'Join them' }).click();
await two.getByText('Joined. 1 fewer on your count.').waitFor();
await two.locator('#sheet').waitFor({ state: 'hidden' });
await two.waitForFunction(() => document.querySelector('#sub').textContent.endsWith('· 2 watched'));
const joined = two.locator('#view-shelf .item').filter({ hasText: 'Mushishi' });
assert.equal(await joined.count(), 1);
assert.match(await joined.textContent(), /#1/);
await joined.getByRole('button').click();
await two.locator('#panel .parts li').filter({ hasText: 'Mushishi Season 2' }).waitFor({ state: 'attached' });
await two.getByText('Seasons and films inside (1)').click();
await two.screenshot({ path: join(shots, '16-inside.png'), animations: 'disabled' });
// Marking something inside leaves the sheet as it was: still open there, not back at the top.
const later = two.locator('#panel .parts li').filter({ hasText: 'Mushishi Season 2' });
if (await later.getByRole('button', { name: 'I watched it' }).count()) {
  await later.getByRole('button', { name: 'I watched it' }).click();
  await later.locator('.seen').waitFor();
  assert.ok(await two.locator('#panel details.parts').evaluate(d => d.open));
}

// A phone slow to open its database still shows the list at once, and takes a change made meanwhile.
await two.waitForTimeout(1700); // the spare copy it starts from is written shortly after a change
const slow = await two.context().newPage();
slow.on('pageerror', e => errors.push(e.message));
await slow.addInitScript(() => {
  const open = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function (...args) {
    const later = {};
    setTimeout(() => {
      const real = open.apply(this, args);
      real.onupgradeneeded = () => { later.result = real.result; later.onupgradeneeded?.(); };
      real.onsuccess = () => { later.result = real.result; later.onsuccess?.(); window.databaseOpen = true; };
      real.onerror = () => { later.error = real.error; later.onerror?.(); };
    }, 4000);
    return later;
  };
});
await slow.goto(URL_);
await slow.locator('#view-shelf .item').filter({ hasText: 'Mushishi' }).waitFor({ timeout: 3000 });
assert.equal(await slow.evaluate(() => !!window.databaseOpen), false);
await slow.locator('#view-shelf .item button').filter({ hasText: 'Mushishi' }).click();
await slow.locator('#panel').getByRole('button', { name: 'Watching', exact: true }).click();
await slow.waitForFunction(() => window.databaseOpen);
await slow.waitForTimeout(300);
await slow.reload();
await slow.locator('#view-shelf .item').filter({ hasText: 'Mushishi' }).filter({ hasText: 'Watching' }).waitFor();
await slow.close();
assert.deepEqual(errors, []);

// Installable, and opens without a network once seen.
const live = await browser.newContext({ ...devices['Pixel 7'] });
const offline = await live.newPage();
await offline.goto(URL_);
await offline.evaluate(() => navigator.serviceWorker.ready);
const manifest = await offline.evaluate(async () => (await fetch('manifest.webmanifest')).json());
for (const icon of manifest.icons) assert.equal((await offline.request.get(URL_ + icon.src)).status(), 200, icon.src);
await offline.reload();
// The kept files are served as one set, so a changed file on the server can't be mixed in.
halfNew = true;
await offline.reload();
await offline.getByRole('heading', { name: 'Start your shelf' }).waitFor();
halfNew = false;
await live.setOffline(true);
await offline.reload();
await offline.getByRole('heading', { name: 'Start your shelf' }).waitFor();
await offline.waitForFunction(() => document.querySelector('.welcome img').naturalWidth > 0); // the picture is kept too

// A newer version takes over by itself, but not while something is typed.
const fresh = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
const lookAgain = () => fresh.evaluate(() => navigator.serviceWorker.getRegistration().then(r => { r.update(); }));
await fresh.goto(URL_);
await fresh.waitForFunction(() => navigator.serviceWorker.controller);
next = 1;
await lookAgain();
await fresh.waitForFunction(() => document.title.startsWith('v1 '));
await fresh.getByRole('heading', { name: 'Start your shelf' }).waitFor();
await fresh.locator('.nav').getByRole('button', { name: 'Search' }).click();
await fresh.locator('#q').fill('mushishi');
next = 2;
await lookAgain();
await fresh.getByText('A new version is ready.').waitFor();
assert.match(await fresh.title(), /^v1 /);
next = 0;

const broken = await (await browser.newContext({ ...phone })).newPage();
halfNew = true;
await broken.goto(URL_);
await broken.getByText('Your list is safe').waitFor();
await broken.screenshot({ path: join(shots, '17-repair.png') });
halfNew = false;
await broken.getByRole('button', { name: 'Repair' }).click();
await broken.getByRole('heading', { name: 'Start your shelf' }).waitFor();

// The phone clears the database: the list comes back from the spare copy, without signing in.
{
  const lost = await browser.newContext({ ...phone, colorScheme: 'dark' });
  await standIn(lost);
  const p = await lost.newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(URL_);
  await p.getByText('Start your shelf').waitFor();
  await p.evaluate(async () => (await import('./lib/store.js')).write([{ id: 'mushishi', n: 1, title: 'Mushishi', status: 'watched', tried: true, added: 1 }]));
  await p.waitForFunction(() => localStorage.getItem('anime-shelf:copy')?.includes('Mushishi'));
  await p.evaluate(() => new Promise(done => { const q = indexedDB.deleteDatabase('anime-shelf'); q.onsuccess = q.onerror = () => done(); }));
  await p.reload();
  await p.getByText('came back from the spare copy').or(p.getByText('The list is back from the spare copy')).first().waitFor();
  await p.locator('#view-shelf .item').filter({ hasText: 'Mushishi' }).waitFor();
  await lost.close();
}

await browser.close();
server.close();
console.log('smoke test passed');
