// A second copy of the list in another part of the phone's storage, because a phone has been seen to clear the
// app's database. The list comes back from it at once, without internet.
const COPY = 'anime-shelf:copy', LOG = 'anime-shelf:log';

const read = key => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } };
const put = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

export const copy = () => read(COPY);
/** What can be looked up again is left out if there is no room for it. */
export const keepCopy = entries => put(COPY, entries) || put(COPY, entries.map(({ parts, ...rest }) => rest));

/** Times the database was found cleared, the latest five. */
export const history = () => read(LOG);
export const note = event => put(LOG, [...history(), { at: Date.now(), ...event }].slice(-5));
