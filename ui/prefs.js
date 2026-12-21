const KEY = 'anime-shelf:prefs';
export const prefs = { filter: 'all', sort: 'new', layout: 'list', theme: 'auto', postersPaused: false, sync: false };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* keep the defaults */ }
export function setPref(key, value) {
  prefs[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* not essential */ }
}
