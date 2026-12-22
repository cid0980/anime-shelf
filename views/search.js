// One box for both questions: "have I watched it?" (instantly, from the shelf) and "add it" (from AniList).
import { searchLoosely } from '../lib/finder.js';
import { h, $, icon, poster, details, iconButton, pushLayer, popLayer, openSheet, closeSheet, toast, tick } from '../ui/dom.js';
import { search } from '../lib/anilist.js';
import { group, ownerOf, part, SERIES } from '../lib/franchise.js';
import { slim, normalize, pickMatch, writtenAs } from '../lib/parse.js';
import { findOnShelf, baseTitle, spelledOut, STATUS } from '../lib/shelf.js';
import { sameName } from '../lib/assistant.js';
import * as store from '../lib/store.js';
import * as posters from '../lib/posters.js';
import { openDetail } from './detail.js';

let open = false, controller = null, timer = 0, online = null;
const cache = new Map();
const input = () => $('#q');
const query = () => input().value.replace(/\s+/g, ' ').trim();

export function addEntry(title, status, match = null, parts = null) {
  const owner = match && ownerOf(match.id, store.all());
  if (owner) return addPart(owner, match.id, status);
  const e = store.make({ title, n: status === 'watched' ? store.nextNumber() : null, status, match, tried: !!match });
  if (parts?.length > 1) e.parts = parts;
  store.put(e);
  tick();
  toast(status === 'watched' ? `Added as #${e.n}` : status === 'planned' ? 'Added to plan to watch' : `Added as ${STATUS[status].toLowerCase()}`, () => store.remove(e.id));
  if (!match) posters.start();
  return e;
}

/** Another season or film of something already on the shelf: it joins that entry, with no new number. */
export function addPart(owner, id, status = 'watched') {
  const before = store.get(owner.id);
  const next = { ...before };
  if (status === 'watched') {
    if (id !== before.match?.id) next.also = [...new Set([...(before.also || []), id])];
    if (before.status !== 'watched') Object.assign(next, { status: 'watched', n: before.n || store.nextNumber() });
  } else if (status === 'watching' && before.status !== 'watched') next.status = 'watching';
  const changed = next.status !== before.status || next.also?.length !== before.also?.length;
  if (changed) store.put(next);
  tick();
  toast(changed ? `Counted under ${before.title}` : `${before.title} is already on your list`, changed ? () => store.put(before) : undefined);
  return changed ? next : before;
}

/** Entry on the shelf that a search result belongs to, if any. */
export function onShelf(media) {
  const m = slim(media);
  const list = store.all();
  const names = [m.en, m.ro].filter(Boolean).map(baseTitle).filter(Boolean);
  // Entries still without a sure poster are compared by name, so a half-finished import doesn't invite duplicates.
  return ownerOf(m.id, list) || list.find(e => !e.match?.sure && (names.includes(baseTitle(e.title)) || writtenAs(media, e.title))) || null;
}
const shelfEntryFor = members => members.map(onShelf).find(Boolean) || null;

/** A closer look at a search result, with every way of adding it. `members` are the parts of its story. */
export function openPreview(media, members = [media], add = null) {
  const have = shelfEntryFor(members);
  if (have) return openDetail(have.id);
  const m = slim(media), name = m.en || m.ro;
  add ||= status => addEntry(name, status, { ...m, sure: true }, members.map(part));
  const others = members.filter(x => x.id !== media.id).map(x => part(x));
  openSheet('Add', [
    h('div', { class: 'hero', style: m.big && `--art:url("${m.big}")` }, poster({ title: name, match: m }, true), h('div', { class: 'text' },
      h('p', { class: 'name' }, name),
      h('p', { class: 'meta' }, details(m)),
      m.ro && m.ro !== name ? h('p', { class: 'meta' }, m.ro) : null,
      m.genres.length ? h('p', { class: 'meta' }, m.genres.join(', ')) : null)),
    h('p', { class: 'label' }, 'Add as'),
    h('div', { class: 'seg' }, ['watched', 'watching', 'planned', 'dropped'].map(s =>
      h('button', { type: 'button', onclick: () => { add(s); closeSheet(); } }, s === 'planned' ? 'Planned' : STATUS[s]))),
    others.length ? h('p', { class: 'note' }, 'Counted as one anime with: ', others.slice(0, 6).map(p => p.t).join(', '), others.length > 6 ? ' and more.' : '.') : null,
    h('div', { class: 'links' }, h('a', { class: 'text-btn', href: 'https://anilist.co/anime/' + encodeURIComponent(m.id), target: '_blank', rel: 'noopener' }, 'Open on AniList')),
  ]);
}

