import { parseList, normalize, plain, similarity, slim } from './lib/parse.js';
import { search, searchMany } from './lib/anilist.js';
import { findMatches } from './lib/finder.js';
import * as store from './lib/store.js';

const $ = s => document.querySelector(s);
const STATUS = { watched: 'Watched', watching: 'Watching', planned: 'Plan to watch', dropped: 'Dropped' };
const SHORT = { watched: 'Watched', watching: 'Watching', planned: 'Planned', dropped: 'Dropped' };
const FORMAT = { TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'Web', MUSIC: 'Music' };
const SORTS = { new: 'Newest first', old: 'Oldest first', az: 'A to Z', score: 'Best score', year: 'Newest release' };
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  grid: svg('<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>'),
  rows: svg('<path d="M4 5h4v5H4zM11 6.5h9M11 9h6M4 14h4v5H4zM11 15.5h9M11 18h6"/>'),
  sort: svg('<path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.500 7.500L17 4l3.500 3.500"/>'),
};

function h(tag, props, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v; // only ever one of the fixed icons above
    else if (k === 'value') node.value = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(3)) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
  return node;
}

/* ---------- preferences ---------- */
const PREFS = 'anime-shelf:prefs';
const prefs = { filter: 'all', sort: 'new', layout: 'list', theme: 'auto', finderPaused: false };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS) || '{}')); } catch { /* keep the defaults */ }
const savePrefs = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* not essential */ } };
let query = '';

function applyTheme() {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name="theme-color"]').content = dark ? '#161019' : '#fbf6f9';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

/* ---------- pieces ---------- */
const hue = s => [...s].reduce((a, c) => (a * 31 + c.codePointAt(0)) % 360, 7);
const initials = s => (s.match(/[\p{L}\p{N}]+/gu) || ['?']).slice(0, 2).map(w => [...w][0]).join('').toUpperCase();

function poster(entry, big = false) {
  const box = h('span', { class: 'poster', style: `--hue:${hue(entry.title)}` }, h('b', null, initials(entry.title)));
  const src = entry.match && (big ? entry.match.big : entry.match.cover);
  if (src) {
    const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', crossorigin: 'anonymous' });
    img.addEventListener('error', () => img.remove());
    img.src = src;
    box.append(img);
  }
  return box;
}

const metaLine = (m, extra = []) =>
  [...extra, m?.year, FORMAT[m?.format], m?.episodes > 1 && m.episodes + ' episodes'].filter(Boolean).join(' · ');

function segmented(options, value, onPick, label = 'Choose') {
  const wrap = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  for (const [key, text] of Object.entries(options)) {
    wrap.append(h('button', {
      type: 'button', 'aria-pressed': String(key === value), 'data-key': key,
      onclick: () => { wrap.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.key === key))); onPick(key); },
    }, text));
  }
  return wrap;
}

let toastTimer = 0;
function toast(text, undo) {
  const box = $('#toast');
  box.replaceChildren(h('span', null, text), undo ? h('button', { onclick: () => { box.hidden = true; undo(); } }, 'Undo') : null);
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, undo ? 6000 : 3500);
}

/* ---------- the shelf ---------- */
const keys = new WeakMap();
function searchKey(e) {
  if (!keys.has(e)) keys.set(e, normalize([e.title, e.match?.en, e.match?.ro].filter(Boolean).join(' / ')));
  return keys.get(e);
}

const sorters = {
  new: (a, b) => (b.n ?? 1e9) - (a.n ?? 1e9) || b.added - a.added,
  old: (a, b) => (a.n ?? 1e9) - (b.n ?? 1e9) || a.added - b.added,
  az: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }),
  score: (a, b) => (b.score || 0) - (a.score || 0) || sorters.new(a, b),
  year: (a, b) => (b.match?.year || 0) - (a.match?.year || 0) || sorters.new(a, b),
};

