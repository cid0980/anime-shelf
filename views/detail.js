// One anime: status, your score, a note, its poster.
import { searchLoosely } from '../lib/finder.js';
import { h, $, icon, poster, details, FORMAT, segmented, openSheet, closeSheet, flushSheet, toast, tick } from '../ui/dom.js';
import { search } from '../lib/anilist.js';
import { slim, normalize } from '../lib/parse.js';
import { STATUS, watchedAll } from '../lib/shelf.js';
import { isSeen } from '../lib/franchise.js';
import * as store from '../lib/store.js';
import { mediaRow, addPart } from './search.js';

function update(id, patch) {
  const e = store.get(id);
  if (e) store.put({ ...e, ...patch });
}

/** The seasons and films that count as this one anime. */
function insides(e) {
  const others = (e.parts || []).filter(p => p.id !== e.match?.id);
  if (!others.length) return null;
  const open = p => (e.status === 'watched' || e.status === 'watching') && !isSeen(e, p) && p.s !== 'NOT_YET_RELEASED';
  const fresh = others.filter(open).length;
  return h('details', { class: 'parts', open: fresh > 0 && others.length <= 8 },
    h('summary', null, `Seasons and films inside (${others.length})`, fresh ? h('small', null, ` · ${fresh} not marked`) : null),
    h('ul', null, others.map(p => h('li', null,
      h('span', null, p.t, h('small', null, [p.y, FORMAT[p.f]].filter(Boolean).join(' · '))),
      p.s === 'NOT_YET_RELEASED' ? h('small', null, 'Not out yet')
        : open(p) ? h('button', { class: 'text-btn', onclick: () => { addPart(e, p.id); openDetail(e.id); } }, 'I watched it')
          : e.status === 'watched' ? h('span', { class: 'seen', title: 'Watched' }, icon('check')) : null))));
}

let showing = null; // whose sheet was drawn last, so drawing it again keeps the place

export function openDetail(id) {
  flushSheet();
  const e = store.get(id);
  if (!e) return closeSheet();
  const m = e.match;
  const aired = !m?.episodes && e.parts?.find(p => p.id === m?.id)?.a; // still going: how far it has got
  let timer = 0, noteTyped = false, nameTyped = false;
  const note = h('textarea', { class: 'field', rows: '2', placeholder: 'Anything to remember', 'aria-label': 'Note' });
  note.value = e.note || '';
  const name = h('textarea', { class: 'name', rows: '1', 'aria-label': 'Name' });
  name.value = e.title;
  const save = () => {
    clearTimeout(timer);
    const cur = store.get(id);
    if (!cur) return;
    const patch = {};
    const title = name.value.replace(/\s+/g, ' ').trim();
    if (noteTyped && (cur.note || '') !== note.value) patch.note = note.value;
    if (nameTyped && title && title !== cur.title) patch.title = title;
    noteTyped = nameTyped = false;
    if (Object.keys(patch).length) update(id, patch);
  };
  note.addEventListener('input', () => { noteTyped = true; clearTimeout(timer); timer = setTimeout(save, 700); });
  name.addEventListener('input', () => { nameTyped = true; });
  name.addEventListener('change', save);
  name.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); name.blur(); } });

  const score = h('div', { class: 'scores', role: 'group', 'aria-label': 'Score out of 10' });
  for (let i = 1; i <= 10; i++) {
    score.append(h('button', { type: 'button', 'aria-pressed': String(e.score === i), onclick: ev => {
      const next = store.get(id)?.score === i ? null : i;
      update(id, { score: next });
      tick();
      for (const b of score.children) b.setAttribute('aria-pressed', String(!!next && b === ev.currentTarget));
    } }, String(i)));
  }

  const was = showing === id && $('#panel .hero') && { at: $('#panel .sheet-body').scrollTop, open: $('#panel details.parts')?.open };
  showing = id;
  openSheet(e.n ? '#' + e.n : STATUS[e.status], [
    h('div', { class: 'hero', style: m?.big && `--art:url("${m.big}")` }, poster(e, true), h('div', { class: 'text' },
      name,
      h('p', { class: 'meta' }, [details(m), aired ? `${aired.toLocaleString()} ep so far` : ''].filter(Boolean).join(' · ') || 'No details yet'),
      m?.ro && normalize(m.ro) !== normalize(e.title) ? h('p', { class: 'meta' }, m.ro) : null,
      m?.genres?.length ? h('p', { class: 'meta' }, m.genres.join(', ')) : null,
      watchedAll(e) ? h('p', { class: 'meta' }, 'All seasons watched') : null)),
    m && !m.sure ? h('div', { class: 'notice' }, h('span', null, 'Is this the right poster?'),
      h('button', { class: 'text-btn', onclick: () => { update(id, { match: { ...m, sure: true } }); openDetail(id); } }, 'Yes'),
      h('button', { class: 'text-btn', onclick: () => openPosterPicker(id) }, 'Change')) : null,
    h('p', { class: 'label' }, 'Status'),
    segmented({ watched: 'Watched', watching: 'Watching', planned: 'Planned', dropped: 'Dropped' }, e.status, v => {
      const cur = store.get(id);
      update(id, { status: v, n: v === 'watched' && !cur.n ? store.nextNumber() : cur.n });
      openDetail(id);
    }, 'Status'),
    h('p', { class: 'label' }, 'Your score'),
    score,
    h('p', { class: 'label' }, 'Note'),
    note,
    insides(e),
    h('div', { class: 'links' },
      h('button', { class: 'text-btn', onclick: () => openPosterPicker(id) }, m ? 'Change poster' : 'Find poster'),
      m ? h('a', { class: 'text-btn', href: 'https://anilist.co/anime/' + encodeURIComponent(m.id), target: '_blank', rel: 'noopener' }, 'Open on AniList') : null,
      h('button', { class: 'text-btn danger', onclick: () => {
        const old = store.remove(id), numbers = store.tidyNumbers();
        closeSheet();
        toast(`Removed ${old.title}`, () => { numbers.undo(); store.put({ ...old, deleted: false }); });
      } }, 'Remove')),
  ], { onClose: save });
  if (!was) return;
  const inside = $('#panel details.parts');
  if (inside && was.open !== undefined) inside.open = was.open;
  $('#panel .sheet-body').scrollTop = was.at;
}

