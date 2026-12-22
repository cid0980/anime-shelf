// Bringing in a whole list: a pasted note, a text file, a Keep export or an Anime Shelf backup.
import { h, segmented, openSheet, closeSheet, toast } from '../ui/dom.js';
import { setPref } from '../ui/prefs.js';
import { planImport, buildImport, markParts, textFromFile } from '../lib/import.js';
import * as store from '../lib/store.js';
import * as posters from '../lib/posters.js';
import { restore } from './backup.js';

export function openImport(prefill = '') {
  let status = 'watched';
  const box = h('textarea', { class: 'field paste', rows: '8', placeholder: '1) First anime\n2) Second anime\n3) Third anime', 'aria-label': 'Your list' });
  box.value = prefill;
  const summary = h('div', { class: 'summary', role: 'status' });
  const go = h('button', { class: 'btn primary wide', disabled: true }, 'Add to shelf');
  let plan = null, timer = 0;

  function preview() {
    plan = planImport(box.value, store.all(), store.everything().filter(e => e.deleted));
    // Seasons and films of what is there already are only marked when the list is of things watched.
    if (status !== 'watched') plan = { ...plan, already: plan.already + plan.marks.length, marks: [] };
    const { parsed, fresh, repeated, already, marks } = plan;
    const numbers = fresh.map(x => x.n).filter(n => n !== null);
    summary.replaceChildren(...(parsed.length ? [
      h('p', null, h('strong', null, `${fresh.length} to add`),
        numbers.length ? ` · numbers ${Math.min(...numbers)} to ${Math.max(...numbers)}` : '',
        already ? ` · ${already} already on your shelf` : ''),
      fresh.length ? h('p', { class: 'note' }, `New: ${fresh.slice(0, 20).map(x => x.title).join(', ')}${fresh.length > 20 ? ` and ${fresh.length - 20} more` : ''}`) : '',
      marks.length ? h('p', { class: 'note' }, `Marked under anime you have, so your count stays the same: ${marks.slice(0, 4).map(m => m.part.t).join(', ')}${marks.length > 4 ? ` and ${marks.length - 4} more` : ''}`) : '',
      repeated.length ? h('p', { class: 'note' }, `Written twice (both are added, check them later under More): ${repeated.slice(0, 5).map(x => (x.n ? x.n + ') ' : '') + x.title).join(', ')}${repeated.length > 5 ? ` and ${repeated.length - 5} more` : ''}`) : '',
    ] : []));
    go.disabled = !fresh.length && !marks.length;
    go.textContent = fresh.length ? `Add ${fresh.length} to shelf` : marks.length ? `Mark ${marks.length} as watched` : 'Add to shelf';
  }

  box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(preview, 250); });
  go.addEventListener('click', () => {
    preview();
    if (!plan.fresh.length && !plan.marks.length) return;
    const marked = markParts(plan.marks);
    store.write(marked.after);
    const list = buildImport(plan.fresh, status, store.all(), store.freeId, store.make);
    store.write(list);
    const numbers = store.tidyNumbers();
    setPref('postersPaused', false);
    setPref('filter', 'all');
    closeSheet();
    toast(list.length ? `Added ${list.length} to your shelf${numbers.changed ? ', numbers put in order' : ''}` : `Marked ${plan.marks.length} as watched`, () => {
      numbers.undo();
      store.write([...list.map(e => ({ ...store.raw(e.id), deleted: true })), ...marked.before.map(e => ({ ...store.raw(e.id), also: e.also || [] }))]);
    });
    posters.restart();
  });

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
    h('p', { class: 'note' }, 'Paste your whole note, one anime per line. Your numbers are kept.'),
    box,
    h('button', { class: 'text-btn', onclick: () => file.click() }, 'Or choose a file'), file,
    h('p', { class: 'label' }, 'These are'),
    segmented({ watched: 'Watched', watching: 'Watching', planned: 'Planned' }, status, v => { status = v; preview(); }, 'These are'),
    summary, go,
  ], { tall: true });
  preview();
}