/** What the search box finds: the whole shelf is searched, whatever tab is open. */
function findOnShelf(q, list = store.all()) {
  const number = q.match(/^#?(\d+)$/);
  const words = normalize(q).split(' ').filter(Boolean);
  const hits = list.filter(e => (number && e.n === Number(number[1])) || (words.length && words.every(w => searchKey(e).includes(w))));
  if (hits.length || normalize(q).length < 3) return { hits: hits.sort(sorters.new), close: false };
  const near = list
    .map(e => [e, Math.max(similarity(q, e.title), similarity(q, e.match?.en), similarity(q, e.match?.ro))])
    .filter(x => x[1] >= 0.5).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]);
  return { hits: near, close: true };
}

function item(e) {
  const meta = metaLine(e.match, [e.n && '#' + e.n]) || 'No details yet';
  return h('li', { class: 'item', 'data-id': e.id },
    h('button', { class: 'item-btn', onclick: () => openDetail(e.id) },
      poster(e, prefs.layout === 'grid'),
      h('span', { class: 'item-text' },
        h('span', { class: 'item-title' }, e.title),
        h('span', { class: 'item-meta' }, meta),
        e.match && !e.match.sure ? h('span', { class: 'item-check' }, 'Check poster') : null),
      h('span', { class: 'item-side' },
        h('span', { class: 'tag tag-' + e.status }, SHORT[e.status]),
        e.score ? h('span', { class: 'score' }, e.score + '/10') : null)));
}

function renderCounts(list) {
  const count = s => list.filter(e => e.status === s).length;
  $('#count').textContent = `${count('watched')} watched`;
  const unsure = list.filter(e => e.match && !e.match.sure).length;
  if (prefs.filter === 'check' && !unsure) prefs.filter = 'all';
  const tabs = { all: ['All', list.length], watched: ['Watched', count('watched')], watching: ['Watching', count('watching')],
    planned: ['Plan to watch', count('planned')], dropped: ['Dropped', count('dropped')] };
  if (unsure) tabs.check = ['Check posters', unsure];
  $('#filters').replaceChildren(...Object.entries(tabs).map(([key, [text, n]]) =>
    h('button', { class: 'chip', 'aria-pressed': String(prefs.filter === key), onclick: () => { prefs.filter = key; savePrefs(); render(); scrollTo(0, 0); } },
      text, h('small', null, String(n)))));
}

function render() {
  const list = store.all();
  renderCounts(list);
  const ul = $('#list'), answer = $('#answer'), empty = $('#empty'), more = $('#more');
  ul.className = 'list ' + prefs.layout;
  answer.replaceChildren(); more.replaceChildren();
  $('#controls').hidden = !list.length;
  empty.hidden = !!list.length;
  $('#sortLabel').textContent = SORTS[prefs.sort];
  $('#layoutBtn').innerHTML = prefs.layout === 'grid' ? ICON.rows : ICON.grid;
  $('#layoutBtn').setAttribute('aria-label', prefs.layout === 'grid' ? 'Show as a list' : 'Show as posters');
  $('#viewRow').hidden = !!query;
  $('#filters').hidden = !!query;

  let shown;
  if (query) {
    const { hits, close } = findOnShelf(query, list);
    shown = hits;
    const addThis = h('button', { class: 'btn primary', onclick: () => openAdd(query) }, 'Search online and add');
    if (!hits.length) answer.append(h('div', { class: 'answer no' }, h('strong', null, 'Not on your shelf'), h('p', null, `Nothing matches “${query}”.`), addThis));
    else if (close) answer.append(h('div', { class: 'answer maybe' }, h('strong', null, 'No exact match'), h('p', null, 'Closest names on your shelf:')));
    else answer.append(h('div', { class: 'answer yes' }, h('strong', null, hits.length === 1 ? 'Yes, it’s on your shelf' : `${hits.length} on your shelf`)));
    if (hits.length) more.append(h('p', { class: 'hint' }, 'Looking for a different season or title?'), addThis);
  } else {
    shown = list.filter(e => prefs.filter === 'all' ? true : prefs.filter === 'check' ? e.match && !e.match.sure : e.status === prefs.filter).sort(sorters[prefs.sort]);
    if (list.length && !shown.length) answer.append(h('p', { class: 'hint center' }, 'Nothing here yet.'));
  }
  ul.replaceChildren(...shown.map(item));
}