const statusLine = e => details(e.match, [e.n && '#' + e.n, STATUS[e.status]]);

/** The part a search word found, when the entry's own name doesn't have it. */
function partFound(e, q) {
  const words = normalize(q).split(' ').filter(Boolean);
  const has = names => { const have = normalize(names.filter(Boolean).join(' ')).split(' '); return words.length > 0 && words.every(w => have.some(x => x.startsWith(w))); };
  return has([e.title, e.match?.en, e.match?.ro]) ? null : e.parts?.find(p => has([p.t, p.r])) || null;
}

export function shelfRow(e, q = '') {
  const found = q ? partFound(e, q) : null;
  return h('button', { class: 'row', onclick: () => openDetail(e.id) },
    poster(e), h('span', { class: 'text' }, h('span', { class: 'title' }, e.title), h('span', { class: 'meta' }, statusLine(e)),
      found ? h('span', { class: 'meta one' }, `Includes ${found.t}`) : null),
    h('span', { class: 'side chevron' }, icon('chevron')));
}

export function mediaRow(media, extraLine, onOpen, members = [media], shown = null) {
  const m = shown || slim(media), name = m.en || m.ro;
  const side = h('span', { class: 'side actions' });
  const add = status => { addEntry(name, status, { ...m, sure: true }, members.map(part)); fill(); };
  const fill = () => {
    const have = shelfEntryFor(members);
    side.replaceChildren(...(have
      ? [h('button', { class: 'have', 'aria-label': `On your shelf: ${have.title}`, onclick: () => openDetail(have.id) }, icon('check'), have.n ? '#' + have.n : have.status === 'planned' ? 'Planned' : STATUS[have.status])]
      : [iconButton('bookmark', `Plan to watch ${name}`, () => add('planned')),
        iconButton('plus', `Add ${name} as watched`, () => add('watched'), 'add')]));
  };
  fill();
  return h('div', { class: 'row result', 'data-media': media.id },
    h('button', { class: 'open', onclick: onOpen || (() => openPreview(media, members)) },
      poster({ title: name, match: m }),
      h('span', { class: 'text' },
        h('span', { class: 'title' }, name),
        h('span', { class: 'meta' }, details(m)),
        extraLine || (m.ro && m.ro !== name ? h('span', { class: 'meta one' }, m.ro) : null))),
    side);
}

/** One row for a whole story: its seasons and films are one anime. */
export function storyRow({ main, members }) {
  const count = test => members.filter(test).length;
  const series = count(x => SERIES.has(x.format)), films = count(x => x.format === 'MOVIE');
  const inside = [series > 1 && 'seasons', films && (series ? 'films' : films > 1 && 'films')].filter(Boolean);
  // On the shelf it goes by the name it has there: a search for season 3 may not bring season 1 along.
  const known = shelfEntryFor(members)?.match;
  return mediaRow(main, inside.length ? h('span', { class: 'meta one' }, `One anime with its ${inside.join(' and ')}`) : null, null, members, known?.sure ? known : null);
}

/** One row for one anime on the shelf, however many of its seasons the search brought back. */
function oneEach(stories) {
  const rows = new Map();
  for (const story of stories) {
    const key = shelfEntryFor(story.members)?.id || story;
    const row = rows.get(key);
    if (row) row.members.push(...story.members.filter(m => !row.members.some(x => x.id === m.id)));
    else rows.set(key, { ...story, members: [...story.members] });
  }
  return [...rows.values()];
}

// She answers with her face: yes, not yet, or not quite. One picture of each, reused while typing.
const faces = {};
const face = name => faces[name] ||= h('img', { src: `art/${name}.webp`, alt: '' });
const verdict = (name, lead, text, more) => h('div', { class: 'verdict ' + name }, face(name),
  h('div', null, h('span', { class: 'lead' }, lead), h('strong', null, text), more ? h('small', null, more) : null));

/** The list didn't know what was typed, but AniList does, and the list has it under a name of its own. */
function knownOnline(q) {
  const story = online?.q === q && online.stories?.[0];
  return story && story.members.some(m => sameName(q, m)) ? shelfEntryFor(story.members) : null;
}

