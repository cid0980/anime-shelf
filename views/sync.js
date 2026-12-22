// Signing in and keeping the online copy up to date. The Firebase code loads only when asked for.
import { h, openSheet, toast } from '../ui/dom.js';
import { prefs, setPref } from '../ui/prefs.js';
import * as store from '../lib/store.js';
import * as posters from '../lib/posters.js';
import { syncOnce } from '../lib/sync.js';

let cloud = null, loading = null, user = null, answered = false; // answered: sign-in has been checked
let state = 'idle', at = 0, timer = 0, running = false, again = false;
const listeners = new Set();
const changed = () => listeners.forEach(fn => fn());
export const onSyncChange = fn => listeners.add(fn);

function load() {
  loading ||= import('../vendor/cloud.js').then(m => {
    cloud = m.connect(globalThis.__emulators);
    cloud.onUser(u => {
      user = u;
      answered = true;
      if (u) { setPref('sync', true); run(); }
      changed();
    });
    return cloud;
  }).catch(err => { loading = null; throw err; });
  return loading;
}

function wait(delay) { if (user) timer ||= setTimeout(() => run(), delay); }

// `full` compares everything, so that nothing can stay missing on one side. Also done once a day.
async function run(full) {
  clearTimeout(timer);
  timer = 0;
  if (!user) return;
  if (running) { again = true; return; }
  if (!navigator.onLine) { state = 'offline'; return changed(); }
  running = true;
  let behind = false;
  state = 'syncing';
  changed();
  try {
    const { uid } = user;
    const saved = await store.getMeta('sync');
    const from = saved?.uid === uid ? saved : { uid, cursor: null };
    const whole = full === true || !from.checked || Date.now() - from.checked > 864e5;
    const remote = cloud.remote(uid);
    const result = await syncOnce(store, remote, from, s => store.setMeta('sync', whole ? { ...s, checked: Date.now() } : s), whole);
    // A phone has been seen to lose entries it had. If more are online than here, read them all again.
    behind = !whole && await remote.count() > store.everything().length;
    if (result.received) store.tidyNumbers(); // entries from elsewhere must not leave two with one number
    state = 'idle';
    at = Date.now();
    if (result.received && !prefs.postersPaused) posters.start();
  } catch (err) {
    console.warn('Sync failed', err);
    state = err.code === 'permission-denied' ? 'refused' : 'failed';
    wait(60000);
  }
  running = false;
  changed();
  if (behind) return run(true);
  if (again) { again = false; wait(4000); }
}

async function checkAll() {
  await run(true);
  if (state === 'idle') toast(`Checked. ${store.all().length} anime here and online.`);
}

/** Sign-in was checked, and this phone is not signed in although it syncs. */
export const signedOut = () => prefs.sync && answered && !user;

export function syncStatus() {
  if (!user) {
    if (!prefs.sync) return 'Sign in with Google to keep a copy online';
    return answered ? 'Signed out on this phone. Tap to sign in again' : 'Connecting…';
  }
  if (state === 'syncing') return 'Syncing…';
  if (state === 'offline') return 'Offline. Changes sync when you’re back';
  if (state === 'failed') return 'Couldn’t sync. It will try again';
  if (state === 'refused') return 'The database refused the request';
  return at ? `Synced at ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Signed in';
}

export function openSync() {
  const body = h('div');
  let error = '';
  async function signIn() {
    error = '';
    try {
      await cloud.signIn(); // the first thing after the tap, or the browser blocks the window
    } catch (err) {
      if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(err.code)) return;
      error = err.code === 'auth/popup-blocked' ? 'The browser blocked the sign-in window. Allow pop-ups and tap again.'
        : err.code === 'auth/network-request-failed' ? 'No internet. Try again when you’re online.'
        : `Sign-in didn’t work (${err.code || err.message}).`;
      draw();
    }
  }
  async function leave() {
    await cloud.signOut();
    setPref('sync', false);
    state = 'idle';
    at = 0;
    changed();
    toast('Signed out. Your list stays on this phone.');
  }
  function draw() {
    body.replaceChildren(...(user ? [
      h('p', null, `Signed in as ${user.email || 'your Google account'}`),
      h('p', { class: 'note', role: 'status' }, syncStatus()),
      h('div', { class: 'links' },
        h('button', { class: 'text-btn', onclick: checkAll }, 'Sync now'),
        h('button', { class: 'text-btn danger', onclick: leave }, 'Sign out')),
    ] : [
      h('p', { class: 'note' }, 'Keeps a private copy online, so the same list shows on any phone you sign in on. Searching still works offline.'),
      h('button', { class: 'btn primary wide', disabled: !cloud, onclick: signIn }, 'Sign in with Google'),
      error ? h('p', { class: 'note error', role: 'alert' }, error) : '',
      h('p', { class: 'note small' }, 'Only the account you sign in with can read your list.'),
    ]));
  }
  listeners.add(draw);
  openSheet('Sync across phones', [body], { onClose: () => listeners.delete(draw) });
  draw();
  if (!cloud) load().then(draw, () => { error = 'Couldn’t load sign-in. Check your internet and open this again.'; draw(); });
}

export function startSync() {
  store.onChange((ids, info) => { if (info.from === 'local') wait(4000); });
  addEventListener('online', () => run());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (timer) run(); }
    else if (Date.now() - at > 60000) run();
  });
  if (prefs.sync) load().catch(() => {});
}