let frame = 0;
const renderSoon = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); }); };

/* ---------- sheets ---------- */
let cleanup = null;
function openSheet(title, body, { tall = false, onClose } = {}) {
  cleanup?.();
  cleanup = onClose || null;
  const sheet = $('#sheet'), panel = $('#panel');
  panel.className = 'panel' + (tall ? ' tall' : '');
  panel.setAttribute('aria-label', title);
  panel.replaceChildren(
    h('div', { class: 'sheet-head' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', html: ICON.close, onclick: closeSheet })),
    h('div', { class: 'sheet-body' }, body));
  if (sheet.hidden) {
    sheet.hidden = false;
    document.body.classList.add('locked');
    history.pushState({ sheet: true }, '');
  }
}
function hideSheet() {
  $('#sheet').hidden = true;
  document.body.classList.remove('locked');
  $('#panel').replaceChildren();
  cleanup?.();
  cleanup = null;
}
function closeSheet() {
  if ($('#sheet').hidden) return;
  if (history.state?.sheet) history.back(); else hideSheet();
}
addEventListener('popstate', () => { if (!$('#sheet').hidden) hideSheet(); });

/* ---------- searching AniList ---------- */
/** Input plus results from AniList; `row` draws one result. */
function onlineSearch({ value = '', before, row, after }) {
  let controller = null, timer = 0;
  const input = h('input', { type: 'search', class: 'field', placeholder: 'Anime name', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': 'Anime name' });
  input.value = value;
  const results = h('div', { class: 'results' });
  async function run() {
    clearTimeout(timer);
    const q = input.value.trim();
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    results.replaceChildren(h('div', null, before?.(q)));
    if (q.length < 2) return;
    const note = h('p', { class: 'hint', role: 'status' }, 'Searching…');
    results.append(note);
    try {
      let media = await search(plain(q), { signal });
      if (!media.length && q.includes(' ')) media = await search(plain(q.slice(0, q.lastIndexOf(' '))), { signal });
      if (signal.aborted) return;
      note.remove();
      if (!media.length) results.append(h('p', { class: 'hint' }, 'No anime found by that name.'));
      for (const m of media) results.append(row(m));
    } catch (err) {
      if (err.name === 'AbortError') return;
      note.textContent = navigator.onLine ? 'The anime database did not answer. Try again in a minute.' : 'You’re offline, so posters can’t be searched now.';
    }
    if (!signal.aborted && after) results.append(after(q));
  }
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 450); });
  input.addEventListener('keydown', ev => { if (ev.key === 'Enter') { run(); input.blur(); } });
  return { input, results, run, stop: () => { clearTimeout(timer); controller?.abort(); } };
}

function resultRow(media, action) {
  const m = slim(media);
  const name = m.en || m.ro;
  return h('div', { class: 'result' },
    poster({ title: name, match: m }),
    h('span', { class: 'item-text' },
      h('span', { class: 'item-title' }, name),
      h('span', { class: 'item-meta' }, metaLine(m)),
      m.ro && m.ro !== name ? h('span', { class: 'item-meta' }, m.ro) : null),
    action);
}

/* ---------- add ---------- */
function addEntry(title, status, match = null) {
  const n = status === 'watched' ? store.nextNumber() : null;
  const e = store.make({ title, n, status, match, tried: !!match });
  store.put(e);
  toast(`Added ${n ? '#' + n + ' ' : ''}${e.title}`, () => store.remove(e.id));
  if (!match) startFinder();
  return e;
}

function openAdd(value = '') {
  let status = 'watched';
  const have = e => h('button', { class: 'btn small have', onclick: () => openDetail(e.id) }, e.n ? `Have it · #${e.n}` : SHORT[e.status]);
  const addButton = (label, add) => {
    const button = h('button', { class: 'btn small primary', onclick: () => { add(); button.replaceWith(h('span', { class: 'added' }, 'Added')); } }, label);
    return button;
  };
  const finder = onlineSearch({
    value,
    before: q => {
      if (q.length < 2) return h('p', { class: 'hint' }, 'Type a name. You’ll see whether you have it already.');
      const { hits, close } = findOnShelf(q);
      if (!hits.length) return h('p', { class: 'hint' }, 'Not on your shelf yet.');
      return [h('h3', null, close ? 'Similar names on your shelf' : 'Already on your shelf'),
        hits.slice(0, 4).map(e => h('div', { class: 'result' }, poster(e),
          h('span', { class: 'item-text' }, h('span', { class: 'item-title' }, e.title), h('span', { class: 'item-meta' }, metaLine(e.match, [e.n && '#' + e.n, STATUS[e.status]]))),
          have(e))),
        h('h3', null, 'Online')];
    },
    row: media => {
      const m = slim(media), name = m.en || m.ro;
      const existing = store.findMedia(m.id) || store.findTitle(name) || (m.ro && store.findTitle(m.ro));
      return resultRow(media, existing ? have(existing) : addButton('Add', () => addEntry(name, status, { ...m, sure: true })));
    },
    after: q => h('div', { class: 'manual' }, store.findTitle(q) ? null : addButton(`Add “${q}” as typed`, () => addEntry(q, status))),
  });
  openSheet('Add anime', [
    finder.input,
    h('p', { class: 'label' }, 'Add as'),
    segmented({ watched: 'Watched', watching: 'Watching', planned: 'Plan to watch' }, status, v => { status = v; }, 'Add as'),
    finder.results,
  ], { tall: true, onClose: finder.stop });
  finder.input.focus();
  finder.run();
}

/* ---------- one entry ---------- */
function update(id, patch) {
  const e = store.get(id);
  if (e) store.put({ ...e, ...patch });
}

function openDetail(id) {
  const e = store.get(id);
  if (!e) return closeSheet();
  const m = e.match;
  let noteTimer = 0;
  const note = h('textarea', { class: 'field', rows: '3', placeholder: 'Anything you want to remember', 'aria-label': 'Note' });
  note.value = e.note || '';
  const saveNote = () => { clearTimeout(noteTimer); const cur = store.get(id); if (cur && (cur.note || '') !== note.value) update(id, { note: note.value }); };
  note.addEventListener('input', () => { clearTimeout(noteTimer); noteTimer = setTimeout(saveNote, 700); });

  const name = h('textarea', { class: 'name', rows: '1', 'aria-label': 'Name' });
  name.value = e.title;
  name.addEventListener('change', () => {
    const next = name.value.replace(/\s+/g, ' ').trim();
    if (next) update(id, { title: next }); else name.value = store.get(id)?.title || '';
  });

  const score = h('div', { class: 'scores', role: 'group', 'aria-label': 'Score out of 10' });
  for (let i = 1; i <= 10; i++) {
    score.append(h('button', { 'aria-pressed': String(e.score === i), onclick: ev => {
      const next = store.get(id)?.score === i ? null : i;
      update(id, { score: next });
      score.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', 'false'));
      if (next) ev.currentTarget.setAttribute('aria-pressed', 'true');
    } }, String(i)));
  }

  openSheet(e.n ? 'Number ' + e.n : STATUS[e.status], [
    h('div', { class: 'hero' }, poster(e, true), h('div', { class: 'hero-text' },
      name,
      h('p', { class: 'item-meta' }, metaLine(m) || 'No details yet'),
      m?.ro && normalize(m.ro) !== normalize(e.title) ? h('p', { class: 'item-meta' }, m.ro) : null,
      m?.genres?.length ? h('p', { class: 'item-meta' }, m.genres.join(', ')) : null)),
    m && !m.sure ? h('div', { class: 'notice' }, h('span', null, 'Is this the right poster?'),
      h('button', { class: 'btn small', onclick: () => { update(id, { match: { ...m, sure: true } }); openDetail(id); } }, 'Yes'),
      h('button', { class: 'btn small', onclick: () => openPosterPicker(id) }, 'Change')) : null,
    h('p', { class: 'label' }, 'Status'),
    segmented(STATUS, e.status, v => {
      const cur = store.get(id);
      update(id, { status: v, n: v === 'watched' && !cur.n ? store.nextNumber() : cur.n });
      openDetail(id);
    }, 'Status'),
    h('p', { class: 'label' }, 'Your score'),
    score,
    h('p', { class: 'label' }, 'Note'),
    note,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => openPosterPicker(id) }, m ? 'Change poster' : 'Find poster'),
      m ? h('a', { class: 'btn', href: 'https://anilist.co/anime/' + encodeURIComponent(m.id), target: '_blank', rel: 'noopener' }, 'AniList page') : null,
      h('button', { class: 'btn danger', onclick: () => {
        const old = store.remove(id);
        closeSheet();
        toast(`Removed ${old.title}`, () => store.put({ ...old, deleted: false }));
      } }, 'Remove')),
  ], { onClose: saveNote });
}

