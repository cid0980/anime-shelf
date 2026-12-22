// Totals, tidying up, copies of the list and settings.
import { h, $, icon, segmented, openSheet, toast, details, poster } from '../ui/dom.js';
import { prefs, setPref } from '../ui/prefs.js';
import { install, installed, canPrompt } from '../ui/install.js';
import { totals } from '../lib/stats.js';
import { duplicateGroups, needsCheck } from '../lib/shelf.js';
import * as store from '../lib/store.js';
import * as keep from '../lib/keep.js';
import * as posters from '../lib/posters.js';
import { openImport } from './importer.js';
import { openDetail } from './detail.js';
import { joinSheet, waiting } from './join.js';
import { backup, chooseBackup, copyText } from './backup.js';
import { openSync, syncStatus } from './sync.js';

const line = (title, hint, onclick) => h('button', { class: 'line', onclick },
  h('span', null, title, hint ? h('small', null, hint) : null), icon('chevron'));

export function duplicatesSheet() {
  const groups = duplicateGroups(store.all());
  openSheet('Possible duplicates', groups.length
    ? [h('p', { class: 'note' }, 'Same anime or same name. Remove the one you don’t need; different seasons can stay.'),
      groups.map(g => h('div', { class: 'group' }, g.map(e => h('div', { class: 'row' },
        h('button', { class: 'plain', onclick: () => openDetail(e.id) }, poster(e)),
        h('span', { class: 'text' }, h('span', { class: 'title' }, e.title), h('span', { class: 'meta' }, details(e.match, [e.n && '#' + e.n]))),
        h('button', { class: 'text-btn danger', onclick: () => {
          const old = store.remove(e.id), numbers = store.tidyNumbers();
          toast(`Removed ${old.title}`, () => { numbers.undo(); store.put({ ...old, deleted: false }); });
          duplicatesSheet();
        } }, 'Remove')))))]
    : [h('p', { class: 'note' }, 'No duplicates.')], { tall: true });
}

export function renderMore() {
  const view = $('#view-more');
  if (!view || view.hidden) return;
  const list = store.all();
  const t = totals(list);
  const tile = (value, label) => h('div', { class: 'tile' }, h('strong', null, value), h('span', null, label));
  const dupes = list.length ? duplicateGroups(list).length : 0;
  const missing = list.filter(e => e.tried && !e.match && !e.noPoster);
  const unsure = list.filter(needsCheck).length;
  const split = waiting().length;
  view.replaceChildren(
    h('div', { class: 'tiles' },
      tile(String(t.watched), 'watched'),
      tile(t.episodes.toLocaleString(), 'episodes'),
      tile(t.hours >= 48 ? `${Math.round(t.hours / 24)} days` : `${Math.round(t.hours)} h`, 'watching time'),
      tile(t.average ? t.average.toFixed(1) : '–', 'average score')),
    t.genres.length ? h('div', { class: 'genres' }, h('h3', null, 'You watch most'), t.genres.map(([g, n]) =>
      h('div', { class: 'bar-row' }, h('span', null, g), h('span', { class: 'meter' }, h('i', { style: `width:${(n / t.genres[0][1]) * 100}%` })), h('small', null, String(n))))) : '',
    h('h3', null, 'Sync'),
    line('Sync across phones', syncStatus(), openSync),
    h('h3', null, 'Your list'),
    line('Add your list', 'Paste a note or choose a file', () => openImport()),
    list.length ? line('Back up to a file', 'Keeps a copy outside the app', backup) : '',
    line('Restore a backup', '', chooseBackup),
    list.length ? line('Copy as text', 'Numbered, like your note', copyText) : '',
    dupes || missing.length || unsure || split ? h('h3', null, 'Tidy up') : '',
    split ? line('Saved in parts', `${split} anime to join`, joinSheet) : '',
    dupes ? line('Possible duplicates', `${dupes} to look at`, duplicatesSheet) : '',
    unsure ? line('Check posters', `${unsure} missing or possibly wrong`, () => { setPref('filter', 'check'); document.querySelector('[data-tab="shelf"]').click(); }) : '',
    missing.length ? line('Look for missing posters again', `${missing.length} without one`, () => {
      store.write(missing.map(e => ({ ...e, tried: false })));
      setPref('postersPaused', false);
      posters.restart();
      toast('Looking again');
    }) : '',
    h('h3', null, 'App'),
    installed() ? '' : line('Install on this phone', canPrompt() ? 'Opens like any other app' : '', install),
    h('div', { class: 'setting' }, h('span', null, 'Look'),
      segmented({ auto: 'Auto', light: 'Light', dark: 'Dark' }, prefs.theme, v => { setPref('theme', v); document.dispatchEvent(new Event('theme')); }, 'Look')),
    ...keep.history().map(e => h('p', { class: 'note small' }, `The phone ${e.fresh === false ? 'had lost changes' : 'cleared the app’s storage'}: ${new Date(e.at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. `
      + `${e.restored ? `${e.restored} came back from the spare copy` : 'No spare copy was left'}. Protected: ${e.persisted ? 'yes' : 'no'}${e.free != null ? `, ${e.free} GB free for apps` : ''}.`)),
    h('p', { class: 'note small' }, 'Your shelf is saved on this device, and online only if you sign in. Names are sent to AniList (anilist.co) to find posters and details.'));
}
