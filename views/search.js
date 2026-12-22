// One box for both questions: "have I watched it?" (instantly, from the shelf) and "add it" (from AniList).
import { h, $, icon, poster, details, iconButton, pushLayer, popLayer, openSheet, closeSheet, toast, tick } from '../ui/dom.js';
import { search } from '../lib/anilist.js';
import { plain, slim } from '../lib/parse.js';
import { findOnShelf, baseTitle, STATUS } from '../lib/shelf.js';
import * as store from '../lib/store.js';
import * as posters from '../lib/posters.js';
import { openDetail } from './detail.js';

let open = false, controller = null, timer = 0, online = null;
const cache = new Map();
const input = () => $('#q');
const query = () => input().value.replace(/\s+/g, ' ').trim();

export function addEntry(title, status, match = null) {
  const e = store.make({ title, n: status === 'watched' ? store.nextNumber() : null, status, match, tried: !!match });
  store.put(e);
  tick();
  toast(status === 'watched' ? `Added as #${e.n}` : status === 'planned' ? 'Added to plan to watch' : `Added as ${STATUS[status].toLowerCase()}`, () => store.remove(e.id));
  if (!match) posters.start();
  return e;
}

/** Entry on the shelf that a search result stands for, if any. */
export function onShelf(media) {
  const m = slim(media);
  const names = [m.en, m.ro].filter(Boolean).map(baseTitle).filter(Boolean);
  // Entries still without a sure poster are compared by name, so a half-finished import doesn't invite duplicates.
  return store.findMedia(m.id) || store.all().find(e => !e.match?.sure && names.includes(baseTitle(e.title))) || null;
}

/** A closer look at a search result, with every way of adding it. */
export function openPreview(media) {
  const have = onShelf(media);
  if (have) return openDetail(have.id);
  const m = slim(media), name = m.en || m.ro;
  openSheet('Add', [
    h('div', { class: 'hero' }, poster({ title: name, match: m }, true), h('div', { class: 'text' },
      h('p', { class: 'name' }, name),
      h('p', { class: 'meta' }, details(m)),
      m.ro && m.ro !== name ? h('p', { class: 'meta' }, m.ro) : null,
      m.genres.length ? h('p', { class: 'meta' }, m.genres.join(', ')) : null)),
    h('p', { class: 'label' }, 'Add as'),
    h('div', { class: 'seg' }, ['watched', 'watching', 'planned', 'dropped'].map(s =>
      h('button', { type: 'button', onclick: () => { addEntry(name, s, { ...m, sure: true }); closeSheet(); } }, s === 'planned' ? 'Planned' : STATUS[s]))),
    h('div', { class: 'links' }, h('a', { class: 'text-btn', href: 'https://anilist.co/anime/' + encodeURIComponent(m.id), target: '_blank', rel: 'noopener' }, 'Open on AniList')),
  ]);
}

const statusLine = e => details(e.match, [e.n && '#' + e.n, STATUS[e.status]]);

function shelfRow(e) {
  return h('button', { class: 'row', onclick: () => openDetail(e.id) },
    poster(e), h('span', { class: 'text' }, h('span', { class: 'title' }, e.title), h('span', { class: 'meta' }, statusLine(e))),
    h('span', { class: 'side chevron' }, icon('chevron')));
}

export function mediaRow(media, extraLine, onOpen = () => openPreview(media)) {
  const m = slim(media), name = m.en || m.ro;
  const side = h('span', { class: 'side actions' });
  const fill = () => {
    const have = onShelf(media);
    side.replaceChildren(...(have
      ? [h('button', { class: 'have', 'aria-label': `On your shelf: ${have.title}`, onclick: () => openDetail(have.id) }, icon('check'), have.n ? '#' + have.n : have.status === 'planned' ? 'Planned' : STATUS[have.status])]
      : [iconButton('bookmark', `Plan to watch ${name}`, () => { addEntry(name, 'planned', { ...m, sure: true }); fill(); }),
        iconButton('plus', `Add ${name} as watched`, () => { addEntry(name, 'watched', { ...m, sure: true }); fill(); }, 'add')]));
  };
  fill();
  return h('div', { class: 'row result', 'data-media': m.id },
    h('button', { class: 'open', onclick: onOpen },
      poster({ title: name, match: m }),
      h('span', { class: 'text' },
        h('span', { class: 'title' }, name),
        h('span', { class: 'meta' }, details(m)),
        extraLine || (m.ro && m.ro !== name ? h('span', { class: 'meta one' }, m.ro) : null))),
    side);
}

