// Starts the app and moves between its screens.
import { $, h, icon, pushLayer, popLayer, toast, closeSheet, isSheetOpen, enter, whenFree } from './ui/dom.js';
import { prefs, setPref } from './ui/prefs.js';
import * as store from './lib/store.js';
import * as keep from './lib/keep.js';
import * as posters from './lib/posters.js';
import * as stories from './lib/stories.js';
import { newSeasons } from './lib/shelf.js';
import { renderShelf, renderProgress, shelfActions } from './views/shelf.js';
import { openSearch, setupSearch, refreshSearch } from './views/search.js';
import { renderSeasons, seasonsChanged } from './views/seasons.js';
import { openChat, setupChat, refreshChat, keepChat } from './views/chat.js';
import { greeting } from './lib/assistant.js';
import { renderMore } from './views/more.js';
import { openImport } from './views/importer.js';
import { joinSheet, waiting as inParts } from './views/join.js';
import { startSync, onSyncChange } from './views/sync.js';

window.started = true; // boot.js offers a repair when this is never reached

const VIEWS = ['shelf', 'seasons', 'more'];
const ORDER = ['shelf', 'seasons', 'more']; // as on the bar, for the direction of the slide
const TITLES = { shelf: 'Anime Shelf', seasons: 'New seasons', more: 'More' };
let tab = 'shelf';
let ready = false; // the list has been read from the phone. Until then it must not look empty.

function applyTheme() {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  barColour();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
document.addEventListener('theme', applyTheme);

function header() {
  $('#title').textContent = TITLES[tab];
  const watched = store.all().filter(e => e.status === 'watched').length;
  const home = tab === 'shelf' && store.all().length > 0; // her picture fills the top of the list
  document.body.classList.toggle('home', home);
  $('#sub').replaceChildren(...(home ? [h('span', null, greeting()), h('i', null, ' · '), h('b', null, String(watched)), h('span', null, ' watched')] : []));
  $('#actions').replaceChildren(...(home ? shelfActions() : []));
  barColour();
}
// The status bar takes the colour of the top of the page.
function barColour() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const home = document.body.classList.contains('home');
  $('meta[name="theme-color"]').content = dark ? (home ? '#17120c' : '#3b2c19') : home ? '#fffaf1' : '#fbe3b4';
}

function render() {
  header();
  if (!ready) return;
  if (tab === 'shelf') renderShelf();
  if (tab === 'more') renderMore();
  if (tab === 'seasons') seasonsChanged();
}
let frame = 0;
const redraw = () => { render(); refreshSearch(); refreshChat(); seasonsDot(); };
const renderSoon = () => { frame ||= requestAnimationFrame(() => { frame = 0; whenFree(redraw); }); };
// New entries get their seasons and films looked up a little later, also while a long list is still being matched.
let soon = 0;
const learnSoon = () => { soon ||= setTimeout(() => { soon = 0; stories.start(); }, 4000); };

// A dot on Seasons: something is out that hasn't been looked at there yet.
async function seasonsDot() {
  const hidden = new Set((await store.getMeta('hiddenSeasons')) || []);
  const out = newSeasons(store.all(), hidden).filter(x => x.part.s !== 'NOT_YET_RELEASED').map(x => x.part.id);
  if (tab === 'seasons') setPref('seenSeasons', out);
  const seen = new Set(prefs.seenSeasons);
  $('.nav [data-tab="seasons"]').classList.toggle('new', out.some(id => !seen.has(id)));
}

// When matching has finished, parts saved apart are brought up: once for each, without waiting to be found.
function offerJoin() {
  const found = posters.status();
  if (found.running || found.waiting || isSheetOpen() || document.body.matches('.searching, .chatting') || document.visibilityState !== 'visible') return;
  const groups = inParts().map(g => g.map(e => e.id).sort().join('|'));
  if (groups.every(k => prefs.askedJoin?.includes(k))) return;
  setPref('askedJoin', groups);
  joinSheet();
}

let left = null; // where the shelf was when another tab was opened, and how it was arranged
const arranged = () => [prefs.layout, prefs.filter, prefs.sort].join();

