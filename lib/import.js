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
export function planImport(text, shelf) {
  const parsed = parseList(text);
  // A season or film of something watched is there too: "Naruto Shippuden" is Naruto's.
  const parts = shelf.filter(e => e.status === 'watched').flatMap(e => (e.parts || []).filter(p => isSeen(e, p)).flatMap(p => [p.t, p.r]));
  const have = new Set([...shelf.map(e => e.title), ...parts.filter(Boolean)].map(titleKey));
  const seen = new Set();
  const fresh = [], repeated = [];
  let already = 0;
  for (const x of parsed) {
    const k = titleKey(x.title);
    if (have.has(k)) { already++; continue; }
    if (seen.has(k)) repeated.push(x);
    seen.add(k);
    fresh.push(x);
  }
  return { parsed, fresh, repeated, already };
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
