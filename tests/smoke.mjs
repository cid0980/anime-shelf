// Opens the built site on a phone-sized screen and uses it the way its owner would.
// AniList is replaced by a stand-in so the run does not depend on their service.
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';

const [site = '_site', shots = 'shots'] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
  let path = new URL(req.url, 'http://x').pathname.replace(/^\/anime-shelf\//, '/');
  if (path.endsWith('/')) path += 'index.html';
  try {
    const body = await readFile(join(site, path));
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(ok => server.listen(4173, ok));
const URL_ = 'http://localhost:4173/anime-shelf/';
await mkdir(shots, { recursive: true });

/* ---------- a stand-in for AniList ---------- */
let nextId = 100;
const ids = new Map();
const idOf = term => {
  const key = term.toLowerCase();
  if (!ids.has(key)) ids.set(key, nextId++);
  return ids.get(key);
};
const cover = id => `https://s4.anilist.co/file/test/${id}.svg`;
const fake = (term, extra = {}) => {
  const id = idOf(term);
  return { id, type: 'ANIME', status: 'FINISHED', isAdult: false, title: { english: term, romaji: term, native: '' }, synonyms: [], format: 'TV', seasonYear: 2000 + (id % 25), startDate: {},
    episodes: 12 + (id % 3) * 12, duration: 24, genres: [['Action', 'Fantasy'], ['Comedy', 'Romance'], ['Drama']][id % 3], popularity: 50000, coverImage: { medium: cover(id), large: cover(id), color: null }, ...extra };
};
const sequels = () => ({
  [idOf('Frieren')]: [
    { relationType: 'SEQUEL', node: fake('Frieren Season 2', { status: 'RELEASING', seasonYear: 2026 }) },
    { relationType: 'SEQUEL', node: fake('Frieren Mini Theatre', { format: 'ONA', duration: 2 }) },
  ],
  [idOf('Steins;Gate')]: [{ relationType: 'SEQUEL', node: fake('Steins;Gate Next', { status: 'NOT_YET_RELEASED', seasonYear: null, startDate: { year: 2027 } }) }],
});
const cors = { 'access-control-allow-origin': '*' };
async function standIn(context) {
  await context.route('https://graphql.anilist.co/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*' } });
    const { query, variables } = route.request().postDataJSON();
    const none = v => /nothing/i.test(v);
    const data = {};
    if (query.includes('id_in')) data.Page = { media: variables.ids.map(id => ({ id, relations: { edges: sequels()[id] || [] } })) };
    else if (query.includes('a0:')) Object.entries(variables).forEach(([k, v]) => { data['a' + k.slice(1)] = { media: none(v) ? [] : [fake(v)] }; });
    else data.Page = { media: none(variables.s) ? [] : [fake(variables.s), fake(variables.s + ' Season 2')] };
    await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ data }) });
  });
  await context.route('https://s4.anilist.co/**', route => {
    const id = Number(route.request().url().match(/(\d+)\.svg/)?.[1] || 0);
    const hue = (id * 47) % 360;
    route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'image/svg+xml' },
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="142"><rect width="100" height="142" fill="hsl(${hue},30%,40%)"/><circle cx="62" cy="50" r="28" fill="hsl(${(hue + 40) % 360},45%,68%)"/><path d="M0 142 45 78 100 142Z" fill="hsl(${(hue + 200) % 360},25%,24%)"/></svg>` });
  });
}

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
}
const tab = name => page.locator('.nav').getByRole('button', { name, exact: true }).click();
const button = name => page.getByRole('button', { name, exact: true });
const items = page.locator('#view-shelf .item');
const item = (title, not) => items.filter({ hasText: title }).filter(not ? { hasNotText: not } : {});
const sub = () => page.locator('#sub').textContent();

await page.goto(URL_);
await page.getByRole('heading', { name: 'Start your shelf' }).waitFor();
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
assert.equal(await sub(), '8 watched');
assert.match(await items.first().textContent(), /Monster.*#8/);
await item('Nothing Real').getByText('No poster found').waitFor();
await page.getByRole('tab', { name: /Check posters/ }).waitFor();
await shot('03-shelf');

// Have I watched it?
await tab('Search');
const q = page.locator('#q');
const bar = await page.locator('#searchView .bar').boundingBox();
assert.ok(bar.height >= 56 && bar.y >= 0, 'the search box is not squashed');
await q.fill('bebop');
await page.getByText('You’ve watched this').waitFor();
await shot('04-search-yes');
await q.fill('mushisi');
await page.getByText('Closest on your shelf').waitFor();
await q.fill('#3');
assert.equal(await page.locator('#local .row').count(), 1);
await q.fill('Monster');
await page.locator('#online .have').first().waitFor();
assert.match(await page.locator('#online .have').first().textContent(), /#4/);

// Add from the results: one tap, or open it and pick how.
await q.fill('Vinland Saga');
await page.getByText('Not on your shelf').waitFor();
await button('Add Vinland Saga as watched').click();
await page.getByText('Added as #9').waitFor();
await page.locator('#online .have').first().waitFor();
await shot('05-search-add');
await page.locator('#online .result').nth(1).locator('.open').click();
await page.getByText('Add as', { exact: true }).waitFor();
await shot('06-add-options');
await page.locator('#panel').getByRole('button', { name: 'Watching', exact: true }).click();
await page.getByText('Added as watching').waitFor();
await page.locator('#sheet').waitFor({ state: 'hidden' });
await page.goBack();
await page.locator('#searchView').waitFor({ state: 'hidden' });
assert.equal(await sub(), '9 watched');

// Score, note and status; they survive a restart.
const vinland = () => item('Vinland Saga', 'Season 2').getByRole('button');
await vinland().click();
await page.locator('.scores').getByRole('button', { name: '9', exact: true }).click();
await page.getByRole('textbox', { name: 'Note' }).fill('Watched with subtitles.');
await shot('07-detail');
await button('Close').click();
await page.locator('#sheet').waitFor({ state: 'hidden' });
await page.reload();
await items.first().waitFor();
assert.equal(await items.count(), 10);
assert.match(await item('Vinland Saga', 'Season 2').textContent(), /#9.*9/);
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

// New seasons: only real sequels that are not on the shelf.
await tab('Seasons');
const season = page.locator('#view-seasons .item');
await season.filter({ hasText: 'Steins;Gate Next' }).waitFor();
assert.equal(await season.count(), 2);
assert.match(await season.first().textContent(), /Frieren Season 2.*Airing now.*After Frieren/);
assert.equal(await button('Add Steins;Gate Next as watched').count(), 0);
await shot('09-seasons');
await button('Plan to watch Frieren Season 2').click();
await page.waitForFunction(() => document.querySelectorAll('#view-seasons .item').length === 1);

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
await page.locator('textarea.paste').fill(list + '\n9) Vinland Saga\n10) Pluto');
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

// Installable, and opens without a network once seen.
const live = await browser.newContext({ ...devices['Pixel 7'] });
const offline = await live.newPage();
await offline.goto(URL_);
await offline.evaluate(() => navigator.serviceWorker.ready);
const manifest = await offline.evaluate(async () => (await fetch('manifest.webmanifest')).json());
for (const icon of manifest.icons) assert.equal((await offline.request.get(URL_ + icon.src)).status(), 200, icon.src);
await offline.reload();
await live.setOffline(true);
await offline.reload();
await offline.getByRole('heading', { name: 'Start your shelf' }).waitFor();

await browser.close();
server.close();
console.log('smoke test passed');