function openPosterPicker(id) {
  const e = store.get(id);
  if (!e) return closeSheet();
  const pick = match => { update(id, { match, tried: true }); openDetail(id); };
  const finder = onlineSearch({
    value: e.title.replace(/\s*[([][^()[\]]*[)\]]/g, '').trim() || e.title,
    row: media => resultRow(media, h('button', { class: 'btn small primary', onclick: () => pick({ ...slim(media), sure: true }) }, 'Use')),
  });
  openSheet('Choose the poster', [finder.input, finder.results,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => pick(null) }, 'No poster'), h('button', { class: 'btn', onclick: () => openDetail(id) }, 'Back'))],
  { tall: true, onClose: finder.stop });
  finder.run();
}

/* ---------- posters for many ---------- */
let finding = null;
function finderBar(text, button, share) {
  const bar = $('#finder');
  bar.hidden = !text;
  if (!text) return;
  bar.replaceChildren(h('span', null, text), button || '', share === undefined ? '' : h('i', { style: `width:${Math.round(share * 100)}%` }));
}
const waiting = () => store.all().filter(e => !e.tried);

function startFinder() {
  if (finding || prefs.finderPaused) return;
  const items = waiting();
  if (!items.length) return finderBar('');
  if (!navigator.onLine) return finderBar(`${items.length} posters to find when you’re online`);
  const controller = new AbortController();
  const job = finding = { controller, done: 0, total: items.length };
  const show = () => finderBar(`Finding posters ${job.done} of ${job.total}`,
    h('button', { class: 'btn small', onclick: pauseFinder }, 'Pause'), job.done / job.total);
  show();
  findMatches(items, {
    search: searchMany,
    signal: controller.signal,
    onResult: (entry, found) => {
      job.done++;
      const cur = store.get(entry.id);
      if (cur && !cur.tried) store.write([{ ...cur, tried: true, match: found ? { ...slim(found.media), sure: found.sure } : null }]);
      if (!controller.signal.aborted) show();
    },
  }).then(() => {
    if (finding !== job) return;
    finding = null;
    const missing = items.filter(x => store.get(x.id) && !store.get(x.id).match).length;
    finderBar('');
    if (items.length > 1) toast(missing ? `Posters done. ${missing} not found: open one to choose its poster.` : 'All posters found.');
    startFinder(); // anything added while this run was going
  }).catch(err => {
    if (finding !== job) return;
    finding = null;
    if (err.name === 'AbortError') return finderBar('');
    finderBar(`Posters stopped at ${job.done} of ${job.total}`, h('button', { class: 'btn small', onclick: () => { finderBar(''); startFinder(); } }, 'Try again'));
  });
}
function pauseFinder() {
  finding?.controller.abort();
  finding = null;
  prefs.finderPaused = true;
  savePrefs();
  finderBar(`Posters paused, ${waiting().length} left`, h('button', { class: 'btn small', onclick: resumeFinder }, 'Resume'));
}
function resumeFinder() {
  prefs.finderPaused = false;
  savePrefs();
  finderBar('');
  startFinder();
}
addEventListener('online', startFinder);

