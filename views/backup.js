// Copies of the shelf outside the app.
import { h, openSheet, closeSheet, toast } from '../ui/dom.js';
import { STATUS, sorted } from '../lib/shelf.js';
import * as store from '../lib/store.js';
import * as posters from '../lib/posters.js';

export function backup() {
  const data = { app: 'anime-shelf', version: 1, exported: new Date().toISOString(), entries: store.all() };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = h('a', { href: url, download: `anime-shelf-backup-${data.exported.slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast(`Backup of ${data.entries.length} saved to Downloads`);
}

/** Adds what the file has; an entry changed more recently here wins. */
export function restore(data) {
  const list = (Array.isArray(data?.entries) ? data.entries : [])
    .filter(e => e && typeof e.id === 'string' && typeof e.title === 'string' && STATUS[e.status]);
  const newer = list.filter(e => { const cur = store.raw(e.id); return !cur || cur.deleted || (e.updated || 0) > (cur.updated || 0); });
  store.write(newer.map(e => ({ ...e, deleted: false })));
  store.tidyNumbers(); // one removed since the backup comes back with a number that another now has
  closeSheet();
  toast(list.length ? `Restored ${newer.length} from the backup` : 'That file has no shelf in it');
  posters.start();
}

export function chooseBackup() {
  const file = h('input', { type: 'file', accept: '.json,application/json' });
  file.addEventListener('change', async () => {
    try { restore(JSON.parse(await file.files[0].text())); } catch { toast('That file isn’t an Anime Shelf backup'); }
  });
  file.click();
}

export async function copyText() {
  const text = sorted(store.all().filter(e => e.status === 'watched'), 'old').map(e => `${e.n}) ${e.title}`).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    toast('Your numbered list is copied');
  } catch {
    const box = h('textarea', { class: 'field paste', rows: '12', readonly: true });
    box.value = text;
    openSheet('Your list', [box], { tall: true });
    box.select();
  }
}
