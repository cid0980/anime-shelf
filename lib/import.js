// Turning pasted text or a file into shelf entries. No DOM here.
import { parseList } from './parse.js';
import { titleKey } from './keys.js';
import { isSeen } from './franchise.js';

export function textFromFile(content) {
  try {
    const data = JSON.parse(content);
    if (data?.app === 'anime-shelf') return { backup: data };
    // Google Keep exports one JSON file per note.
    const text = [].concat(data).map(n => n.textContent || (n.listContent || []).map(x => x.text).join('\n') || '').join('\n');
    if (text.trim()) return { text };
  } catch { /* a plain text file */ }
  return { text: content };
}

/** What importing this text would do. Lines already on the shelf are left alone. */
/** `gone`: removed entries, for the names that live on inside another anime since the two were joined. */
export function planImport(text, shelf, gone = []) {
  const parsed = parseList(text);
  // A season or film of something watched is there too: "Naruto Shippuden" is Naruto's. Spaces don't
  // matter ("Dandadan" is "DAN DA DAN"), and a season may be written without its subtitle.
  const key = t => titleKey(t).replace(/ /g, '');
  const have = new Set(shelf.map(e => key(e.title)));
  const inside = new Map();
  for (const e of shelf) {
    if (e.status !== 'watched') continue;
    for (const p of e.parts || []) {
      for (const t of [p.t, p.r].filter(Boolean)) {
        const head = t.split(/:\s+/)[0];
        for (const name of SEASON.test(head) ? [t, head] : [t]) inside.set(key(name), { entry: e, part: p });
      }
    }
  }
  const under = new Set(shelf.filter(e => e.status === 'watched').flatMap(e =>
    [e.match?.id, ...(e.also || []), ...(e.parts || []).filter(p => isSeen(e, p)).map(p => p.id)]).filter(Boolean));
  for (const e of gone) if (under.has(e.match?.id)) have.add(key(e.title));
  const seen = new Set();
  const fresh = [], repeated = [], marks = new Map();
  let already = 0;
  for (const x of parsed) {
    if (have.has(key(x.title))) { already++; continue; }
    const found = inside.get(key(x.title));
    if (found && found.part.s !== 'NOT_YET_RELEASED') {
      if (isSeen(found.entry, found.part)) already++;
      else marks.set(found.part.id, found);
      continue;
    }
    const k = titleKey(x.title);
    if (seen.has(k)) repeated.push(x);
    seen.add(k);
    fresh.push(x);
  }
  return { parsed, fresh, repeated, already, marks: [...marks.values()] };
}

const SEASON = /\b(season \d+|\d+(st|nd|rd|th) season|part \d+)\b/i;

/** The entries to save so that these seasons and films count as watched, and how they were before. */
export function markParts(marks) {
  const before = new Map(), after = new Map();
  for (const { entry, part } of marks) {
    before.set(entry.id, entry);
    const next = after.get(entry.id) || entry;
    after.set(entry.id, { ...next, also: [...new Set([...(next.also || []), part.id])] });
  }
  return { after: [...after.values()], before: [...before.values()] };
}

export function buildImport(fresh, status, shelf, freeId, make) {
  const taken = new Set();
  let top = shelf.reduce((m, e) => Math.max(m, e.n || 0), 0);
  const now = Date.now();
  return fresh.map((x, i) => {
    let n = x.n;
    if (status === 'watched') { n = x.n ?? top + 1; top = Math.max(top, n); }
    const id = freeId(x.title, taken);
    taken.add(id);
    return { ...make({ id, title: x.title, n, status }), added: now + i };
  });
}
