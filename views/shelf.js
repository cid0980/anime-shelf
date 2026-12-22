// The home screen: tabs by status, a list or a wall of posters, with headings.
import { h, $, icon, poster, details, iconButton, openSheet, closeSheet, enter } from '../ui/dom.js';
import { prefs, setPref } from '../ui/prefs.js';
import { sorted, sectionOf, needsCheck, SORTS, STATUS } from '../lib/shelf.js';
import * as store from '../lib/store.js';
import * as posters from '../lib/posters.js';
import { openDetail } from './detail.js';
import { openImport } from './importer.js';
import { openSearch } from './search.js';
import { openSync, signedOut, syncStatus } from './sync.js';
import { joinSheet, waiting } from './join.js';

const TAB = { all: 'All', watched: 'Watched', watching: 'Watching', planned: 'Plan to watch', dropped: 'Dropped', check: 'Check posters' };
const inTab = (e, tab) => tab === 'all' || (tab === 'check' ? needsCheck(e) : e.status === tab);

export function row(e, { showStatus = true } = {}) {
  const grid = prefs.layout === 'grid', cover = poster(e, grid);
  if (grid && e.n) cover.append(h('em', { class: 'num' }, '#' + e.n)); // the number sits on the cover
  return h('li', { class: 'item', 'data-id': e.id },
    h('button', { class: 'row', onclick: ev => openFrom(ev.currentTarget, e.id) },
      cover,
      h('span', { class: 'text' },
        h('span', { class: 'title' }, e.title),
        h('span', { class: 'meta' }, details(e.match, [e.n && '#' + e.n]) || 'No details yet'),
        needsCheck(e) ? h('span', { class: 'warn' }, e.match ? 'Check poster' : 'No poster found') : null),
      h('span', { class: 'side' },
        e.score ? h('span', { class: 'score' }, icon('star'), String(e.score)) : null,
        showStatus && e.status !== 'watched' ? h('span', { class: 'tag ' + e.status }, e.status === 'planned' ? 'Planned' : STATUS[e.status]) : null)));
}

// The cover that was tapped grows into the one on the sheet.
function openFrom(row, id) {
  const from = row.querySelector('.poster');
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return openDetail(id);
  const root = document.documentElement, small = from.querySelector('img.in')?.src;
  let to = null;
  root.classList.add('morphing');
  from.style.viewTransitionName = 'cover';
  const change = document.startViewTransition(() => {
    from.style.viewTransitionName = '';
    openDetail(id);
    $('#sheet').classList.add('still');
    to = $('#panel .hero .poster');
    if (to) to.style.viewTransitionName = 'cover';
    if (to && small) to.style.background = `url("${small}") center/cover`; // until the sharp one has loaded
  });
  change.ready.catch(() => {});
  change.finished.finally(() => { root.classList.remove('morphing'); if (to) to.style.viewTransitionName = ''; });
}

function sortSheet() {
  openSheet('Order', Object.entries(SORTS).map(([key, text]) =>
    h('button', { class: 'line', 'aria-pressed': String(prefs.sort === key), onclick: () => { setPref('sort', key); enter($('#view-shelf')); renderShelf(); closeSheet(); scrollTo(0, 0); } },
      h('span', null, text), prefs.sort === key ? icon('check') : null)));
}

export function shelfActions() {
  return [
    iconButton('sort', 'Change the order', sortSheet),
    iconButton(prefs.layout === 'grid' ? 'rows' : 'grid', prefs.layout === 'grid' ? 'Show as a list' : 'Show as posters',
      () => { setPref('layout', prefs.layout === 'grid' ? 'list' : 'grid'); renderShelf(); document.dispatchEvent(new Event('actions')); }),
  ];
}

function finderLine() {
  const s = posters.status();
  if (prefs.postersPaused && s.waiting) {
    return h('div', { class: 'progress' }, h('span', null, `Posters paused, ${s.waiting} left`),
      h('button', { class: 'text-btn', onclick: () => { setPref('postersPaused', false); posters.start(); } }, 'Resume'));
  }
  if (s.running && s.total > 1) {
    return h('div', { class: 'progress' }, h('span', null, `Finding posters · ${s.done} of ${s.total}` + (s.minutes > 1 ? ` · about ${s.minutes} min` : '')),
      h('button', { class: 'text-btn', onclick: () => { setPref('postersPaused', true); posters.stop(); } }, 'Pause'),
      h('i', { style: `width:${Math.round((s.done / s.total) * 100)}%` }));
  }
  if (s.failed && s.waiting) {
    return h('div', { class: 'progress' }, h('span', null, `Couldn’t reach AniList, ${s.waiting} posters left`),
      h('button', { class: 'text-btn', onclick: () => posters.restart() }, 'Try again'));
  }
  return null;
}

export function renderProgress() {
  const box = $('#progress');
  if (box) box.replaceChildren(finderLine() || '');
}

// The search bar rests on the lower edge of her picture.
let askBlock = null;
const ask = () => askBlock ||= h('div', { class: 'ask' },
  h('button', { class: 'ask-bar', type: 'button', onclick: () => openSearch() }, icon('search'), h('span', null, 'Did I watch it?')));

// Rows are built once and reused. With hundreds of titles, building them all again on every change or
// tab switch made the phone stutter. An edited entry is a new object, so it gets a new row.
const rows = new WeakMap(), headings = new Map();
let shownAs = '', later = 0, pause = 0;