function renderLocal() {
  const q = query(), box = $('#local');
  if (!q) {
    const recent = [...store.all()].sort((a, b) => b.added - a.added || (b.n || 0) - (a.n || 0)).slice(0, 6);
    box.replaceChildren(h('p', { class: 'note' }, 'Type a name to see if you’ve watched it, or to add it.'),
      recent.length ? h('h3', null, 'Added last') : '', ...recent.map(e => shelfRow(e)));
    return;
  }
  const { hits, best, close } = findOnShelf(q, store.all());
  const other = !hits.length || close ? knownOnline(q) : null;
  const number = q.match(/^#?(\d+)$/), top = number ? Math.max(0, ...store.all().map(e => e.n || 0)) : 0;
  if (other) {
    box.replaceChildren(other.status === 'watched' ? verdict('yes', 'Yes!', 'You’ve watched this', other.n && '#' + other.n)
      : verdict('maybe', 'Not quite', 'On your shelf, not marked watched', STATUS[other.status]), shelfRow(other));
  } else if (!hits.length) {
    box.replaceChildren(number && Number(number[1]) > top && top ? verdict('no', 'Not yet', `No number ${number[1]}`, `Your numbers go up to ${top}.`)
      : verdict('no', 'Not yet', 'Not on your shelf', 'You can add it below.'));
  } else {
    const watched = !close && best.find(e => e.status === 'watched');
    box.replaceChildren(
      watched ? verdict('yes', 'Yes!', 'You’ve watched this', [watched.n && '#' + watched.n, watched.score && `you gave it ${watched.score}`].filter(Boolean).join(' · '))
        : close ? verdict('maybe', 'Hmm…', 'No exact match. Closest on your shelf:')
          : verdict('maybe', 'Not quite', 'On your shelf, not marked watched', STATUS[hits[0].status]),
      ...hits.slice(0, 8).map(e => shelfRow(e, q)),
      hits.length > 8 ? h('p', { class: 'note' }, `and ${hits.length - 8} more`) : '');
  }
}

function renderOnline() {
  const q = query(), box = $('#online');
  if (q.length < 2) return box.replaceChildren();
  const manual = h('button', { class: 'text-btn manual', onclick: ev => { addEntry(q, 'watched'); ev.currentTarget.remove(); renderLocal(); } }, `Add “${q}” as typed`);
  if (!online || online.q !== q) return box.replaceChildren(h('h3', null, 'Online'), h('p', { class: 'note' }, 'Searching…'));
  const number = /^#?\d+$/.test(q);
  if (number && !online.stories.length && !online.error) return box.replaceChildren();
  // With AniList's answer and the list's own "Yes!" both there, adding the words as typed would only make a double.
  const { hits, close } = findOnShelf(q, store.all());
  const listed = !close && !!(online.stories.length || online.error) && hits.some(e => e.status === 'watched');
  box.replaceChildren(h('h3', null, 'Online'),
    online.error ? h('p', { class: 'note' }, online.error) : online.stories.length ? '' : h('p', { class: 'note' }, 'No anime found by that name.'),
    ...oneEach(online.stories || []).map(storyRow),
    // A number is a question about the list ("797"), not a name to add.
    store.findTitle(q) || number || listed ? '' : manual);
}

async function fetchOnline() {
  const q = query();
  if (q.length < 2) return;
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  try {
    let stories = cache.get(q.toLowerCase());
    if (!stories) {
      const name = spelledOut(q) || q;
      const media = await searchLoosely(name, { search, enough: found => found.length > 0, signal, related: true });
      // AniList's order, except that the one most likely meant comes first.
      const best = pickMatch(name, media)?.media.id;
      stories = group(media).sort((a, b) => b.members.some(m => m.id === best) - a.members.some(m => m.id === best));
      cache.set(q.toLowerCase(), stories);
    }
    online = { q, stories };
  } catch (err) {
    if (err.name === 'AbortError') return;
    online = { q, stories: [], error: navigator.onLine ? 'AniList didn’t answer. Try again in a minute.' : 'You’re offline: your shelf still searches, new posters can’t load.' };
  }
  if (!signal.aborted && open) { renderLocal(); renderOnline(); }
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
    const story = online?.stories.find(s => String(s.main.id) === row.dataset.media);
    if (story) row.replaceWith(storyRow(story));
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
