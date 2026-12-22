// Checks the deployed site: it loads, works offline, reaches AniList and gets to Google's sign-in page.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';

const [url, shots = 'shots'] = process.argv.slice(2);
await mkdir(shots, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['Pixel 7'], colorScheme: 'dark' });
await context.addInitScript(() => {
  globalThis.__violations = [];
  addEventListener('securitypolicyviolation', e => globalThis.__violations.push(`${e.violatedDirective} ${e.blockedURI}`));
});
const page = await context.newPage();
page.setDefaultTimeout(45000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
// Google's sign-in script sometimes tries to send its own log request, which the app rightly blocks.
const violations = async () => (await page.evaluate(() => globalThis.__violations)).filter(v => !v.includes('apis.google.com/js/gen_204'));

await page.goto(url);
await page.getByRole('heading', { name: 'Start your shelf' }).waitFor();
await page.evaluate(() => navigator.serviceWorker.ready);
await page.screenshot({ path: join(shots, 'live-1-start.png') });

// The real anime database, with real posters.
await page.locator('.nav').getByRole('button', { name: 'Search', exact: true }).click();
await page.locator('#q').fill('frieren');
await page.locator('#online .result').first().waitFor();
await page.waitForFunction(() => [...document.querySelectorAll('#online .poster img')].slice(0, 4).every(i => i.complete && i.naturalWidth));
await page.screenshot({ path: join(shots, 'live-2-search.png') });
assert.deepEqual(await violations(), []);
await page.goBack();

// Sign-in as far as it goes without an account: Google's own page.
await page.locator('.nav').getByRole('button', { name: 'More', exact: true }).click();
await page.getByRole('button', { name: /Sync across phones/ }).click();
await page.waitForFunction(() => document.querySelector('#panel .btn.primary')?.disabled === false);
const [popup] = await Promise.all([page.waitForEvent('popup'), page.locator('#panel').getByRole('button', { name: 'Sign in with Google', exact: true }).click()]);
await popup.waitForURL(/accounts\.google\.com/);
await popup.close();
assert.deepEqual(await violations(), []);
assert.deepEqual(errors, []);

// Opens with no network at all.
await context.setOffline(true);
await page.reload();
await page.getByRole('heading', { name: 'Start your shelf' }).waitFor();
await browser.close();
console.log('live check passed');
