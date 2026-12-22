// Her own page: ask Mahiru whether you have watched something. She answers from the shelf on this
// phone, and asks AniList only when the name isn't there, or to be sure what you meant.
import { searchLoosely } from '../lib/finder.js';
import { h, $, icon, poster, details, iconButton, openSheet, closeSheet, pushLayer, popLayer, toast } from '../ui/dom.js';
import { search, relationsFor } from '../lib/anilist.js';
import { families, isSeen, mainMedia, part } from '../lib/franchise.js';
import { normalize, plain, slim, pickMatch, tight, writtenAs } from '../lib/parse.js';
import { greeting, isRequest, isTitle, lookUp, partNamed, sameName, understand, withoutSeason } from '../lib/assistant.js';
import { duplicateGroups, findOnShelf, newSeasons, sorted, spelledOut, STATUS, tidyPlan } from '../lib/shelf.js';
import { seedsOf, suggest } from '../lib/suggest.js';
import { episodesOf, lengthOf, totals } from '../lib/stats.js';
import * as store from '../lib/store.js';
import * as posters from '../lib/posters.js';
import * as stories from '../lib/stories.js';
import { openDetail } from './detail.js';
import { prefs, setPref } from '../ui/prefs.js';
import { renderShelf } from './shelf.js';
import { openImport } from './importer.js';
import { joinNow, joinSheet, waiting } from './join.js';
import { duplicatesSheet } from './more.js';
import { addEntry, addPart, onShelf, openPreview } from './search.js';

let open = false;
let queue = Promise.resolve(); // one answer at a time, in the order asked
let pending = null;           // {yes, no}: what a typed "yes" or "no" would mean
let lastName = '';            // for "season 2?"
let nextPage = null;          // the rest of a long list, for "next"
let picked = '';
const shown = new Map();      // results on the page, to redraw when the shelf changes
const found = new Map();      // searches made this visit

const log = () => $('#chatLog');
const input = () => $('#chatInput');
const pause = ms => new Promise(done => setTimeout(done, ms));
const within = (promise, ms = 9000) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms))]);
const anyOf = list => list[Math.floor(Math.random() * list.length)];
const late = () => new Date().getHours() >= 22 || new Date().getHours() < 5;

// ---- what appears in the conversation

const toEnd = () => { log().scrollTop = log().scrollHeight; };
function show(node) {
  log().append(node);
  // A long answer starts at the top of the screen, so the yes or no is read first.
  if (node.offsetHeight > log().clientHeight * 0.75) node.scrollIntoView({ block: 'start' });
  else toEnd();
  return node;
}

/** Mahiru says something. `face` is her expression; strings become paragraphs. */
const say = (face, ...parts) => show(h('div', { class: 'msg her' },
  h('img', { src: `art/${face}.webp`, alt: '' }),
  h('div', { class: 'bubble' }, parts.flat().filter(Boolean).map(p => (typeof p === 'string' ? h('p', null, p) : p)))));
const lead = word => h('strong', { class: 'lead' }, word);

const typing = () => show(h('div', { class: 'msg her typing', 'aria-label': 'Looking' },
  h('img', { src: 'art/face.webp', alt: '' }), h('div', { class: 'bubble' }, h('i'), h('i'), h('i'))));

function ask(text, run) {
  log().querySelector('.intro')?.remove(); // her greeting picture makes way for the talk
  for (const old of log().querySelectorAll('.replies')) old.remove();
  show(h('div', { class: 'msg me' }, h('div', { class: 'bubble' }, text)));
  const sorry = err => {
    console.warn(err);
    say('face-no', 'I’m sorry, something went wrong. Could you ask me once more?');
  };
  // One answer that never comes must not silence all the ones after it.
  queue = queue.then(() => pause(220)).then(() => Promise.race([Promise.resolve().then(run).catch(sorry), pause(12000)]));
}

const options = (...list) => h('div', { class: 'replies' }, list.map(([text, run]) =>
  h('button', { type: 'button', class: 'reply', onclick: () => ask(text, () => { pending = null; return run(); }) }, text)));

// Somewhere else in the app: her page closes and that tab opens.
const toPage = (text, tab) => h('div', { class: 'replies' }, h('button', { type: 'button', class: 'reply', onclick: () => {
  addEventListener('popstate', () => document.querySelector(`.nav [data-tab="${tab}"]`).click(), { once: true });
  popLayer();
} }, text));

// ---- covers

const caption = (title, ...lines) => h('span', { class: 'text' }, h('span', { class: 'title' }, title), lines.filter(Boolean).map(l => h('span', { class: 'meta' }, l)));
const entryBits = e => [poster(e, true), caption(e.title, details(e.match, [e.n && '#' + e.n, STATUS[e.status]]), e.score && `You gave it ${e.score} out of 10`)];
const stamp = e => [e.title, e.n, e.status, e.score, e.match?.big].join('|');

/** An entry with its cover, large enough to recognise at a glance. */
function cover(e, small = false, onclick = () => openDetail(e.id)) {
  if (!e.match && !e.tried) settle(e.id);
  return h('button', { type: 'button', class: 'cover' + (small ? ' small' : ''), 'data-entry': e.id, 'data-stamp': stamp(e), onclick }, entryBits(e));
}