function show(next) {
  document.documentElement.dataset.dir = ORDER.indexOf(next) < ORDER.indexOf(tab) ? 'back' : 'ahead';
  if (tab === 'shelf' && next !== 'shelf') left = { at: scrollY, as: arranged() };
  tab = next;
  const paint = () => {
    for (const v of VIEWS) $('#view-' + v).hidden = v !== tab;
    for (const x of document.querySelectorAll('.nav button')) x.toggleAttribute('aria-current', x.dataset.tab === tab);
    enter($('#view-' + tab));
    render();
    if (tab === 'seasons' && ready) renderSeasons();
    if (ready) seasonsDot();
    scrollTo(0, 0);
    if (next === 'shelf' && left?.as === arranged()) scrollBack(left.at);
  };
  if (document.startViewTransition) document.startViewTransition(paint).ready.catch(() => {}); // skipped transitions are fine
  else paint();
}

function go(next) {
  if (!ready && (next === 'search' || next === 'mahiru')) return toast('Your list is still opening.');
  if (next === 'search') return openSearch();
  if (next === 'mahiru') return openChat();
  if (next === tab) return scrollTo({ top: 0, behavior: 'smooth' });
  if (next === 'shelf') return popLayer(); // Back from any other tab lands on the shelf
  if (tab === 'shelf') pushLayer(() => show('shelf'));
  show(next);
}

// "Share" from Keep or a browser opens the app with the text: a list is offered for import, a name is searched.
// A browser sends a page's address as the text, so its name is in the title: "Frieren (…) · AniList".
const LINK = /https?:\/\/\S+/g;
const SITE = /\s+[·|–—-]\s+(anilist|myanimelist|crunchyroll|wikipedia|imdb|youtube|netflix|anime-planet)\b.*$/i;
function takeShared() {
  const params = new URLSearchParams(location.search);
  if (!params.size) return;
  const sent = (params.get('text') || '').replace(LINK, ' ').replace(/[^\S\n]+/g, ' ').trim();
  const text = sent || (params.get('title') || '').replace(SITE, '').replace(/^watch\s+|\s*\([^()]*\)/gi, '').trim();
  const linked = (params.get('text') || '').match(LINK);
  history.replaceState(null, '', location.pathname);
  if (params.has('ask')) openChat(text);
  else if (text.includes('\n')) openImport(text);
  else if (params.has('add') || text) openSearch(text);
  else if (linked) { openSearch(); toast('That link came without a name. Type it here.'); }
}

// Kept for More, so that a screenshot tells what happened.
async function noteCleared({ fresh, restored }) {
  if (restored) toast(fresh ? 'Your phone had cleared the app’s storage. The list is back from the spare copy.' : `${restored} changes the phone had lost are back from the spare copy.`);
  const persisted = await navigator.storage?.persisted?.().catch(() => null);
  const { quota, usage } = await navigator.storage?.estimate?.().catch(() => ({})) || {};
  keep.note({ fresh, restored, persisted, free: quota ? Math.round((quota - usage) / 1e8) / 10 : null });
  renderMore();
}

// What the shelf says while the list can't be shown yet.
function waiting(text, retry) {
  $('#view-shelf').replaceChildren(h('div', { class: 'opening', role: 'status' }, h('p', { class: 'note' }, text),
    retry ? h('button', { class: 'btn primary wide', onclick: () => location.reload() }, 'Try again') : ''));
}

// A new version takes over by itself: at once if the app was only just opened or returned to, otherwise
// the next time it is put away. Never while something being typed or pasted would be lost.
function keepUpToDate() {
  const sw = navigator.serviceWorker;
  let had = !!sw.controller, ready = false, reloading = false, shownAt = Date.now();
  const busy = () => isSheetOpen() || document.body.matches('.searching, .chatting') ||
    [...document.querySelectorAll('textarea, input:not([type=file])')].some(x => x.value.trim() && x.offsetParent);
  const restart = () => {
    reloading = true;
    sessionStorage.setItem('at', String(tab === 'shelf' ? scrollY : 0));
    keepChat();
    location.reload();
  };
  const apply = () => { if (ready && !reloading && !busy()) restart(); };
  sw.addEventListener('controllerchange', () => {
    if (!had) { had = true; return; } // the first install
    ready = true;
    if (document.visibilityState === 'hidden' || Date.now() - shownAt < 10000) apply();
    if (!reloading) toast('A new version is ready.', restart, 'Restart');
  });
  sw.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
    // Android keeps the app alive for days, so look again each time it comes back to the screen.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') return apply();
      shownAt = Date.now();
      reg.update().catch(() => {});
    });
  }).catch(() => {});
}