function rowFor(e, showStatus) {
  const key = prefs.layout + showStatus;
  let hit = rows.get(e);
  if (hit?.key !== key) rows.set(e, hit = { key, li: row(e, { showStatus }) });
  return hit.li;
}
const heading = (key, text) => headings.get(key) || headings.set(key, h('li', { class: 'section', 'aria-hidden': 'true' }, text)).get(key);

// Puts the list in this order, touching only what differs.
function arrange(ul, nodes) {
  nodes.forEach((node, i) => {
    const at = ul.children[i];
    if (at === node) return;
    if (at && at.dataset.id && at.dataset.id === node.dataset.id) at.replaceWith(node);
    else ul.insertBefore(node, at || null);
  });
  while (ul.children.length > nodes.length) ul.lastElementChild.remove();
}

// A first screenful at once and the rest in slices, so the list appears without a wait.
function fill(ul, makers, first) {
  cancelAnimationFrame(later);
  clearTimeout(pause);
  if (!first) return arrange(ul, makers.map(make => make()));
  let i = 0;
  const slice = n => {
    ul.append(...makers.slice(i, i += n).map(make => make()));
    if (i < makers.length) later = requestAnimationFrame(() => { pause = setTimeout(() => slice(80)); });
  };
  ul.replaceChildren();
  slice(30);
}

let parts = null;
function skeleton() {
  return parts ||= {
    chips: h('div', { class: 'chips', role: 'tablist' }), progress: h('div', { id: 'progress' }),
    notices: h('div', { class: 'notices' }), list: h('ul', { class: 'list' }),
  };
}

export function renderShelf() {
  const view = $('#view-shelf');
  if (!view || view.hidden) return;
  const list = store.all();
  // Synced before but nothing here: the list is online, so don't invite pasting it all again.
  if (!list.length && prefs.sync) {
    view.replaceChildren(h('section', { class: 'empty welcome' },
      h('img', { src: 'art/welcome.webp', alt: '', width: '496', height: '820' }),
      h('h2', null, 'Your list is saved online'),
      h('p', { role: 'status' }, signedOut()
        ? 'This phone is signed out. Sign in with the same Google account and your list comes back. No need to paste it again.'
        : `${syncStatus()}. It comes back here once the phone is connected, so there is no need to paste it again.`),
      h('button', { class: 'btn primary', onclick: () => openSync() }, signedOut() ? 'Sign in' : 'Open sync'),
      h('button', { class: 'text-btn muted', onclick: () => openSearch() }, 'Search and add')));
    return;
  }
  if (!list.length) {
    view.replaceChildren(h('section', { class: 'empty welcome' },
      h('img', { src: 'art/welcome.webp', alt: '', width: '496', height: '820' }),
      h('h2', null, 'Start your shelf'),
      h('p', null, 'Mahiru will keep track of what you watch.'),
      h('button', { class: 'btn primary', onclick: () => openImport() }, 'Paste your list'),
      h('button', { class: 'text-btn', onclick: () => openSearch() }, 'Search and add'),
      h('button', { class: 'text-btn muted', onclick: () => openSync() }, 'Already synced? Sign in')));
    return;
  }
  const counts = Object.fromEntries(Object.keys(TAB).map(t => [t, list.filter(e => inTab(e, t)).length]));
  if (!counts[prefs.filter]) setPref('filter', 'all');
  const { chips, progress, notices, list: ul } = skeleton();
  if (ul.parentNode !== view) view.replaceChildren(ask(), chips, progress, notices, ul);
  const scroll = chips.scrollLeft;
  chips.replaceChildren(...Object.entries(TAB).filter(([t]) => counts[t] || t === 'all').map(([t, text]) =>
    h('button', { class: 'chip', role: 'tab', 'aria-selected': String(prefs.filter === t), onclick: () => { setPref('filter', t); enter(view); renderShelf(); scrollTo(0, 0); } },
      text, h('small', null, String(counts[t])))));
  chips.scrollLeft = scroll;

  const makers = [];
  let section = null, count = 0;
  const shown = sorted(list.filter(x => inTab(x, prefs.filter)), prefs.sort);
  const showStatus = prefs.filter === 'all';
  for (const e of shown) {
    const next = shown.length > 20 ? sectionOf(e, prefs.sort) : null;
    if (next !== section) { section = next; const key = `${next}|${count++}`; makers.push(() => heading(key, next)); }
    makers.push(() => rowFor(e, showStatus));
  }
  const pick = prefs.filter === 'planned' && counts.planned > 1
    ? h('button', { class: 'text-btn pick', onclick: () => {
      const all = list.filter(e => e.status === 'planned');
      openDetail(all[Math.floor(Math.random() * all.length)].id);
    } }, icon('shuffle'), 'Pick one for me') : '';
  const split = waiting().length;
  const joinLine = split ? h('button', { class: 'notice join', type: 'button', onclick: joinSheet },
    h('span', null, `${split === 1 ? '1 anime is' : split + ' anime are'} saved in parts, such as separate seasons.`), h('b', null, 'Join')) : '';
  notices.replaceChildren(joinLine, pick);
  // Start again from the top only when a different list is asked for; otherwise change what differs.
  const as = [prefs.layout, prefs.filter, prefs.sort].join();
  ul.className = 'list ' + prefs.layout;
  fill(ul, makers, as !== shownAs || !ul.childElementCount);
  shownAs = as;
  renderProgress();
}