/* ---------- import ---------- */
function textFromFile(content) {
  try {
    const data = JSON.parse(content);
    if (data?.app === 'anime-shelf') return { backup: data };
    const notes = [].concat(data);
    const text = notes.map(n => n.textContent || (n.listContent || []).map(x => x.text).join('\n') || '').join('\n');
    if (text.trim()) return { text };
  } catch { /* a plain text file */ }
  return { text: content };
}

function planImport(text) {
  const parsed = parseList(text);
  const have = new Set(store.all().map(e => store.titleKey(e.title)));
  const seen = new Set();
  const fresh = [], repeated = [];
  let already = 0;
  for (const x of parsed) {
    const k = store.titleKey(x.title);
    if (have.has(k)) { already++; continue; }
    if (seen.has(k)) repeated.push(x);
    seen.add(k);
    fresh.push(x);
  }
  return { parsed, fresh, repeated, already };
}

function runImport(fresh, status) {
  const taken = new Set();
  let next = Math.max(store.nextNumber() - 1, 0);
  const now = Date.now();
  const list = fresh.map((x, i) => {
    let n = x.n;
    if (status === 'watched') { n = x.n ?? next + 1; next = Math.max(next, n); }
    const id = store.freeId(x.title, taken);
    taken.add(id);
    return { ...store.make({ id, title: x.title, n, status }), added: now + i };
  });
  store.write(list);
  prefs.finderPaused = false;
  prefs.filter = 'all';
  savePrefs();
  closeSheet();
  toast(`Added ${list.length} to your shelf`);
  if (finding) { finding.controller.abort(); finding = null; }
  startFinder();
}

