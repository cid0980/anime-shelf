// Sequels of what you've watched that aren't on your shelf yet.
import { h, $, poster, details, toast } from '../ui/dom.js';
import { relationsFor } from '../lib/anilist.js';
import { slim } from '../lib/parse.js';
import { newSeasons } from '../lib/shelf.js';
import * as store from '../lib/store.js';
import { openDetail } from './detail.js';
import { addEntry } from './search.js';

const WEEK = 7 * 24 * 3600e3;
let cache = null;     // {relations: {id: [...]}, checked: {id: time}}
let hidden = null;    // Set of media ids the user dismissed
let running = null;   // {done, total}
let error = '';

async function load() {
  cache ||= (await store.getMeta('seasons')) || { relations: {}, checked: {} };
  hidden ||= new Set((await store.getMeta('hiddenSeasons')) || []);
}

const due = () => [...new Set(store.all()
  .filter(e => e.match && ['watched', 'watching'].includes(e.status) && !(Date.now() - (cache.checked[e.match.id] || 0) < WEEK))
  .map(e => e.match.id))];

async function check() {
  if (running) return;
  const ids = due();
  if (!ids.length || !navigator.onLine) return;
  running = { done: 0, total: ids.length };
  error = '';
  render();
  try {
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const found = await relationsFor(batch);
      for (const id of batch) { cache.relations[id] = found[id] || []; cache.checked[id] = Date.now(); }
      running.done = i + batch.length;
      await store.setMeta('seasons', cache);
      render();
    }
  } catch {
    error = 'Couldn’t reach AniList. Showing what was found so far.';
  }
  running = null;
  render();
}

function badge(m) {
  if (m.status === 'RELEASING') return 'Airing now';
  if (m.status === 'NOT_YET_RELEASED') return m.startDate?.year ? `Coming ${m.startDate.year}` : 'Announced';
  return m.startDate?.year ? `Out since ${m.startDate.year}` : 'Out';
}

function row({ from, media }) {
  const m = slim(media), name = m.en || m.ro;
  const add = status => { addEntry(name, status, { ...m, sure: true }); render(); };
  const hide = async () => {
    hidden.add(m.id);
    render();
    await store.setMeta('hiddenSeasons', [...hidden]);
    toast('Hidden', async () => { hidden.delete(m.id); render(); await store.setMeta('hiddenSeasons', [...hidden]); });
  };
  const quick = (text, label, onclick, extra = '') => h('button', { class: 'text-btn ' + extra, 'aria-label': label, onclick }, text);
  return h('li', { class: 'item', 'data-media': m.id }, h('div', { class: 'row top' },
    poster({ title: name, match: m }),
    h('span', { class: 'text' },
      h('span', { class: 'title' }, name),
      h('span', { class: 'meta' }, h('b', { class: media.status === 'RELEASING' ? 'live' : '' }, badge(media)), ' · ' + details({ ...m, year: null })),
      h('button', { class: 'meta after', onclick: () => openDetail(from.id) }, `After ${from.title}${from.n ? ` · #${from.n}` : ''}`),
      h('span', { class: 'quick' },
        media.status === 'NOT_YET_RELEASED' ? null : quick('Watched', `Add ${name} as watched`, () => add('watched')),
        quick('Plan to watch', `Plan to watch ${name}`, () => add('planned')),
        quick('Hide', `Don’t show ${name}`, hide, 'muted')))));
}

const SEASONS = [['winter', 'Winter'], ['spring', 'Spring'], ['summer', 'Summer'], ['fall', 'Fall']];
let outfit = null; // the one tapped through to

function banner() {
  const now = new Date();
  const ahead = now.getMonth() % 3 === 2; // in a season's last month, look to the next one
  const at = new Date(now.getFullYear(), now.getMonth() + (ahead ? 1 : 0), 1);
  const season = Math.floor(at.getMonth() / 3);
  const picture = () => `art/${SEASONS[outfit ?? season][0]}.webp`;
  const img = h('img', { src: picture(), alt: '' });
  return h('div', { class: 'season' },
    h('div', null,
      h('strong', null, `${SEASONS[season][1]} ${at.getFullYear()}`),
      h('span', null, ahead ? `starts in ${at.toLocaleString('en', { month: 'long' })}` : 'is airing now'),
      h('p', { class: 'note' }, 'Sequels to what you’ve watched that aren’t on your shelf yet.')),
    h('button', { type: 'button', 'aria-label': 'Change her outfit', onclick: () => { outfit = ((outfit ?? season) + 1) % 4; img.src = picture(); } }, img));
}

function render() {
  const view = $('#view-seasons');
  if (!view || view.hidden || !cache) return;
  const list = store.all();
  const found = newSeasons(list, cache.relations, hidden);
  const matched = list.filter(e => e.match).length;
  view.replaceChildren(
    banner(),
    running ? h('div', { class: 'progress' }, h('span', null, `Checking ${running.done} of ${running.total}`), h('i', { style: `width:${Math.round(100 * running.done / running.total)}%` })) : '',
    error ? h('p', { class: 'note' }, error) : '',
    found.length ? h('ul', { class: 'list' }, found.map(row))
      : running ? '' : h('section', { class: 'empty' }, h('h2', null, matched ? 'You’re all caught up' : 'Nothing to check yet'),
        h('p', null, matched ? 'New sequels will show here as they’re announced.' : 'Add anime first; sequels show up once posters are found.')),
    matched && !running ? h('button', { class: 'text-btn center', onclick: () => { cache.checked = {}; check(); } }, 'Check again') : '');
}

export async function renderSeasons() {
  await load();
  render();
  check();
}
export const seasonsChanged = () => render();