const mediaBits = media => {
  const m = slim(media), name = m.en || m.ro, have = onShelf(media);
  return [poster({ title: name, match: m }, true), caption(name, details(m), have ? `On your list${have.n ? ` · #${have.n}` : ''}` : media.why || 'Not on your list')];
};
/** The same for an anime found online. */
function mediaCard(media, small = false) {
  shown.set(String(media.id), media);
  return h('button', { type: 'button', class: 'cover' + (small ? ' small' : ''), 'data-media': media.id, onclick: () => preview(media) }, mediaBits(media));
}

/** A season or film that is new in something already watched. */
const partCard = ({ from, part: p }) => h('button', { type: 'button', class: 'cover small', 'data-open': from.id, onclick: () => openDetail(from.id) },
  poster({ title: p.t, match: { cover: p.c, big: p.c } }),
  caption(p.t, p.s === 'NOT_YET_RELEASED' ? 'Not out yet' : p.s === 'RELEASING' ? 'Airing now' : p.y && `Out since ${p.y}`, `New in ${from.title}`));

/** A title whose poster hasn't been looked for yet is looked up now, so that it can be shown. */
const looking = new Set();
async function settle(id) {
  if (looking.has(id) || !navigator.onLine) return;
  looking.add(id);
  try {
    const e = store.get(id);
    const best = e && pickMatch(e.title, await findOnline(e.title));
    const now = store.get(id);
    if (best?.sure && now && !now.match) store.write([{ ...now, tried: true, match: { ...slim(best.media), sure: true } }], { derived: true });
  } catch { /* the background job will find it later */ }
}

const KEPT = 'chat'; // sessionStorage: the conversation, while the app restarts itself for a new version

export function keepChat() {
  if (!log().querySelector('.msg.me')) return; // only her greeting: nothing to keep
  const copy = log().cloneNode(true);
  for (const node of copy.querySelectorAll('.replies, .typing')) node.remove();
  for (const node of copy.querySelectorAll('.cover')) node.classList.add('kept');
  for (const img of copy.querySelectorAll('.poster img')) img.classList.add('in');
  try { sessionStorage.setItem(KEPT, JSON.stringify({ html: copy.innerHTML, shown: [...shown] })); } catch { /* too long to keep */ }
}

function restoreChat() {
  let kept;
  try { kept = JSON.parse(sessionStorage.getItem(KEPT)); } catch { /* damaged: start afresh */ }
  sessionStorage.removeItem(KEPT);
  if (!kept) return false;
  log().innerHTML = kept.html; // the app's own elements, as they were before the restart
  for (const [id, media] of kept.shown) shown.set(id, media);
  refreshChat();
  toEnd();
  return true;
}

export function refreshChat() {
  for (const node of log().querySelectorAll('.cover[data-entry]')) {
    const e = store.get(node.dataset.entry);
    node.classList.toggle('gone', !e);
    if (e && node.dataset.stamp !== stamp(e)) {
      node.dataset.stamp = stamp(e);
      node.replaceChildren(...entryBits(e));
    }
  }
  for (const node of log().querySelectorAll('.cover[data-media]')) {
    const media = shown.get(node.dataset.media);
    if (media) node.replaceChildren(...mediaBits(media));
  }
}

// ---- looking things up online

async function findOnline(name) {
  const term = plain(name), key = term.toLowerCase();
  if (!found.has(key)) {
    const media = await within(searchLoosely(term, { search, enough: list => list.length > 0, limit: 8 }));
    found.set(key, media);
  }
  return found.get(key);
}

/** Every season and film of the story this anime belongs to. Someone is waiting, so it asks briskly. */
async function storyOf(media) {
  try { return (await within(families([media], ids => relationsFor(ids, { gap: 350 })), 15000)).get(media.id); } catch { return [media]; }
}
/** The entry it counts under, even when the list has another part of the story. */
const storyOwner = async media => onShelf(media) || (await storyOf(media)).map(onShelf).find(Boolean) || null;

/** The anime called exactly this, and the entry it counts under if the list has it. */
async function called(name) {
  const wait = typing();
  try {
    // Its own title, so that a nickname of something obscure doesn't make her doubt the obvious one.
    const media = (await findOnline(name)).find(m => isTitle(name, m));
    return media ? { media, owner: await storyOwner(media) } : {};
  } catch {
    return {};
  } finally {
    wait.remove();
  }
}
/** One that isn't on the list: "Naruto" when the list only has "Boruto". */
const namesake = async name => { const { media, owner } = await called(name); return media && !owner ? media : null; };

/** The list has it under its own entry, though perhaps not under this name. */
const onList = (media, owner) => (owner.match?.id === media.id || (!owner.match?.sure && writtenAs(media, owner.title))
  ? answer([owner], `You’ve watched it. On your list it’s “${owner.title}”.`)
  : answer([owner], null, part(media)));

// ---- answers

const WATCHED = ['You’ve watched this one. I hope it was a lovely one.', 'You have. It’s safe on your list.', 'You’ve already watched it. Did you like it, I wonder?'];

/** What the shelf says about the first of these; any others are listed after it. */
function answer(entries, line, named) {
  const [main, ...others] = entries.map(e => store.get(e.id)).filter(Boolean);
  if (!main) return say('face', 'That one isn’t on your list any more.');
  const more = others.length ? ['I also found these on your list:', ...others.slice(0, 4).map(e => cover(e, true))] : [];
  if (named && main.status !== 'planned') return aboutPart(main, named, more);
  if (main.status === 'planned') return say('face-maybe', lead('Not yet'), 'It’s waiting on your plan-to-watch list, so there’s something to look forward to.', cover(main), options(['I watched it now', () => finished(main.id)]), more);
  if (main.status === 'watching') return say('face-maybe', lead('Not finished'), 'You’re watching it now. Please don’t stay up too late, okay?', cover(main), more);
  if (main.status === 'dropped') return say('face-maybe', lead('Not quite'), 'You started it, but you set it aside. That’s all right.', cover(main), more);
  return say('face-yes', lead('Yes!'), line || anyOf(WATCHED), cover(main), more);
}

/** The question named one season or film of an anime on the list. */
function aboutPart(e, p, more = [], line = '') {
  if (p.s === 'NOT_YET_RELEASED') return say('face-maybe', lead('Not yet'), `“${p.t}” isn’t out yet. I’ll watch for it along with “${e.title}”.`, cover(e), more);
  if (e.status === 'watched' && isSeen(e, p)) return say('face-yes', lead('Yes!'), `“${p.t}” is part of “${e.title}”, and that’s on your list.`, cover(e), more);
  pending = {
    yes: () => { addPart(e, p.id); say('face-yes', 'Then I’ve marked it. Your count stays the same, it’s one anime.', cover(store.get(e.id))); },
    no: () => say('face', 'All right. It will wait for you in Seasons.'),
  };
  return say('face-maybe', lead('Hmm…'), line ? `${line} I haven’t marked it for you yet. Have you watched it?` : `“${e.title}” is on your list, but I haven’t marked “${p.t}” yet. Have you watched it?`, cover(e),
    options(['Yes, I have', pending.yes], ['Not yet', pending.no]), more);
}

function finished(id) {
  const e = store.get(id);
  if (!e) return;
  const done = { ...e, status: 'watched', n: e.n || store.nextNumber() };
  store.put(done);
  say('face-yes', `I’ve written it down as #${done.n}. I hope it was a good one.`, cover(done));
}

// Finished stays finished: watching it again, or saying it was dropped, doesn't undo that.
function moved(e, status) {
  if (e.status === 'watched') return say('face', status === 'watching' ? 'Your list already has it as watched. Enjoy it again.' : 'Your list has it as watched. Tap it if you want it marked as dropped.', cover(e));
  const next = { ...e, status };
  store.put(next);
  return say('face-yes', status === 'watching' ? 'Noted, you’re watching it now. Enjoy.' : 'All right, I’ve marked it as dropped.', cover(next));
}

/** She doesn't remove things from a sentence: she shows which one, and the button does it. */
function removing(name) {
  const { kind, entries } = lookUp(name, store.all());
  if (kind === 'none') return say('face', 'I don’t find that on your list, so there’s nothing to remove.');
  return say('face', 'Tap it, then press Remove. The numbers close up by themselves.', entries.slice(0, 5).map(e => cover(store.get(e.id), entries.length > 1)));
}

// "attack on titan movie": which films that anime has, and which of them are marked.
const FILM = /^(?:the )?(.+?) (?:movie|film)s?$/i;
const SEASONED = /\b(?:season|part|cour) ?\d+\b|\b\d+(?:st|nd|rd|th) season\b/i;
async function filmsAsked(name) {
  const film = name.match(FILM);
  if (!film || lookUp(name, store.all()).kind === 'exact') return false;
  const { kind, entries } = lookUp(film[1], store.all());
  if (kind !== 'exact' && kind !== 'partial') return false;
  const wait = typing();
  try { await stories.learn([entries[0]]); } catch { /* what is known already will do */ }
  wait.remove();
  const e = store.get(entries[0].id);
  const list = (e.parts || []).filter(p => p.f === 'MOVIE' && p.s !== 'NOT_YET_RELEASED' && p.id !== e.match?.id);
  if (!list.length) return e.match?.format === 'MOVIE' ? (answer(entries), true) : false; // "Your Name movie": it is the film
  lastName = film[1];
  const left = list.filter(p => !isSeen(e, p));
  const mark = p => () => { addPart(store.get(e.id), p.id); say('face-yes', `Marked “${p.t}”. Your count stays the same.`, cover(store.get(e.id))); };
  if (!left.length) say('face-yes', lead('Yes!'), list.length === 1 ? `You’ve watched its film, “${list[0].t}”.` : `All ${list.length} of its films are marked as watched.`, cover(e));
  else say('face-maybe', lead('Hmm…'), list.length === 1 ? `I haven’t marked its film “${left[0].t}” yet. Tap it if you’ve watched it.` : `${list.length - left.length} of its ${list.length} films are marked. Tap one you’ve watched:`, cover(e), options(...left.slice(0, 8).map(p => [p.t, mark(p)])));
  return true;
}

async function check(name) {
  lastName = name;
  if (await filmsAsked(name)) return;
  const { kind, entries, part: named } = lookUp(name, store.all());
  if (kind === 'exact') return answer(entries, null, named);
  if (kind === 'covered') return say('face-yes', lead('Yes!'), 'Your list says you’ve watched all of its seasons.', cover(entries[0]));
  if (kind === 'many') {
    return say('face-maybe', 'I found a few with that name. Which one did you mean?',
      entries.slice(0, 5).map(e => cover(e, true, () => ask(e.title, () => answer([e])))));
  }
  if (kind === 'partial') {
    const other = await namesake(name);
    if (!other) return answer(entries, named ? null : `You’ve watched “${entries[0].title}”.`, named);
    pending = { yes: () => confirmed(other), no: () => answer(entries) };
    return say('face-maybe', lead('Hmm…'), 'I’m not sure which one you meant. This is on your list:', cover(entries[0], true),
      'But this one by that name isn’t:', mediaCard(other, true), options(['The new one', pending.yes], ['The one on my list', pending.no]));
  }
  if (kind === 'close') {
    const near = entries.slice(0, 3);
    const { media, owner } = await called(name);
    if (owner) return onList(media, owner);
    const other = media;
    if (other) {
      offer(other, 'You haven’t watched it yet. Shall I add it for you?');
      return say('face-maybe', 'Or did you mean one of these, on your list?', near.map(e => cover(e, true, () => ask(e.title, () => answer([e])))));
    }
    pending = { yes: () => answer(near), no: () => lookOnline(name) };
    return say('face-maybe', lead('No'), 'I couldn’t find that exact name. I’m not sure, but did you mean this one?', near.map(e => cover(e, near.length > 1)),
      options(['Yes, that one', pending.yes], ['No, look it up', pending.no]));
  }
  return lookOnline(name);
}

/** "No", with the cover and the two ways of adding it. */
function offer(media, line) {
  pending = { yes: () => add(media, 'watched'), no: () => say('face', 'All right, I won’t add it.') };
  return say('face-no', lead('No'), line, mediaCard(media),
    options(['I watched it', () => add(media, 'watched')], ['Plan to watch', () => add(media, 'planned')]));
}

async function lookOnline(name) {
  const wait = typing();
  let media, top, owner = null;
  try {
    media = await findOnline(name);
    top = pickMatch(name, media)?.media || media[0];
    if (top) owner = await storyOwner(top);
  } catch {
    wait.remove();
    return say('face-no', lead('No'), 'It isn’t on your list.', navigator.onLine
      ? 'I couldn’t look it up online just now, I’m sorry. Please ask me again in a minute.'
      : 'You’re offline just now, so I can only look through your list.');
  }
  wait.remove();
  // "Can you sing?" is not a name she failed to find: say what she can do instead of guessing.
  if (isRequest(name) && !owner && !(top && (sameName(name, top) || pickMatch(name, media)?.sure))) return say('face-maybe', 'I’m sorry, I don’t know how to do that yet. These I can do:', options(...EXAMPLES));
  if (!top) return say('face-no', lead('No'), 'I couldn’t find it, not on your list and not online. Could you check the spelling for me?');
  const rest = media.filter(m => m !== top);
  if (owner) {
    // Another name for something on the list, one of its parts, or only something that sounds like it.
    if (sameName(name, top)) return onList(top, owner);
    pending = { yes: () => answer([owner]), no: () => others(rest) };
    return say('face-maybe', lead('Hmm…'), 'I’m not sure, did you mean this one? It’s on your list.', cover(owner),
      options(['Yes, that one', pending.yes], ['No, something else', pending.no]));
  }
  if (sameName(name, top)) return offer(top, 'You haven’t watched it yet. Shall I add it for you?');
  pending = { yes: () => confirmed(top), no: () => others(rest) };
  return say('face-no', lead('No'), 'It isn’t on your list. I’m not sure, did you mean this one?', mediaCard(top),
    options(['Yes, that one', pending.yes], ['No, something else', pending.no]));
}

function confirmed(media) {
  const have = onShelf(media);
  if (have) return answer([have]);
  pending = { yes: () => add(media, 'watched'), no: () => say('face', 'All right, I won’t add it.') };
  return say('face-no', 'Then no, you haven’t watched it yet. Shall I add it for you?',
    options(['I watched it', () => add(media, 'watched')], ['Plan to watch', () => add(media, 'planned')]));
}

function others(media) {
  if (!media.length) return say('face-no', 'I’m sorry. Could you type the name a little differently for me?');
  return say('face-maybe', 'Is it one of these, perhaps?', media.slice(0, 3).map(m => mediaCard(m, true)));
}

/** Adds the whole story as one anime, under the name of its first series. */
/** Adding from here looks for the whole story first: a new season joins its anime. */
const preview = media => openPreview(media, [media], status => add(media, status));

async function add(media, status) {
  const wait = typing();
  const members = await storyOf(media);
  wait.remove();
  const owner = members.map(onShelf).find(Boolean);
  if (owner) {
    const e = addPart(owner, media.id, status);
    if (media.id !== owner.match?.id) return say('face-yes', `It’s part of “${e.title}”, which is already on your list, so your count stays the same.`, cover(e));
    return say('face-yes', e.status !== owner.status ? `I’ve marked “${e.title}” as ${STATUS[e.status].toLowerCase()}.` : `“${e.title}” is already on your list.`, cover(e));
  }
  const main = mainMedia(members), m = slim(main);
  let e = addEntry(m.en || m.ro, status, { ...m, sure: true }, members.map(part));
  if (main.id !== media.id && status === 'watched') store.write([e = { ...store.get(e.id), also: [media.id] }]);
  return say('face-yes', status === 'watched'
    ? `Done. I’ve written it down as #${e.n}. Tell me how you liked it someday.`
    : status === 'planned' ? 'I’ve kept it on your plan-to-watch list for you.' : `Done. I’ve written it down as ${STATUS[status].toLowerCase()}.`, cover(e));
}

async function addByName(name, status) {
  lastName = name;
  if (status === 'watched' && await filmsAsked(name)) return;
  const known = lookUp(name, store.all());
  // A season named outright is that season, also when the anime's own name is only begun.
  const moving = status === 'watching' || status === 'dropped'; // then the beginning of one name is enough
  if (known.kind === 'exact' || known.kind === 'covered' || (known.kind === 'partial' && (known.part ? SEASONED.test(name) : moving && known.entries.length === 1))) {
    const e = store.get(known.entries[0].id);
    if (status === 'watched' && known.part && e.status === 'watched' && !isSeen(e, known.part)) {
      addPart(e, known.part.id);
      return say('face-yes', `Marked. “${known.part.t}” is part of “${e.title}”, so your count stays the same.`, cover(store.get(e.id)));
    }
    if (status === 'watched' && e.status !== 'watched') return finished(e.id);
    if ((status === 'watching' || status === 'dropped') && e.status !== status) return moved(e, status);
    return answer(known.entries, 'It’s already on your list.', known.part);
  }
  const wait = typing();
  let media = [];
  try { media = await findOnline(name); } catch { /* offline: offer to write the name down */ }
  wait.remove();
  const top = pickMatch(name, media)?.media || media[0];
  if (!top) {
    const asTyped = () => say('face-yes', 'Done, I wrote it down just as you typed it.', cover(addEntry(name, status)));
    pending = { yes: asTyped, no: () => say('face', 'All right.') };
    return say('face-maybe', `${navigator.onLine ? 'I couldn’t find it online' : 'You’re offline, so I can’t look it up'}. Shall I write the name down as you typed it?`, options(['Yes, add it', asTyped]));
  }
  if (sameName(name, top)) return add(top, status);
  const mine = onShelf(top); // only part of its name was said
  if (mine && moving) {
    pending = { yes: () => moved(store.get(mine.id), status), no: () => others(media.filter(m => m !== top)) };
    return say('face-maybe', 'Is this the one you mean?', cover(mine), options(['Yes, that one', pending.yes], ['No, something else', pending.no]));
  }
  pending = { yes: () => add(top, status), no: () => others(media.filter(m => m !== top)) };
  return say('face-maybe', status === 'planned' ? 'Shall I put this one on your plan-to-watch list?' : `Is this the one? I’ll add it as ${status}.`,
    mediaCard(top), options(['Yes, add it', pending.yes], ['No, not that one', pending.no]));
}

// Why the last number on the list and the count can differ.
function numbering(list) {
  const times = new Map();
  for (const e of list) if (e.n) times.set(e.n, (times.get(e.n) || 0) + 1);
  if (!times.size) return null;
  const top = Math.max(...times.keys()), unused = [], twice = [];
  for (let n = 1; n <= top; n++) if (!times.has(n)) unused.push(n); else if (times.get(n) > 1) twice.push(n);
  if (!unused.length && !twice.length) return null;
  const some = a => a.length > 4 ? `${a.slice(0, 4).join(', ')} and ${a.length - 4} more` : a.join(', ');
  const why = [unused.length && `${some(unused)} ${unused.length === 1 ? 'is' : 'are'} not used`, twice.length && `${some(twice)} ${twice.length === 1 ? 'is' : 'are'} used twice`];
  return `Your numbers go up to ${top}: ${why.filter(Boolean).join(', and ')}.`;
}

function count() {
  const list = store.all();
  const watched = list.filter(e => e.status === 'watched').length;
  const planned = list.filter(e => e.status === 'planned').length;
  const offers = [planned && ['Show plan to watch', () => listed({ status: 'planned' })],
    tidyPlan(list).length && ['Fix the numbers', renumber]].filter(Boolean);
  return say('face', `You’ve watched ${watched} anime so far.`,
    numbering(list),
    planned ? `${planned} more ${planned === 1 ? 'is' : 'are'} waiting on your plan-to-watch list.` : null,
    watched >= 100 ? 'That’s a lot of stories. Please remember to sleep, okay?' : null,
    offers.length ? options(...offers) : null);
}

/** "Fix my numbers": 1, 2, 3… with none missing or used twice. Shown first, changed on a tap. */
function renumber() {
  const plan = tidyPlan(store.all());
  if (!plan.length) return say('face-yes', 'Your numbers are in order: none missing, none used twice.');
  const changes = h('ol', { class: 'rows' }, plan.slice(0, 6).map(({ entry, to }) => h('li', null, h('button', { type: 'button', onclick: () => openDetail(entry.id) },
    h('b', null, `${to}.`), h('span', null, entry.title), h('small', null, `was ${entry.n}`)))));
  const change = () => {
    const numbers = store.tidyNumbers();
    toast('Numbers changed.', numbers.undo);
    return say('face-yes', 'Done. No number is missing or used twice now.');
  };
  return say('face-maybe', plan.length === 1 ? 'Only one number has to change:' : `${plan.length} numbers have to change:`,
    changes, plan.length > 6 ? `…and ${plan.length - 6} more, moving up or down to close the gaps.` : null, options([plan.length === 1 ? 'Change it' : 'Change them', change]));
}

function latest() {
  const [e] = store.all().filter(x => x.status === 'watched').sort((a, b) => (b.n ?? 0) - (a.n ?? 0) || b.added - a.added);
  if (!e) return say('face', 'You haven’t marked anything as watched yet.');
  return say('face-yes', 'This is the latest one on your list.', cover(e));
}

/** The list knows when something was added to it, not when it was watched. */
function onDay(day) {
  const from = new Date().setHours(0, 0, 0, 0) - (day === 'yesterday' ? 864e5 : 0);
  const list = store.all().filter(e => e.status === 'watched' && e.added >= from && e.added < from + 864e5);
  if (list.length) return page(sorted(list, 'new'), `You added ${list.length} ${day}:`);
  say('face', `Nothing was added ${day}.`);
  return latest();
}

async function newOnes() {
  return newSeasons(store.all(), new Set((await store.getMeta('hiddenSeasons')) || []));
}

// Films that are anime of their own, and those counted inside the series they belong to.
function films() {
  const list = store.all();
  const alone = list.filter(e => e.status === 'watched' && e.match?.format === 'MOVIE').length;
  const inside = list.reduce((n, e) => n + (e.parts || []).filter(p => p.f === 'MOVIE' && p.id !== e.match?.id && isSeen(e, p)).length, 0);
  return say('face', `You’ve watched ${alone} films on their own, and about ${inside} more that are counted inside their series.`);
}

function fromYear(year) {
  const list = store.all().filter(e => e.status === 'watched' && e.match?.year === year);
  if (!list.length) return say('face', `I don’t see anything from ${year} on your list.`);
  return page(sorted(list, 'new'), `${list.length} you’ve watched came out in ${year}:`);
}

/** Whether a season is out, or what else there is of one anime. */
async function released(name) {
  const film = name.match(/^(.+?) (?:movie|film)$/i);
  const base = film ? film[1] : withoutSeason(name) || name;
  const { kind, entries } = lookUp(base, store.all());
  if (kind !== 'exact' && kind !== 'partial') return check(name);
  lastName = base;
  const wait = typing();
  try { await stories.learn([entries[0]]); } catch { /* what is known already will do */ }
  wait.remove();
  const e = store.get(entries[0].id);
  if (!e.parts) {
    // Without a match (not found, or still waiting its turn) nothing is known of its films and seasons.
    if (!e.match) return say('face-maybe', e.tried ? `I couldn’t find “${e.title}” on AniList, so I can’t tell.` : `I haven’t looked up “${e.title}” yet, so I can’t tell. Ask me again once it has its poster.`, cover(e));
    if (film && e.match?.sure && e.match.format !== 'MOVIE') return say('face', `I don’t know of a film of “${e.title}”.`, cover(e));
    return check(name);
  }
  if (base !== name) {
    // "movie" means the newest film of it.
    const p = film ? (e.parts || []).filter(x => x.f === 'MOVIE').sort((a, b) => (b.y || 9999) - (a.y || 9999) || b.id - a.id)[0] : partNamed(e, name);
    if (!p && film) return say('face', `I don’t know of a film of “${e.title}”.`, cover(e));
    if (!p) return say('face-maybe', `I can’t tell which part of “${e.title}” that is. Open it to see the ones I know.`, cover(e));
    if (p.s === 'NOT_YET_RELEASED') return say('face-maybe', lead('Not yet'), `“${p.t}” isn’t out yet${p.y ? `, it’s expected in ${p.y}` : ''}.`, cover(e));
    const line = `“${p.t}” ${p.s === 'RELEASING' ? 'is airing now' : 'is out'}.`;
    return isSeen(e, p) ? say('face-yes', lead('Yes!'), `${line} You’ve watched it.`, cover(e)) : aboutPart(e, p, [], line);
  }
  const fresh = newSeasons([e], new Set((await store.getMeta('hiddenSeasons')) || []));
  if (!fresh.length) return say('face', `I don’t know of anything more of “${e.title}” that you haven’t seen.`, cover(e));
  const out = fresh.filter(x => x.part.s !== 'NOT_YET_RELEASED');
  return say(out.length ? 'face-yes' : 'face-maybe', out.length ? `There’s more of “${e.title}” that you haven’t marked:` : `Nothing new of “${e.title}” is out yet, but this is coming:`, (out.length ? out : fresh).slice(0, 4).map(partCard));
}

// ---- questions about all of it

const andList = list => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];
const GENRE_WORDS = { 'sci fi': 'sci-fi', 'mahou shoujo': 'magical girl' };
const genreWord = g => GENRE_WORDS[g] || g;
const hasGenre = (genres, wanted) => !!genres?.some(g => normalize(g) === wanted);

/** Episodes, hours, genres and scores, worked out as on More. */
function stats(about) {
  const t = totals(store.all());
  if (!t.watched) return say('face', 'You haven’t marked anything as watched yet.');
  const genres = t.genres.length ? `You watch ${andList(t.genres.slice(0, 3).map(g => g[0].toLowerCase()))} the most.` : null;
  if (about === 'genre') return say('face', genres || 'I don’t know your genres yet.', toPage('See more', 'more'));
  if (about === 'score') return say('face', t.average ? `Your average score is ${t.average.toFixed(1)} out of 10.` : 'You haven’t given any scores yet. Open one and tap its score.');
  return say('face', `About ${t.episodes.toLocaleString()} episodes: roughly ${Math.round(t.hours).toLocaleString()} hours, or ${Math.round(t.hours / 24)} days of anime.`, genres, toPage('See more', 'more'));
}

function longest() {
  const list = store.all().filter(e => e.status === 'watched').map(e => [e, lengthOf(e).episodes || episodesOf(e)]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  if (!list.length) return say('face', 'I don’t know how long any of yours are yet.');
  const [[e, n], ...rest] = list;
  return say('face-yes', `“${e.title}” is the longest, with about ${n.toLocaleString()} episodes.`, cover(e),
    rest.length ? `Next come ${andList(rest.slice(0, 3).map(([x, m]) => `${x.title} (${m.toLocaleString()})`))}.` : null);
}

function oldest() {
  const [e] = store.all().filter(x => x.status === 'watched' && x.match?.year).sort((a, b) => a.match.year - b.match.year);
  return e ? say('face-yes', `The oldest one you’ve watched is “${e.title}”, from ${e.match.year}.`, cover(e)) : say('face', 'I don’t know the years of yours yet.');
}

function scoredList(score) {
  const list = sorted(store.all().filter(e => e.score === score), 'new');
  return list.length ? page(list, `${list.length} you scored ${score}:`) : say('face', `You haven’t given ${score === 8 ? 'an' : 'a'} ${score} to anything yet.`);
}

async function airing() {
  const list = (await newOnes()).filter(x => x.part.s === 'RELEASING');
  if (!list.length) return say('face', 'Nothing more in your stories is airing just now, as far as I know.');
  return say('face-yes', list.length === 1 ? 'One is airing now in a story you know:' : `${list.length} are airing now in stories you know:`,
    list.slice(0, 5).map(partCard), toPage('Open Seasons', 'seasons'));
}

/** "How many episodes is Re:Zero?" */
function howLong(name) {
  const have = lookUp(name, store.all());
  const e = ['exact', 'covered', 'partial'].includes(have.kind) && have.entries.length === 1 ? have.entries[0] : null;
  const count = (title, n, more) => say('face-yes', `“${title}” has ${n.toLocaleString()} episodes${more}.`, cover(e));
  const p = e && partNamed(e, name); // one season or film of it was asked about
  if (p) return p.e || p.a ? count(p.t, p.e || p.a, p.e ? '' : ' so far') : check(name);
  const long = e && withoutSeason(name) === name && lengthOf(e);
  if (!long?.episodes) return check(name);
  return count(e.title, long.episodes, `${long.airing ? ' so far' : ''}${long.seasons > 1 ? ', across its seasons' : ''}`);
}

// ---- one anime, by message

let undoLast = null; // takes back the last score or note given by message

/** Does `then` with the entry meant, or asks which one. */
function oneOf(name, then, missing) {
  const { kind, entries } = lookUp(name, store.all());
  if (['exact', 'covered', 'partial'].includes(kind) && entries.length === 1) return then(store.get(entries[0].id));
  if (entries.length) return say('face-maybe', 'Which one do you mean? Tap it.', entries.slice(0, 4).map(e => cover(store.get(e.id), true, () => ask(e.title, () => then(store.get(e.id))))));
  return missing ? missing() : say('face-no', `I don’t find “${name}” on your list.`);
}

function keep(id, patch, said) {
  const e = store.get(id);
  if (!e) return say('face', 'That one isn’t on your list any more.');
  const before = Object.fromEntries(Object.keys(patch).map(k => [k, e[k]]));
  const next = { ...e, ...patch };
  store.put(next);
  undoLast = () => {
    const now = store.get(id);
    if (!now) return say('face', 'That one isn’t on your list any more.');
    store.put({ ...now, ...before });
    return say('face', 'Taken back.', cover({ ...now, ...before }));
  };
  return say('face-yes', said, cover(next), options(['Undo', undo]));
}

function undo() {
  const back = undoLast;
  undoLast = null;
  return back ? back() : say('face', 'There’s nothing of mine to take back. Right after a change there’s an Undo button at the bottom of the screen, or open the anime and change it.');
}

const rate = (name, score) => oneOf(name, e => {
  const give = n => keep(e.id, { score: n }, `Noted: ${n} out of 10 for “${e.title}”.`);
  return score ? give(score) : say('face', `What score out of 10 for “${e.title}”?`, options(...[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(n => [String(n), () => give(n)])));
});

const writeNote = (name, text) => oneOf(name, e => text
  ? keep(e.id, { note: e.note ? `${e.note}\n${text}` : text }, e.note ? 'Added to its note.' : 'Noted.')
  : say('face', `Tap “${e.title}” and write it under Note, or tell me “note for ${e.title}: …”.`, cover(e)));

const noteOf = name => oneOf(name, e => say('face', e.note ? `Your note on “${e.title}”: ${e.note}` : `There’s no note on “${e.title}” yet.`, cover(e)));

const scoreOf = name => oneOf(name, e => say('face', e.score ? `You gave “${e.title}” ${e.score} out of 10.` : `You haven’t scored “${e.title}” yet. Tell me “rate ${e.title} 8” and I’ll remember.`, cover(e)), () => check(name));

const whenOut = name => oneOf(name, e => {
  const p = partNamed(e, name), year = p ? p.y : e.match?.year;
  return year ? say('face', `“${p ? p.t : e.title}” came out in ${year}.`, cover(e)) : check(name);
}, () => check(name));

const about = name => oneOf(name, e => say('face', 'I don’t know the story well enough to tell it. Tap it, then “Open on AniList”.', cover(e)), () => check(name));

const HOW = {
  add: 'Tell me “add Frieren”, or open Search, type the name and tap Add.',
  remove: 'Open it and tap Remove at the bottom. An Undo button appears right after.',
  rate: 'Open it and tap a number under Your score, or tell me “rate Frieren 9”.',
  change: 'Open it: tap its name to change the name, or “Change poster” at the bottom.',
  backup: 'In More, “Back up to a file” keeps a copy, and “Copy as text” gives it numbered, like your note.',
  restore: 'In More, tap “Restore a backup” and pick the file.',
  sort: 'Tell me “sort by name” or “sort by score”, or use the sort button on your shelf.',
  import: 'In More, tap “Add your list” and paste your note. Only what’s new is added.',
  hide: 'In Seasons, tap “Hide” under it.',
  sync: 'In More, sign in with Google. Your list is then kept online too, the same on every phone.',
};
const HOW_ALSO = { delete: 'remove', score: 'rate', rename: 'change', edit: 'change', 'back up': 'backup', copy: 'backup', export: 'backup', paste: 'import', 'sign in': 'sync', signin: 'sync' };
const howTo = what => say('face', HOW[HOW_ALSO[what] || what]);

/** By genre if the word is one, else by the words in the names. */
function find(what, isGenre) {
  const all = store.all();
  const genre = normalize({ romantic: 'romance', funny: 'comedy', scifi: 'sci fi' }[what] || what);
  const of = all.filter(e => e.match?.genres?.some(g => normalize(g) === genre));
  if (of.length) return page(sorted(of, 'new'), `${of.length} of your anime are ${genreWord(what)}:`);
  if (isGenre) return say('face-maybe', `I don’t see any ${genreWord(what)} anime on your list.`);
  const { hits, close } = findOnShelf(what, all);
  if (hits.length && !close) return page(hits, hits.length === 1 ? 'I found this one:' : `${hits.length} with “${what}” in the name:`);
  return say('face-maybe', `I don’t find “${what}” in any name on your list.`);
}

async function pick() {
  const planned = store.all().filter(e => e.status === 'planned');
  if (planned.length) {
    const e = anyOf(planned.length > 1 ? planned.filter(x => x.id !== picked) : planned);
    picked = e.id;
    return say('face', 'How about this one? You kept it on your plan-to-watch list.', cover(e), planned.length > 1 ? options(['Another one', pick]) : null);
  }
  const list = (await newOnes()).filter(x => x.part.s !== 'NOT_YET_RELEASED');
  if (list.length) return say('face', 'Your plan-to-watch list is empty, but there’s something new in a story you know.', partCard(anyOf(list)));
  return suggestions();
}

// ---- something new to watch

let ideas = []; // what is left of the last suggestions

/** `like`: a title to find more of; `genre`: that kind only. Without them, from everything on the list. */
async function suggestions(like, genre) {
  const wait = typing();
  let seeds;
  try {
    if (like) {
      const have = lookUp(like, store.all());
      let e = have.kind === 'exact' || have.kind === 'covered' ? have.entries.find(x => x.match?.sure) : null;
      if (!e) {
        const media = await findOnline(like), top = pickMatch(like, media)?.media || media[0];
        if (top) e = { id: 'like', title: top.title.english || top.title.romaji, match: { ...slim(top), sure: true } };
      }
      if (!e) return say('face-no', `I couldn’t find “${like}”, so I can’t find more like it.`);
      seeds = [e];
      like = e.title;
    }
    if (genre) seeds = seedsOf(store.all().filter(e => hasGenre(e.match?.genres, genre)));
    ideas = await within(suggest(store.all(), seeds), 15000);
    if (genre) ideas = ideas.filter(x => hasGenre(x.media.genres, genre));
  } catch {
    return say('face-no', 'I can’t reach AniList just now. Please ask me again in a little while.');
  } finally { wait.remove(); }
  if (!ideas.length) return say('face-maybe', like ? `I don’t know another like “${like}” that you haven’t seen.` : `I couldn’t think of anything new${genre ? ` in ${genreWord(genre)}` : ''} just now. Ask me again later?`);
  return showIdeas(like, genre);
}

function showIdeas(like, genre) {
  const three = ideas.splice(0, 3);
  return say('face-yes', like ? `If you liked “${like}”, you might like these:` : genre ? `Some ${genreWord(genre)} you haven’t seen, that I think you’d like:` : 'You haven’t seen these, and I think you’d like them:',
    three.map(({ media, from }) => mediaCard(like ? media : { ...media, why: `Because you watched ${from.title}` }, true)),
    ideas.length ? options(['Show me more', () => showIdeas(like, genre)]) : null);
}

async function seasons() {
  const list = await newOnes();
  if (!list.length) return say('face', 'Nothing new just now. I’ll keep an eye out for you.');
  return say('face-yes', list.length === 1 ? 'There’s one new thing in what you’ve watched.' : `There are ${list.length} new things in what you’ve watched.`,
    list.slice(0, 3).map(partCard), toPage(list.length > 3 ? `See all ${list.length} in Seasons` : 'Open Seasons', 'seasons'));
}

// ---- parts of the list

const ORDERS = { az: 'by name, A to Z', score: 'by your score', year: 'by release year', new: 'with the newest number first', old: 'with the oldest number first' };
function sortShelf(by) {
  if (!by) return say('face', 'In which order?', options(...Object.entries({ az: 'By name', new: 'Newest first', score: 'By score', year: 'By year' }).map(([key, text]) => [text, () => sortShelf(key)])));
  setPref('sort', by);
  renderShelf();
  return say('face-yes', `Done. Your shelf is now in order ${ORDERS[by]}.`, toPage('Open Shelf', 'shelf'));
}

const PAGE = 50;
const rows = list => h('ol', { class: 'rows' }, list.map(e => h('li', null, h('button', { type: 'button', onclick: () => openDetail(e.id) },
  h('b', null, e.n ? `${e.n}.` : '·'), h('span', null, e.title), e.score ? h('small', null, `${e.score}/10`) : null))));

/** A long list arrives fifty at a time. */
function page(list, heading, from = 0) {
  const part = list.slice(from, from + PAGE), left = list.length - from - part.length;
  nextPage = left > 0 ? () => page(list, heading, from + PAGE) : null;
  return say('face', from ? null : heading, rows(part), left > 0 ? options([`Next ${Math.min(PAGE, left)}`, nextPage]) : null);
}

// "What is 797?" A name that begins with the number, such as 86, is mentioned too.
function atNumber(n) {
  const list = store.all();
  const here = list.filter(e => e.n === n);
  const named = list.filter(e => e.n !== n && (normalize(e.title).split(' ')[0] === String(n) || normalize(e.title) === 'no ' + n));
  const also = named.length ? ['There’s also this, by name:', rows(named)] : [];
  if (here.length === 1) return say('face', `Number ${n} is ${here[0].title}.`, cover(here[0]), ...also);
  if (here.length) return say('face', `${here.length} anime have number ${n}:`, rows(here), ...also, options(['Fix the numbers', renumber]));
  if (named.length) return say('face', `Nothing has number ${n}, but this is called that:`, rows(named));
  const top = Math.max(0, ...list.map(e => e.n || 0));
  return say('face-maybe', top ? `Nothing on your list has number ${n}. Your numbers go up to ${top}.` : 'Nothing on your list is numbered yet.');
}

function listed({ from, to, first, last, status, top }) {
  const all = store.all();
  const numbered = sorted(all.filter(e => e.n), 'old');
  if (from !== undefined) {
    const list = numbered.filter(e => e.n >= from && e.n <= to);
    if (!list.length) return say('face-maybe', numbered.length ? `There’s nothing numbered ${from} to ${to}. Your numbers go from ${numbered[0].n} to ${numbered.at(-1).n}.` : 'Nothing on your list is numbered yet.');
    return page(list, list.length === 1 ? `Here is number ${list[0].n}.` : `Here are numbers ${from} to ${to}.`);
  }
  if (first !== undefined || last !== undefined) {
    const list = first !== undefined ? numbered.slice(0, first) : numbered.slice(-last || numbered.length).reverse();
    if (!list.length || first === 0 || last === 0) return say('face', 'There’s nothing numbered to show.');
    return page(list, first !== undefined ? `Your first ${list.length}.` : `Your last ${list.length}, newest first.`);
  }
  if (top) {
    const list = sorted(all.filter(e => e.score), 'score').slice(0, 20);
    return list.length ? page(list, 'The ones you scored highest.') : say('face', 'You haven’t given any scores yet. Open one and tap its score.');
  }
  if (status) {
    const list = sorted(all.filter(e => e.status === status), 'new');
    const none = { planned: 'Your plan-to-watch list is empty.', watching: 'You aren’t watching anything just now.', dropped: 'You haven’t dropped anything.' };
    const some = { planned: 'waiting on your plan-to-watch list', watching: 'being watched now', dropped: 'set aside' };
    return list.length ? page(list, `${list.length} ${some[status]}:`) : say('face', none[status]);
  }
  const list = sorted(all, 'old');
  return list.length ? page(list, `Your whole list, ${list.length} in all. Say “list 100 to 150” to jump.`) : say('face', 'Your list is still empty.');
}

/** What may be there twice: one anime written twice, or parts of one anime saved apart. */
function duplicates() {
  const parts = waiting();
  const inParts = new Set(parts.map(g => g.map(e => e.id).sort().join()));
  const twice = duplicateGroups(store.all()).filter(g => !inParts.has(g.map(e => e.id).sort().join()));
  const total = store.all().length;
  if (!twice.length && !parts.length) return say('face-yes', `I checked all ${total}. Nothing is on your list twice.`);
  const groups = list => list.slice(0, 5).map(g => rows(g));
  return say('face-maybe',
    twice.length ? [`${twice.length === 1 ? 'One name looks' : `${twice.length} names look`} saved twice:`, ...groups(twice), twice.length > 5 ? `…and ${twice.length - 5} more.` : null] : null,
    parts.length ? [`${parts.length === 1 ? 'One anime is' : `${parts.length} anime are`} saved in parts (seasons or films apart):`, ...groups(parts), parts.length > 5 ? `…and ${parts.length - 5} more.` : null] : null,
    h('div', { class: 'replies' },
      twice.length ? h('button', { type: 'button', class: 'reply', onclick: () => duplicatesSheet() }, 'Review and remove') : null,
      parts.length ? h('button', { type: 'button', class: 'reply', onclick: () => joinSheet() }, 'Join the parts') : null));
}

/** "Join naruto movies": the parts saved apart, with a button that makes each story one anime. */
async function joining(name) {
  const words = normalize(name).split(' ').filter(Boolean);
  const about = g => {
    const titles = g.flatMap(e => [e.title, e.match?.en, e.match?.ro].filter(Boolean));
    return words.every(w => titles.some(t => normalize(t).includes(w))) || titles.some(t => tight(t).includes(tight(name)));
  };
  // Which seasons and films belong together is read in the background; what is asked about is read now.
  // Her answers go one at a time, so a slow lookup must not hold up the questions that follow.
  const mine = () => (words.length ? store.all().filter(e => about([e])) : []);
  if (mine().some(e => !e.match && !e.tried) || stories.unread().some(e => words.length && about([e]))) {
    const job = (async () => {
      await Promise.all(mine().filter(e => !e.match && !e.tried).slice(0, 10).map(e => settle(e.id)));
      await stories.learn(stories.unread().filter(e => about([e])));
    })(), wait = typing();
    try { await within(job, 6000); }
    catch {
      job.then(() => joinAnswer(words, about), () => say('face-maybe', 'I couldn’t look up its seasons just now. Please ask me again in a minute.'));
      return say('face', 'Looking that up is taking long. I’ll tell you here when I have it.');
    } finally { wait.remove(); }
  }
  return joinAnswer(words, about);
}

function joinAnswer(words, about) {
  const groups = waiting().filter(g => !words.length || about(g));
  const matching = posters.status().waiting, reading = words.length ? 0 : stories.unread().length;
  if (reading) stories.start();
  if (matching && !prefs.postersPaused) posters.start(); // in case it had stopped
  const still = matching && prefs.postersPaused ? `${matching} of your titles aren’t looked up yet because posters are paused. Tap Resume on the shelf, then ask me again.`
    : matching ? `I’m still looking up ${matching} of your titles (about ${Math.ceil(matching / 20) + 1} minutes with the app open), and only those found can be joined. Ask me again after that.`
    : reading ? `I’m still reading the seasons and films of ${reading} anime, so there may be more. Ask me again in a few minutes.` : null;
  // No seasons or films to join, but the same name may be on the list twice.
  const twice = words.length && !groups.length ? duplicateGroups(store.all()).filter(about) : [];
  if (twice.length) return say('face-maybe', 'I don’t see a season or film of it to join, but the name is saved twice:', ...twice.slice(0, 5).map(g => rows(g)), still,
    h('div', { class: 'replies' }, h('button', { type: 'button', class: 'reply', onclick: () => duplicatesSheet() }, 'Review and remove')));
  if (!groups.length) return say('face', words.length ? 'I don’t find parts of that saved apart.' : 'I don’t find anything saved apart.', still);
  const join = () => {
    const fewer = joinNow(groups);
    say('face-yes', `Done. ${fewer === 1 ? 'One entry' : `${fewer} entries`} joined into ${groups.length === 1 ? 'its anime' : 'their anime'}.`);
  };
  const buttons = options([groups.length === 1 ? 'Join them' : `Join all ${groups.length}`, join]);
  buttons.append(h('button', { type: 'button', class: 'reply', onclick: () => joinSheet() }, 'Check one by one'));
  return say('face-maybe', groups.length === 1 ? 'These are one anime, saved apart:' : `${groups.length} anime are saved in parts:`,
    ...groups.slice(0, 5).map(g => rows(g)), groups.length > 5 ? `…and ${groups.length - 5} more.` : null, still, buttons);
}

const EXAMPLES = [['How many have I watched?', count], ['What did I watch last?', latest], ['Pick one for me', pick], ['Any new seasons?', seasons], ['Any duplicates?', duplicates], ['Suggest something new', () => suggestions()]];
const help = () => say('face', 'Tap All below to see everything I can do. Or ask in your own words. A name is enough, or “did I watch Frieren?”, “suggest something”, “anime like Frieren”, “what is 12?”, “list 10 to 50”, “any duplicates?”, or “add Frieren to my list”.', options(...EXAMPLES));

const SMALL_TALK = {
  greet: () => `${greeting()}. ${late() ? 'It’s late, you know. ' : ''}What shall I look up for you?`,
  thanks: () => 'You’re very welcome. I’m always happy to help.',
  bye: () => (late() ? 'Good night. Sleep well, please.' : 'See you soon. Take care of yourself, okay?'),
  howareyou: () => 'I’m well, thank you for asking. And you? Have you eaten properly today?',
  who: () => 'I’m Mahiru. I look after your anime list: ask me whether you’ve watched something, or what to watch next.',
  compliment: () => 'Th-thank you… you’ll make me shy. Shall we get back to your list?',
};

// "jjk" is "jujutsu kaisen" from here on, unless something on the list is written that way.
const meant = s => (s && !store.all().some(e => tight(e.title) === tight(s)) && spelledOut(s)) || s;

async function handle(text) {
  const asked = understand(text);
  const { intent, status } = asked;
  const name = meant(asked.name), parts = asked.parts?.map(meant);
  const waiting = pending;
  pending = null;
  if (intent === 'yes') return waiting ? waiting.yes() : say('face', 'Hm? Yes to what, I wonder. Ask me about an anime.');
  if (intent === 'no') return waiting ? waiting.no() : say('face', 'All right.');
  if (SMALL_TALK[intent]) return say(intent === 'compliment' ? 'face-maybe' : 'face', SMALL_TALK[intent]());
  if (intent === 'help') return help();
  if (intent === 'count') return count();
  if (intent === 'films') return films();
  if (intent === 'sort') return sortShelf(asked.by);
  if (intent === 'year') return fromYear(asked.year);
  if (intent === 'out') return name || lastName ? released(name || lastName) : say('face', 'Which anime do you mean?');
  if (intent === 'wipe') return say('face', 'I won’t wipe your list from a message, so nothing is lost by a slip. To take one off, open it and press Remove.');
  if (intent === 'find') return find(asked.what, asked.genre);
  if (intent === 'stats') return stats(asked.about);
  if (intent === 'longest') return longest();
  if (intent === 'oldest') return oldest();
  if (intent === 'scored') return scoredList(asked.score);
  if (intent === 'airing') return airing();
  if (intent === 'length') return howLong(asked.name);
  if (intent === 'howto') return howTo(asked.what);
  if (intent === 'undo') return undo();
  if (intent === 'rate') return rate(asked.name, asked.score);
  if (intent === 'note') return writeNote(asked.name, asked.text);
  if (intent === 'noteOf') return noteOf(asked.name);
  if (intent === 'scoreOf') return scoreOf(asked.name);
  if (intent === 'when') return whenOut(asked.name);
  if (intent === 'about') return about(asked.name);
  if (intent === 'last') return latest();
  if (intent === 'day') return onDay(asked.day);
  if (intent === 'pick') return pick();
  if (intent === 'suggest') return suggestions(name, asked.genre);
  if (intent === 'seasons') return seasons();
  if (intent === 'duplicates') return duplicates();
  if (intent === 'renumber') return renumber();
  if (intent === 'join') return joining(name);
  if (intent === 'list') return listed(asked);
  if (intent === 'number') return atNumber(asked.n);
  if (intent === 'more') return nextPage ? nextPage() : say('face', 'There’s nothing more to show just now.');
  if (intent === 'add') return addByName(name, status);
  if (intent === 'remove') return removing(name);
  if (intent === 'follow') return lastName ? check(`${withoutSeason(lastName)} ${name}`) : say('face', 'Which anime do you mean?');
  if (!name) return say('face', 'Which anime do you mean? Tell me its name, please.');
  // "did I watch Monster and Mushishi" is two questions, unless the whole thing is one title
  const whole = lookUp(name, store.all()).kind;
  if (parts && (whole === 'none' || whole === 'close') && parts.some(p => ['exact', 'partial', 'covered'].includes(lookUp(p, store.all()).kind))) {
    for (const one of parts) await check(one);
    return;
  }
  return check(name);
}

// ---- everything she can do

// What is written on each is what can be typed, so the words are learnt along the way.
// A third value fills the box instead, for the ones that need a name or a number.
const DEEDS = {
  'Look up': [['Did I watch…', 'Is it on your list', 'Did I watch '], ['What is…', 'Which anime has a number', 'What is '], ['Which anime has…', 'A word or a genre', 'Which anime has '], ['List…', 'Such as 10 to 50', 'List '], ['How many?', 'Watched so far']],
  'What next': [['Suggest something', 'New, from what you liked'], ['Anime like…', 'Similar to one you name', 'Anime like '], ['Pick one for me', 'From plan to watch'], ['Any new seasons?', 'Of your anime']],
  'Your list': [['Last watched', 'The newest one'], ['Top rated', 'By your scores'], ['What am I watching?', 'Not finished yet'], ['Plan to watch list', 'Kept for later']],
  'Change it': [['Add…', 'As watched', 'Add '], ['Plan to watch…', 'Save for later', 'Plan to watch '], ['Fix my numbers', 'No gaps or repeats'], ['Any duplicates?', 'Saved twice'], ['Join my list', 'Seasons and films']],
};

function showAll() {
  const run = (text, fill) => () => {
    closeSheet();
    if (!fill) return send(text);
    input().value = fill;
    input().focus();
  };
  openSheet('What I can do', Object.entries(DEEDS).map(([group, list]) => h('section', { class: 'deeds' }, h('h3', null, group),
    list.map(([text, hint, fill]) => h('button', { type: 'button', class: 'deed', onclick: run(text, fill) }, h('b', null, text), h('small', null, hint))))));
}

// ---- the page

function send(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t) ask(t, () => handle(t));
}

function intro() {
  log().append(h('div', { class: 'intro' }, h('img', { src: 'art/sit.webp', alt: '' })));
  if (!store.all().length) return say('face', 'Hello. Your list is still empty. Would you like to paste it in? Then I can check it for you.', options(['Paste my list', () => openImport()]));
  say('face', `${greeting()}. Ask me if you’ve watched something, and I’ll look through your list for you.`, 'Like “did I watch Frieren?”, or only the name. I can also suggest something new.');
}

function hide() {
  open = false;
  input().blur();
  $('#chatView').hidden = true;
  document.body.classList.remove('chatting');
}

export function openChat(text = '') {
  if (!open) {
    open = true;
    $('#chatView').hidden = false;
    document.body.classList.add('chatting');
    pushLayer(hide);
  }
  if (log().childElementCount) toEnd();
  else if (!restoreChat()) intro();
  if (text) send(text);
}

export function setupChat() {
  $('#chatView .chat-head').prepend(iconButton('back', 'Back', popLayer));
  $('#chatForm button').append(icon('send'));
  $('#chatForm').addEventListener('submit', ev => {
    ev.preventDefault();
    send(input().value);
    input().value = '';
    input().focus();
  });
  // Covers brought back after a restart have lost their own tap.
  log().addEventListener('click', ev => {
    const node = ev.target.closest('.cover.kept');
    if (node?.dataset.entry || node?.dataset.open) openDetail(node.dataset.entry || node.dataset.open);
    else if (node && shown.has(node.dataset.media)) preview(shown.get(node.dataset.media));
  });
  // The keyboard takes half the screen: keep the latest message in sight.
  addEventListener('resize', () => { if (open) toEnd(); });
  const start = () => { input().value = 'Did I watch '; input().focus(); };
  const quick = [['Did I watch…', start], ...[['Suggest', 5], ['How many?', 0], ['Last watched', 1], ['Pick one', 2], ['New seasons', 3], ['Duplicates', 4]]
    .map(([text, i]) => [text, () => ask(EXAMPLES[i][0], EXAMPLES[i][1])])];
  $('#chatQuick').append(...quick.map(([text, run]) => h('button', { type: 'button', class: 'chip', onclick: run }, text)));
  $('#chatAll').prepend(icon('grid'));
  $('#chatAll').addEventListener('click', showAll);
}
