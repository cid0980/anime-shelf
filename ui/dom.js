// Small DOM helpers. Text always goes in as text; only the fixed icons below use innerHTML.
// A screen redrawn under a finger loses the tap: the button that was pressed is no longer there. So what
// redraws by itself waits until the finger is lifted (or three seconds, should the lifting never be told).
let pressed = 0;
const held = new Set();
const flush = () => { if (!pressed) for (const draw of [...held]) { held.delete(draw); draw(); } };
const lift = () => { pressed = 0; setTimeout(flush, 60); }; // the click itself comes just after
globalThis.addEventListener?.('pointerdown', () => { pressed = Date.now(); }, true);
globalThis.addEventListener?.('pointerup', lift, true);
globalThis.addEventListener?.('pointercancel', lift, true);
export function whenFree(draw) {
  if (pressed && Date.now() - pressed < 3000) held.add(draw);
  else draw();
}

const PATHS = {
  shelf: 'M4 5.5h4v13H4zM10 5.5h4v13h-4zM16.2 6.3l3.6-.9 2.9 12.6-3.6.9z',
  search: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5 20 20',
  seasons: 'M12 4l1.8 4.6L18.5 10l-4.7 1.6L12 16l-1.8-4.4L5.5 10l4.7-1.4zM18.5 15.5l.8 2 2 .7-2 .8-.8 2-.8-2-2-.8 2-.7z',
  more: 'M5 7h14M5 12h14M5 17h14',
  plus: 'M12 5v14M5 12h14',
  mahiru: 'M12 4.5c4.9 0 8.5 3 8.5 6.900s-3.600 6.900-8.500 6.900c-1 0-1.900-.100-2.800-.400L4.500 20l1.300-3.800C4.400 14.900 3.500 13.300 3.500 11.400c0-3.900 3.600-6.900 8.500-6.900zM12 14.600s-3-1.700-3-3.600c0-.900.700-1.600 1.500-1.600.700 0 1.200.400 1.500.900.3-.500.800-.900 1.500-.900.800 0 1.500.700 1.500 1.600 0 1.900-3 3.600-3 3.600z',
  send: 'M4.5 12 20 4.500 15.500 20l-4-6.500zM11.5 13.500 20 4.500',
  bookmark: 'M7 4h10v16l-5-3.6L7 20z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M19 12H5M11 6l-6 6 6 6',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  rows: 'M4 5h4v5H4zM11 6.5h9M11 9h6M4 14h4v5H4zM11 15.5h9M11 18h6',
  sort: 'M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5',
  star: 'M12 4.5l2.3 4.8 5.2.7-3.8 3.7.9 5.2L12 16.4l-4.6 2.5.9-5.2L4.5 10l5.2-.7z',
  chevron: 'M9 6l6 6-6 6',
  hide: 'M4 12s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6zM4 4l16 16',
  shuffle: 'M4 7h3.5c4 0 5 10 9 10H20M4 17h3.5c1.3 0 2.3-1 3.100-2.3M13.400 9.300C14.200 8 15.200 7 16.500 7H20M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500',
};

export function h(tag, props, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'value') node.value = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(3)) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
  return node;
}

export function icon(name) {
  const box = document.createElement('template');
  box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
  return box.content.firstChild;
}

export const $ = s => document.querySelector(s);
export const iconButton = (name, label, onclick, extra = '') =>
  h('button', { type: 'button', class: 'icon-btn ' + extra, 'aria-label': label, title: label, onclick }, icon(name));

const hue = s => [...s].reduce((a, c) => (a * 31 + c.codePointAt(0)) % 360, 7);
const initials = s => (s.match(/[\p{L}\p{N}]+/gu) || ['?']).slice(0, 2).map(w => [...w][0]).join('').toUpperCase();

const seen = new Set(); // a picture shown once comes back at once, so drawing a screen again doesn't flash

export function poster(entry, big = false) {
  const box = h('span', { class: 'poster', style: `--hue:${hue(entry.title)}` }, h('b', null, initials(entry.title)));
  const src = entry.match && (big ? entry.match.big : entry.match.cover);
  if (src) {
    const known = seen.has(src);
    const img = h('img', { alt: '', class: known && 'in', loading: !known && 'lazy', decoding: known ? 'sync' : 'async', crossorigin: 'anonymous' });
    img.addEventListener('load', () => { img.classList.add('in'); seen.add(src); });
    img.addEventListener('error', () => img.remove());
    img.src = src;
    box.append(img);
  }
  return box;
}

export const FORMAT = { TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'Web', MUSIC: 'Music' };
export const details = (m, first = []) =>
  [...first, m?.year, FORMAT[m?.format], m?.episodes > 1 && m.episodes + ' ep'].filter(Boolean).join(' · ');

export function segmented(options, value, onPick, label) {
  const wrap = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  for (const [key, text] of Object.entries(options)) {
    wrap.append(h('button', {
      type: 'button', 'aria-pressed': String(key === value),
      onclick: ev => {
        for (const b of wrap.children) b.setAttribute('aria-pressed', String(b === ev.currentTarget));
        onPick(key);
      },
    }, text));
  }
  return wrap;
}

let toastTimer = 0;
export function toast(text, undo, label = 'Undo') {
  const box = $('#toast');
  box.replaceChildren(h('span', null, text), undo ? h('button', { onclick: () => { box.hidden = true; undo(); } }, label) : '');
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, undo ? 6000 : 3500);
}
export const tick = () => navigator.vibrate?.(12);

/** Rows rise in when a screen is opened, not each time something on it changes. */
export function enter(node) {
  node.classList.add('entering');
  clearTimeout(node.entered);
  node.entered = setTimeout(() => node.classList.remove('entering'), 700);
}

// Layers (search, sheets, other tabs) sit on the history, so the phone's Back button closes them.
const layers = [];
export function pushLayer(close) {
  layers.push(close);
  history.pushState({ depth: layers.length }, '');
}
export function popLayer() { if (layers.length) history.back(); }
addEventListener('popstate', () => layers.pop()?.());

let sheetOpen = false, sheetCleanup = null;
function hideSheet() {
  sheetOpen = false;
  $('#sheet').hidden = true;
  $('#sheet').classList.remove('still');
  document.body.classList.remove('locked');
  $('#panel').replaceChildren();
  sheetCleanup?.();
  sheetCleanup = null;
}
export function openSheet(title, body, { tall = false, onClose } = {}) {
  sheetCleanup?.();
  sheetCleanup = onClose || null;
  document.activeElement?.blur?.(); // drop the keyboard so the whole sheet shows
  const panel = $('#panel');
  panel.className = 'panel' + (tall ? ' tall' : '');
  panel.setAttribute('aria-label', title);
  panel.replaceChildren(
    h('div', { class: 'sheet-head' }, h('h2', null, title), iconButton('close', 'Close', closeSheet)),
    h('div', { class: 'sheet-body' }, body));
  if (!sheetOpen) {
    sheetOpen = true;
    $('#sheet').hidden = false;
    document.body.classList.add('locked');
    pushLayer(hideSheet);
  }
}
/** Lets the open sheet save what was typed before it is rebuilt. */
export function flushSheet() {
  sheetCleanup?.();
  sheetCleanup = null;
}
export function closeSheet() { if (sheetOpen) popLayer(); }
export const isSheetOpen = () => sheetOpen;
