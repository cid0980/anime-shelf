// Opens the built site on a phone-sized screen and uses it: import, search, add, edit, reload, offline.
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

let nextId = 100;
const ids = new Map();
const cover = id => `https://s4.anilist.co/file/test/${id}.svg`;
const fake = term => {
  if (!ids.has(term.toLowerCase())) ids.set(term.toLowerCase(), nextId++);
  const id = ids.get(term.toLowerCase());
  return { id, title: { english: term, romaji: term, native: '' }, synonyms: [], format: 'TV', seasonYear: 2000 + (id % 25), startDate: {}, episodes: 12 + (id % 3) * 12, duration: 24,
    genres: [['Action', 'Fantasy'], ['Comedy', 'Romance'], ['Drama']][id % 3], popularity: 50000, coverImage: { medium: cover(id), large: cover(id), color: null } };
};
async function standIn(context) {
  await context.route('https://graphql.anilist.co/**', async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const { query, variables } = route.request().postDataJSON();
    const data = {};
    if (query.includes('a0:')) Object.entries(variables).forEach(([k, v]) => { data['a' + k.slice(1)] = { media: /nothing/i.test(v) ? [] : [fake(v)] }; });
    else data.Page = { media: /nothing/i.test(variables.s) ? [] : [fake(variables.s), fake(variables.s + ' Season 2')] };
    await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ data }) });
  });
  await context.route('https://s4.anilist.co/**', route => {
    const id = Number(route.request().url().match(/(\d+)\.svg/)?.[1] || 0);
    const hue = (id * 47) % 360;
    route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'image/svg+xml' },
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="142"><rect width="100" height="142" fill="hsl(${hue},45%,38%)"/><circle cx="62" cy="50" r="28" fill="hsl(${(hue + 40) % 360},70%,66%)"/><path d="M0 142 45 78 100 142Z" fill="hsl(${(hue + 200) % 360},35%,22%)"/></svg>` });
  });
}

const browser = await chromium.launch();
const phone = { ...devices['Pixel 7'], serviceWorkers: 'block', acceptDownloads: true };
const context = await browser.newContext({ ...phone, colorScheme: 'dark' });
await standIn(context);
const page = await context.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(e.message));
const shot = name => page.screenshot({ path: join(shots, name + '.png') });
const count = () => page.locator('#list .item').count();

await page.goto(URL_);
await page.getByRole('heading', { name: 'Your shelf is empty' }).waitFor();
await shot('01-empty');

// Paste a list.
const list = ['1) Cowboy Bebop', '2) Steins;Gate', '3) Mushishi', '4) Monster', '5) Frieren', '6) Haikyu (all seasons)', '7) Nothing Real', '8) Monster'].join('\n');
await page.getByRole('button', { name: 'Paste your list' }).click();
await page.locator('textarea.paste').fill(list);
await page.getByText('8 to add').waitFor();
await page.getByText('Written twice').waitFor();
await shot('02-import');
await page.getByRole('button', { name: 'Add 8 to shelf' }).click();
await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 8 && document.querySelectorAll('#list .poster img').length === 7, null, { timeout: 30000 });
assert.equal(await page.locator('#count').textContent(), '8 watched');
assert.match(await page.locator('#list .item').first().textContent(), /Monster.*#8/);
await shot('03-list');

// Have I watched it?
const search = page.locator('#q');
await search.fill('bebop');
await page.getByText('Yes, it’s on your shelf').waitFor();
await shot('04-search-yes');
await search.fill('kuroko');
await page.getByText('Not on your shelf').waitFor();
await shot('05-search-no');
await search.fill('mushisi');
await page.getByText('Closest names on your shelf').waitFor();
await search.fill('#3');
assert.equal(await count(), 1);
await search.fill('');

// Add one; a title already there is shown as such.
await page.locator('#addBtn').click();
const field = page.getByRole('searchbox', { name: 'Anime name' });
await field.fill('Monster');
await page.getByRole('button', { name: 'Have it · #4' }).first().waitFor();
await field.fill('Vinland Saga');
await page.locator('.results .result').getByRole('button', { name: 'Add' }).first().click();
await shot('06-add');
await page.goBack();
await page.waitForFunction(() => document.querySelector('#sheet').hidden);
assert.equal(await page.locator('#count').textContent(), '9 watched');

// Score, note and status.
await page.getByRole('button', { name: /Vinland Saga/ }).click();
await page.locator('.scores').getByRole('button', { name: '9', exact: true }).click();
await page.getByRole('textbox', { name: 'Note' }).fill('Watched with subtitles.');
await shot('07-detail');
await page.getByRole('button', { name: 'Close' }).click();
await page.reload();
await page.locator('#list .item').first().waitFor();
assert.equal(await count(), 9);
assert.match(await page.locator('#list .item').first().textContent(), /Vinland Saga.*#9.*9\/10/);
await page.getByRole('button', { name: /Vinland Saga/ }).click();
assert.equal(await page.getByRole('textbox', { name: 'Note' }).inputValue(), 'Watched with subtitles.');

// Remove and undo.
await page.getByRole('button', { name: 'Remove' }).click();
await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 8);
await page.getByRole('button', { name: 'Undo' }).click();
await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 9);

// Posters view, totals, backup.
await page.getByRole('button', { name: 'Show as posters' }).click();
await shot('08-posters');
await page.getByRole('button', { name: 'Menu' }).click();
await page.getByRole('button', { name: /Totals/ }).click();
await page.getByText('Most watched genres').waitFor();
await shot('09-totals');
await page.getByRole('button', { name: 'Close' }).click();
await page.getByRole('button', { name: 'Menu' }).click();
const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Back up to a file/ }).click()]);
const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
assert.equal(backup.entries.length, 9);

// Importing the same note again adds only what is new.
await page.getByRole('button', { name: 'Menu' }).click();
await page.getByRole('button', { name: /Add your list/ }).click();
await page.locator('textarea.paste').fill(list + '\n9) Vinland Saga\n10) Pluto');
await page.getByText('1 to add').waitFor();
await page.getByRole('button', { name: 'Close' }).click();

// Light look.
await page.emulateMedia({ colorScheme: 'light' });
await page.getByRole('button', { name: 'Show as a list' }).click();
await shot('10-light');

// Shared text opens the import.
await page.goto(URL_ + '?text=' + encodeURIComponent('11) Trigun\n12) Planetes'));
await page.getByRole('button', { name: 'Add 2 to shelf' }).waitFor();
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
await offline.getByRole('heading', { name: 'Your shelf is empty' }).waitFor();

await browser.close();
server.close();
console.log('smoke test passed');