// She answers with her face: yes, not yet, or not quite. One picture of each, reused while typing.
const faces = {};
const face = name => faces[name] ||= h('img', { src: `art/${name}.webp`, alt: '' });
const verdict = (name, lead, text, more) => h('div', { class: 'verdict ' + name }, face(name),
  h('div', null, h('span', { class: 'lead' }, lead), h('strong', null, text), more ? h('small', null, more) : null));

function renderLocal() {
  const q = query(), box = $('#local');
  if (!q) {
    const recent = [...store.all()].sort((a, b) => b.added - a.added || (b.n || 0) - (a.n || 0)).slice(0, 6);
    box.replaceChildren(h('p', { class: 'note' }, 'Type a name to see if you’ve watched it, or to add it.'),
      recent.length ? h('h3', null, 'Added last') : '', ...recent.map(shelfRow));
    return;
  }
  const { hits, close } = findOnShelf(q, store.all());
  if (!hits.length) {
    box.replaceChildren(verdict('no', 'Not yet', 'Not on your shelf', 'You can add it below.'));
  } else {
    const watched = !close && hits.find(e => e.status === 'watched');
    box.replaceChildren(
      watched ? verdict('yes', 'Yes!', 'You’ve watched this', [watched.n && '#' + watched.n, watched.score && `you gave it ${watched.score}`].filter(Boolean).join(' · '))
        : close ? verdict('maybe', 'Hmm…', 'No exact match. Closest on your shelf:')
          : verdict('maybe', 'Not quite', 'On your shelf, not marked watched', STATUS[hits[0].status]),
      ...hits.slice(0, 8).map(shelfRow),
      hits.length > 8 ? h('p', { class: 'note' }, `and ${hits.length - 8} more`) : '');
  }
}

function renderOnline() {
  const q = query(), box = $('#online');
  if (q.length < 2) return box.replaceChildren();
  const manual = h('button', { class: 'text-btn manual', onclick: ev => { addEntry(q, 'watched'); ev.currentTarget.remove(); renderLocal(); } }, `Add “${q}” as typed`);
  if (!online || online.q !== q) return box.replaceChildren(h('h3', null, 'Online'), h('p', { class: 'note' }, 'Searching…'));
  box.replaceChildren(h('h3', null, 'Online'),
    online.error ? h('p', { class: 'note' }, online.error) : online.media.length ? '' : h('p', { class: 'note' }, 'No anime found by that name.'),
    ...(online.media || []).map(m => mediaRow(m)),
    store.findTitle(q) ? '' : manual);
}

async function fetchOnline() {
  const q = query();
  if (q.length < 2) return;
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  try {
    let media = cache.get(q.toLowerCase());
    if (!media) {
      media = await search(plain(q), { signal });
      if (!media.length && q.includes(' ')) media = await search(plain(q.slice(0, q.lastIndexOf(' '))), { signal });
      cache.set(q.toLowerCase(), media);
    }
    online = { q, media };
  } catch (err) {
    if (err.name === 'AbortError') return;
    online = { q, media: [], error: navigator.onLine ? 'AniList didn’t answer. Try again in a minute.' : 'You’re offline: your shelf still searches, new posters can’t load.' };
  }
  if (!signal.aborted && open) renderOnline();
}

function changed() {
  clearTimeout(timer);
  $('#clearBtn').hidden = !input().value;
  renderLocal();
  renderOnline();
  timer = setTimeout(fetchOnline, 400);
}

function hide() {
  open = false;
  clearTimeout(timer);
  controller?.abort();
  $('#searchView').hidden = true;
  document.body.classList.remove('searching');
}

export function openSearch(value = '') {
  const view = $('#searchView');
  input().value = value;
  if (!open) {
    open = true;
    view.hidden = false;
    document.body.classList.add('searching');
    pushLayer(hide);
  }
  input().focus();
  changed();
}

export function refreshSearch() {
  if (!open) return;
  const top = $('.search-body').scrollTop;
  renderLocal();
  for (const row of $('#online').querySelectorAll('.result')) {
    const media = online?.media.find(m => String(m.id) === row.dataset.media);
    if (media) row.replaceWith(mediaRow(media));
  }
  $('.search-body').scrollTop = top;
}

export function setupSearch() {
  $('#searchView .bar').prepend(iconButton('back', 'Back', popLayer));
  const clear = iconButton('close', 'Clear', () => { input().value = ''; input().focus(); changed(); });
  clear.id = 'clearBtn';
  $('#searchView .bar').append(clear);
  input().addEventListener('input', changed);
  input().addEventListener('keydown', ev => { if (ev.key === 'Enter') { clearTimeout(timer); fetchOnline(); input().blur(); } });
}
