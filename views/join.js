// Joining entries that are seasons or films of one anime, so that it counts once.
import { h, poster, details, openSheet, closeSheet, toast, tick } from '../ui/dom.js';
import { join, joinGroups } from '../lib/franchise.js';
import { STATUS } from '../lib/shelf.js';
import * as store from '../lib/store.js';
import { openDetail } from './detail.js';

export const waiting = () => joinGroups(store.all());

/** Joins these groups, with a way back. */
export function joinNow(groups) {
  const before = groups.flat().map(e => store.get(e.id)).filter(Boolean);
  store.write(groups.flatMap(g => {
    const { keep, gone } = join(g);
    return [keep, ...gone.map(e => ({ ...e, deleted: true }))];
  }));
  const numbers = store.tidyNumbers();
  tick();
  const joined = before.length - groups.length;
  toast(`Joined. ${joined} fewer on your count.`, () => { numbers.undo(); store.write(before.map(e => ({ ...e, deleted: false }))); });
  return joined;
}

function apply(groups) {
  joinNow(groups);
  if (waiting().length) joinSheet();
  else closeSheet();
}

export function joinSheet() {
  const groups = waiting();
  openSheet('Saved in parts', groups.length
    ? [h('p', { class: 'note' }, 'These are seasons or films of the same anime. Joined, each anime counts once and keeps its lowest number.'),
      h('button', { class: 'btn primary wide', onclick: () => apply(groups) }, groups.length === 1 ? 'Join them' : `Join all ${groups.length}`),
      groups.map(g => h('div', { class: 'group' },
        g.map(e => h('button', { class: 'row', onclick: () => openDetail(e.id) }, poster(e),
          h('span', { class: 'text' }, h('span', { class: 'title' }, e.title), h('span', { class: 'meta' }, details(e.match, [e.n && '#' + e.n, STATUS[e.status]]))))),
        groups.length > 1 ? h('button', { class: 'text-btn', onclick: () => apply([g]) }, 'Join these') : null))]
    : [h('p', { class: 'note' }, 'Nothing is saved in parts.')], { tall: true });
}
