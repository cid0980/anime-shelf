// Two phones sign in and share a list, through the sign-in window of the local Firebase emulator.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { URL_, serve, standIn } from './helpers.mjs';

const [site = '_site', shots = 'shots'] = process.argv.slice(2);
// Only this test copy of the page may talk to the emulator.
const server = await serve(site, (path, body) => path !== '/index.html' ? body : body.toString()
  .replace("connect-src 'self'", "connect-src 'self' http://localhost:9099 http://localhost:8080")
  .replace('frame-src ', 'frame-src http://localhost:9099 '));
await mkdir(shots, { recursive: true });
const browser = await chromium.launch();
const errors = [];

async function phone(name) {
  const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block', colorScheme: 'dark', reducedMotion: 'reduce' });
  await context.addInitScript(() => { globalThis.__emulators = { auth: 'http://localhost:9099', firestore: ['localhost', 8080] }; });
  await standIn(context);
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on('console', m => console.log(name, m.type(), m.text()));
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  await page.goto(URL_);
  return page;
}
const tab = (page, name) => page.locator('.nav').getByRole('button', { name, exact: true }).click();
const shot = (page, name) => page.screenshot({ path: join(shots, name + '.png'), animations: 'disabled' });
const close = async page => {
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('#sheet').waitFor({ state: 'hidden' });
};
const items = page => page.locator('#view-shelf .item');
const openSheet = async page => {
  await tab(page, 'More');
  await page.getByRole('button', { name: /Sync across phones/ }).click();
};
async function signInWindow(page) {
  await page.waitForFunction(() => document.querySelector('#panel .btn.primary')?.disabled === false);
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Sign in with Google', exact: true }).click()]);
  popup.setDefaultTimeout(30000);
  popup.on('console', m => console.log('window', m.type(), m.text()));
  // Its buttons do nothing until the emulator's own script has run.
  await popup.waitForURL(/emulator\/auth/, { waitUntil: 'load' });
  return popup;
}

// First phone: paste a list, then sign in.
const a = await phone('A');
await a.getByRole('button', { name: 'Paste your list' }).click();
await a.locator('textarea.paste').fill('1) Cowboy Bebop\n2) Monster\n3) Mushishi');
await a.getByRole('button', { name: 'Add 3 to shelf' }).click();
await a.locator('#sheet').waitFor({ state: 'hidden' });
await a.waitForFunction(() => document.querySelectorAll('#view-shelf .poster img').length === 3);
await openSheet(a);
await shot(a, 'sync-1-sign-in');
let popup = await signInWindow(a);
const autofill = popup.getByRole('button', { name: /auto-generate/i });
for (let tries = 0; !(await autofill.isVisible()); tries++) {
  assert.ok(tries < 20, 'the emulator sign-in window did not respond');
  await popup.getByText('Add new account').click();
  await popup.waitForTimeout(1000);
}
await autofill.click();
await popup.getByRole('button', { name: /sign in with/i }).click();
const panel = page => page.locator('#panel');
await panel(a).getByText(/^Signed in as/).waitFor();
await panel(a).getByText(/^Synced at/).waitFor();
await shot(a, 'sync-2-signed-in');
const email = (await panel(a).getByText(/^Signed in as/).textContent()).replace('Signed in as ', '');
await close(a);

// Second phone: empty, signs in to the same account and gets the list.
const b = await phone('B');
await b.getByRole('button', { name: 'Already synced? Sign in' }).click();
popup = await signInWindow(b);
await popup.getByText(email).click();
await panel(b).getByText(/^Synced at/).waitFor();
await close(b);
await b.waitForFunction(() => document.querySelectorAll('#view-shelf .item').length === 3 && document.querySelectorAll('#view-shelf .poster img').length === 3);
assert.match(await items(b).first().textContent(), /Mushishi.*#3/);
await shot(b, 'sync-3-second-phone');

// A score given on the second phone reaches the first without being asked.
await items(b).filter({ hasText: 'Monster' }).getByRole('button').click();
await b.locator('.scores').getByRole('button', { name: '8', exact: true }).click();
await close(b);
await b.waitForTimeout(7000);
await openSheet(a);
await a.getByRole('button', { name: 'Sync now' }).click();
await close(a);
await tab(a, 'Shelf');
await items(a).filter({ hasText: 'Monster' }).locator('.score', { hasText: '8' }).waitFor();

// A removal on the first phone reaches the second when it is next opened.
await items(a).filter({ hasText: 'Mushishi' }).getByRole('button').click();
await a.getByRole('button', { name: 'Remove', exact: true }).click();
await a.waitForTimeout(7000);
await b.reload();
await b.waitForFunction(() => document.querySelectorAll('#view-shelf .item').length === 2);

// Signing out leaves the list on the phone.
await openSheet(b);
await b.getByRole('button', { name: 'Sign out' }).click();
await panel(b).getByRole('button', { name: 'Sign in with Google', exact: true }).waitFor();
await close(b);
await tab(b, 'Shelf');
assert.equal(await items(b).count(), 2);

assert.deepEqual(errors, []);
await browser.close();
server.close();
console.log('sync browser test passed');
