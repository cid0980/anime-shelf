// Seasons and new films of what you've watched that you haven't marked yet.
import { h, $, poster, FORMAT, toast } from '../ui/dom.js';
import { newSeasons } from '../lib/shelf.js';
import * as stories from '../lib/stories.js';
import * as store from '../lib/store.js';
import { openDetail } from './detail.js';
import { addPart } from './search.js';

let hidden = null; // Set of ids the user dismissed

async function load() {
  hidden ||= new Set((await store.getMeta('hiddenSeasons')) || []);
}

function badge(p) {
  if (p.s === 'RELEASING') return 'Airing now';
  if (p.s === 'NOT_YET_RELEASED') return p.y ? `Coming ${p.y}` : 'Announced';
  return p.y ? `Out since ${p.y}` : 'Out';
}

function row({ from, part: p }) {
  const hide = async () => {
    hidden.add(p.id);
    render();
    await store.setMeta('hiddenSeasons', [...hidden]);
    toast('Hidden', async () => { hidden.delete(p.id); render(); await store.setMeta('hiddenSeasons', [...hidden]); });
  };
  const quick = (text, label, onclick, extra = '') => h('button', { class: 'text-btn ' + extra, 'aria-label': label, onclick }, text);
  // Anywhere on the row opens the anime it belongs to; the buttons keep their own jobs.
  const open = ev => { if (!ev.target.closest('button')) openDetail(from.id); };
  return h('li', { class: 'item', 'data-media': p.id }, h('div', { class: 'row top tappable', onclick: open },
    poster({ title: p.t, match: { cover: p.c } }),
    h('span', { class: 'text' },
      h('span', { class: 'title' }, p.t),
      h('span', { class: 'meta' }, h('b', { class: p.s === 'RELEASING' ? 'live' : '' }, badge(p)), FORMAT[p.f] ? ' · ' + FORMAT[p.f] : ''),
      h('button', { class: 'meta after', onclick: () => openDetail(from.id) }, `New in ${from.title}${from.n ? ` · #${from.n}` : ''}`),
      h('span', { class: 'quick' },
        p.s === 'NOT_YET_RELEASED' ? null : quick('I watched it', `Mark ${p.t} as watched`, () => { addPart(from, p.id); render(); }),
        quick('Hide', `Don’t show ${p.t}`, hide, 'muted')))));
}

const SEASONS = [['winter', 'Winter'], ['spring', 'Spring'], ['summer', 'Summer'], ['fall', 'Fall']];
let outfit = null; // the one tapped through to
let drawn = null, drawnFor = ''; // kept, so her picture isn't loaded again on every change

function banner() {
  const now = new Date();
  const ahead = now.getMonth() % 3 === 2; // in a season's last month, look to the next one
  const at = new Date(now.getFullYear(), now.getMonth() + (ahead ? 1 : 0), 1);
  const season = Math.floor(at.getMonth() / 3);
  const key = `${at.getFullYear()} ${season} ${ahead}`;
  if (key === drawnFor) return drawn;
  drawnFor = key;
  const picture = () => `art/${SEASONS[outfit ?? season][0]}.webp`;
  const img = h('img', { src: picture(), alt: '' });
  return drawn = h('div', { class: 'season' },
    h('div', null,
      h('strong', null, `${SEASONS[season][1]} ${at.getFullYear()}`),
      h('span', null, ahead ? `starts in ${at.toLocaleString('en', { month: 'long' })}` : 'is airing now'),
      h('p', { class: 'note' }, 'New in what you’ve watched. Marking one doesn’t change your count.')),
    h('button', { type: 'button', 'aria-label': 'Change her outfit', onclick: () => { outfit = ((outfit ?? season) + 1) % 4; img.src = picture(); } }, img));
}

function render() {
  const view = $('#view-seasons');
  if (!view || view.hidden || !hidden) return;
  const list = store.all();
  const found = newSeasons(list, hidden);
  const matched = list.filter(e => e.match).length;
  const s = stories.status();
  view.replaceChildren(
    banner(),
    s.running && s.total > 1 ? h('div', { class: 'progress' }, h('span', null, `Checking ${s.done} of ${s.total}`), h('i', { style: `width:${Math.round(100 * s.done / s.total)}%` })) : '',
    s.failed ? h('p', { class: 'note' }, 'Couldn’t reach AniList. Showing what was found so far.') : '',
    found.length ? h('ul', { class: 'list' }, found.map(row))
      : s.running ? '' : h('section', { class: 'empty' }, h('h2', null, matched ? 'You’re all caught up' : 'Nothing to check yet'),
        h('p', null, matched ? 'New seasons will show here as they’re announced.' : 'Add anime first; new seasons show up once posters are found.')),
    matched && !s.running ? h('button', { class: 'text-btn center', onclick: () => stories.start({ all: true }) }, 'Check again') : '');
}

export async function renderSeasons() {
  await load();
  render();
  stories.start();
}
export const seasonsChanged = () => render();