function openImport(prefill = '') {
  let status = 'watched';
  const box = h('textarea', { class: 'field paste', rows: '9', placeholder: '1) First anime\n2) Second anime\n3) Third anime', 'aria-label': 'Your list' });
  box.value = prefill;
  const summary = h('div', { class: 'summary', role: 'status' });
  const go = h('button', { class: 'btn primary wide', disabled: true }, 'Add to shelf');
  let plan = null, timer = 0;
  function preview() {
    plan = planImport(box.value);
    const { parsed, fresh, repeated, already } = plan;
    const numbers = fresh.map(x => x.n).filter(n => n !== null);
    summary.replaceChildren(...(parsed.length ? [
      h('p', null, h('strong', null, `${fresh.length} to add`),
        numbers.length ? ` · numbered ${Math.min(...numbers)} to ${Math.max(...numbers)}` : '',
        already ? ` · ${already} already on your shelf` : ''),
      repeated.length ? h('p', { class: 'hint' }, `Written twice in your list (both are added): ${repeated.slice(0, 6).map(x => (x.n ? x.n + ') ' : '') + x.title).join(', ')}${repeated.length > 6 ? ` and ${repeated.length - 6} more` : ''}`) : null,
    ] : []));
    go.disabled = !fresh.length;
    go.textContent = fresh.length ? `Add ${fresh.length} to shelf` : 'Add to shelf';
  }
  box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(preview, 250); });
  go.addEventListener('click', () => { preview(); if (plan.fresh.length) runImport(plan.fresh, status); });
  const file = h('input', { type: 'file', accept: '.txt,.json,.csv,text/plain,application/json', hidden: true });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    const got = textFromFile(await f.text());
    if (got.backup) return restore(got.backup);
    box.value = got.text;
    preview();
  });
  openSheet('Add your list', [
    h('p', { class: 'hint' }, 'Paste your whole note, one anime per line. Your numbers are kept.'),
    box,
    h('button', { class: 'btn', onclick: () => file.click() }, 'Choose a file instead'), file,
    h('p', { class: 'label' }, 'These are'),
    segmented({ watched: 'Watched', watching: 'Watching', planned: 'Plan to watch' }, status, v => { status = v; }, 'These are'),
    summary, go,
  ], { tall: true });
  preview();
}