function openPosterPicker(id) {
  const e = store.get(id);
  if (!e) return closeSheet();
  const pick = match => {
    const cur = store.get(id);
    if (cur) {
      // Another anime: what belonged to the old one no longer applies.
      const { parts, also, ...rest } = cur;
      store.put({ ...(match && match.id === cur.match?.id ? cur : rest), match, tried: true, noPoster: !match });
    }
    openDetail(id);
  };
  const input = h('input', { type: 'search', class: 'field', 'aria-label': 'Search AniList', enterkeyhint: 'search' });
  input.value = e.title.replace(/\s*[([][^()[\]]*[)\]]/g, '').trim() || e.title;
  const results = h('div', { class: 'results' });
  let controller = null, timer = 0;
  async function run() {
    controller?.abort();
    controller = new AbortController();
    const q = input.value.trim();
    if (q.length < 2) return results.replaceChildren();
    results.replaceChildren(h('p', { class: 'note' }, 'Searching…'));
    try {
      const media = await searchLoosely(q, { search, signal: controller.signal });
      results.replaceChildren(...(media.length ? media.map(m => {
        const item = mediaRow(m, null, () => pick({ ...slim(m), sure: true }));
        item.querySelector('.side').replaceChildren(h('button', { class: 'text-btn', onclick: () => pick({ ...slim(m), sure: true }) }, 'Use'));
        return item;
      }) : [h('p', { class: 'note' }, 'No anime found by that name.')]));
    } catch (err) {
      if (err.name !== 'AbortError') results.replaceChildren(h('p', { class: 'note' }, 'AniList didn’t answer. Try again in a minute.'));
    }
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 450); });
  openSheet('Choose the poster', [input, results,
    h('div', { class: 'links' }, h('button', { class: 'text-btn', onclick: () => openDetail(id) }, 'Back'), h('button', { class: 'text-btn', onclick: () => pick(null) }, 'No poster'))],
  { tall: true, onClose: () => { clearTimeout(timer); controller?.abort(); } });
  run();
}