// After restarting itself for a new version, the list is where it was left.
function backToPlace() {
  const at = Number(sessionStorage.getItem('at'));
  sessionStorage.removeItem('at');
  scrollBack(at);
}
function scrollBack(at) {
  let frames = 90; // the rows arrive in slices
  const go = () => {
    if (document.documentElement.scrollHeight >= at + innerHeight || !frames--) scrollTo(0, at);
    else requestAnimationFrame(go);
  };
  if (at > 0) go();
}

// A few sakura petals fall past her window.
function petals() {
  const at = [[48, 7, 0], [57, 9, 2.6], [66, 6.5, 1.1], [75, 8, 4.4], [84, 10, 3.2], [62, 11, 6]];
  $('header.top').append(h('div', { class: 'petals', 'aria-hidden': 'true' },
    at.map(([x, time, delay]) => h('i', { style: `--x:${x}%;--t:${time}s;--d:${delay}s` }))));
}

async function start() {
  applyTheme();
  petals();
  for (const b of document.querySelectorAll('.nav button')) {
    b.prepend(b.dataset.tab === 'mahiru' ? h('img', { class: 'face', src: 'art/face.webp', alt: '' }) : icon(b.dataset.tab));
    b.addEventListener('click', () => go(b.dataset.tab));
  }
  $('#backdrop').addEventListener('click', closeSheet);
  addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { if (isSheetOpen()) closeSheet(); else if (history.state?.depth) popLayer(); }
    if (ev.key === '/' && !/input|textarea/i.test(document.activeElement?.tagName)) { ev.preventDefault(); openSearch(); }
  });
  setupSearch();
  setupChat();
  enter($('#view-shelf'));
  store.onChange((ids, info) => {
    if (info.from === 'error') toast('Saving failed. Free some space on the phone and try again.');
    renderSoon();
    learnSoon();
  });
  // The spare copy shows at once: a busy or nearly full phone can take long to open its database.
  ready = store.preview();
  if (ready) render();
  else waiting('Opening your list…');
  const slow = setTimeout(() => { if (!ready) waiting('Your list is taking long to open. If Anime Shelf is also open somewhere else, such as a Chrome tab, close that. Then try again.', true); }, 8000);
  let opened;
  try {
    opened = await store.init();
  } catch (err) {
    clearTimeout(slow);
    if (ready) toast('Your list is shown from the spare copy. Close the app and open it again.');
    else waiting(`Your list couldn’t be opened (${err?.name || err}). It has not been deleted. Try again, or restart the phone.`, true);
    return;
  }
  clearTimeout(slow);
  ready = true;
  if (opened.restored || (opened.fresh && prefs.sync)) noteCleared(opened);
  posters.onProgress(() => whenFree(renderProgress));
  posters.onDone((total, missing) => {
    toast(missing ? `Posters done. ${missing} not found, listed under Check posters.` : 'All posters found');
    learnSoon();
  });
  stories.onProgress(s => {
    whenFree(seasonsChanged);
    if (!s.running) { seasonsDot(); offerJoin(); }
  });
  document.addEventListener('actions', render);
  const synced = () => {
    renderMore();
    if (!store.all().length) renderShelf(); // it may be coming back from the online copy
  };
  onSyncChange(() => whenFree(synced));
  startSync();
  render();
  backToPlace();
  seasonsDot();
  takeShared();
  navigator.storage?.persist?.().catch(() => {});
  if (!prefs.postersPaused) posters.start();
  learnSoon();
  if ('serviceWorker' in navigator) keepUpToDate();
}
start();