/* ---------- backup ---------- */
function backup() {
  const data = { app: 'anime-shelf', version: 1, exported: new Date().toISOString(), entries: store.all() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = h('a', { href: url, download: `anime-shelf-backup-${data.exported.slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast(`Backup of ${data.entries.length} saved to Downloads`);
}
function restore(data) {
  const list = (Array.isArray(data?.entries) ? data.entries : []).filter(e => e && typeof e.id === 'string' && typeof e.title === 'string' && STATUS[e.status]);
  const newer = list.filter(e => { const cur = store.raw(e.id); return !cur || cur.deleted || (e.updated || 0) > (cur.updated || 0); });
  store.write(newer.map(e => ({ ...e, deleted: false })));
  closeSheet();
  toast(list.length ? `Restored ${newer.length} from the backup` : 'That file has no shelf in it');
  startFinder();
}
function chooseBackup() {
  const file = h('input', { type: 'file', accept: '.json,application/json' });
  file.addEventListener('change', async () => {
    try { restore(JSON.parse(await file.files[0].text())); } catch { toast('That file is not an Anime Shelf backup'); }
  });
  file.click();
}
async function copyText() {
  const text = store.all().filter(e => e.status === 'watched').sort(sorters.old).map(e => `${e.n}) ${e.title}`).join('\n');
  try { await navigator.clipboard.writeText(text); toast('Your list is copied'); closeSheet(); }
  catch {
    const box = h('textarea', { class: 'field paste', rows: '12', readonly: true });
    box.value = text;
    openSheet('Your list as text', [box], { tall: true });
    box.select();
  }
}

/* ---------- totals ---------- */
function openStats() {
  const list = store.all();
  const watched = list.filter(e => e.status === 'watched');
  const episodes = watched.reduce((a, e) => a + (e.match?.episodes || 0), 0);
  const hours = watched.reduce((a, e) => a + (e.match?.episodes || 0) * (e.match?.minutes || 24), 0) / 60;
  const scored = watched.filter(e => e.score);
  const genres = new Map();
  for (const e of watched) for (const g of e.match?.genres || []) genres.set(g, (genres.get(g) || 0) + 1);
  const top = [...genres].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const tile = (value, label) => h('div', { class: 'tile' }, h('strong', null, value), h('span', null, label));
  openSheet('Totals', [
    h('div', { class: 'tiles' },
      tile(String(watched.length), 'watched'),
      tile(episodes.toLocaleString(), 'episodes'),
      tile(hours >= 48 ? Math.round(hours / 24) + ' days' : Math.round(hours) + ' h', 'of watching, about'),
      tile(scored.length ? (scored.reduce((a, e) => a + e.score, 0) / scored.length).toFixed(1) : '–', 'average score')),
    top.length ? h('h3', null, 'Most watched genres') : null,
    top.map(([g, n]) => h('div', { class: 'bar-row' }, h('span', null, g), h('span', { class: 'bar' }, h('i', { style: `width:${(n / top[0][1]) * 100}%` })), h('small', null, String(n)))),
    h('p', { class: 'hint' }, 'Episodes and time count only titles with a poster match.'),
  ]);
}

/* ---------- menu ---------- */
let installEvent = null;
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); installEvent = ev; $('#installBtn').hidden = false; });
addEventListener('appinstalled', () => { installEvent = null; $('#installBtn').hidden = true; toast('Installed. Find Anime Shelf with your apps.'); });
async function install() {
  if (installEvent) {
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    $('#installBtn').hidden = true;
    closeSheet();
  } else {
    openSheet('Install as an app', [h('p', null, 'In Chrome, open the ⋮ menu and tap “Add to Home screen”, then “Install”.')]);
  }
}

function openMenu() {
  const list = store.all();
  const missing = list.filter(e => e.tried && !e.match);
  const standalone = matchMedia('(display-mode: standalone)').matches;
  const row = (title, text, onclick) => h('button', { class: 'menu-row', onclick }, h('span', null, title), text ? h('small', null, text) : null);
  openSheet('Menu', [
    row('Add your list', 'Paste a note or choose a file', () => openImport()),
    list.length ? row('Totals', 'Episodes, days and genres', openStats) : null,
    missing.length ? row('Search missing posters again', `${missing.length} without one`, () => {
      store.write(missing.map(e => ({ ...e, tried: false })));
      prefs.finderPaused = false; savePrefs(); closeSheet(); startFinder();
    }) : null,
    list.length ? row('Back up to a file', 'Keeps a copy outside the app', backup) : null,
    row('Restore a backup', 'Adds what the file has', chooseBackup),
    list.length ? row('Copy list as text', 'Numbered, like your note', copyText) : null,
    standalone ? null : row('Install on this phone', 'Opens like any other app', install),
    h('p', { class: 'label' }, 'Look'),
    segmented({ auto: 'Auto', light: 'Light', dark: 'Dark' }, prefs.theme, v => { prefs.theme = v; savePrefs(); applyTheme(); }, 'Look'),
    h('p', { class: 'hint' }, 'Your shelf is saved on this device. Names are sent to AniList (anilist.co) to find posters and details.'),
  ]);
}

/* ---------- shared into the app ---------- */
// "Share" from Keep or a browser opens the app with the text: a list is offered for import, one line is searched.
function takeShared() {
  const params = new URLSearchParams(location.search);
  if (!params.size) return;
  const text = (params.get('text') || params.get('title') || '').trim();
  history.replaceState(null, '', location.pathname);
  if (text.includes('\n')) openImport(text);
  else if (text && !/^https?:\/\//.test(text)) openAdd(text);
  else if (params.has('add')) openAdd();
}

/* ---------- start ---------- */
async function start() {
  applyTheme();
  $('#menuBtn').innerHTML = ICON.menu;
  $('#sortIcon').innerHTML = ICON.sort;
  $('#menuBtn').addEventListener('click', openMenu);
  $('#installBtn').addEventListener('click', install);
  $('#addBtn').addEventListener('click', () => openAdd(query));
  $('#emptyImport').addEventListener('click', () => openImport());
  $('#emptyAdd').addEventListener('click', () => openAdd());
  $('#backdrop').addEventListener('click', closeSheet);
  $('#sortBtn').addEventListener('click', () => {
    openSheet('Sort by', Object.entries(SORTS).map(([key, text]) =>
      h('button', { class: 'menu-row', 'aria-pressed': String(prefs.sort === key), onclick: () => { prefs.sort = key; savePrefs(); render(); closeSheet(); } }, h('span', null, text))));
  });
  $('#layoutBtn').addEventListener('click', () => { prefs.layout = prefs.layout === 'grid' ? 'list' : 'grid'; savePrefs(); render(); });
  const q = $('#q');
  q.addEventListener('input', () => { query = q.value.trim(); renderSoon(); });
  q.addEventListener('keydown', ev => { if (ev.key === 'Enter') q.blur(); });
  addEventListener('keydown', ev => { if (ev.key === 'Escape') closeSheet(); });

  try {
    await store.init();
  } catch {
    $('#empty').hidden = false;
    $('#empty').replaceChildren(h('p', null, 'This browser won’t let the app save anything. Open it in Chrome, outside private browsing.'));
    return;
  }
  store.onChange((ids, info) => {
    if (info.from === 'error') toast('Saving failed. Free some space on the phone and try again.');
    renderSoon();
  });
  render();
  takeShared();
  navigator.storage?.persist?.().catch(() => {});
  startFinder();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}
start();
