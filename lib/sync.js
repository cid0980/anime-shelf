// Two-way sync between the shelf on this device and a copy online.
// The newer change to an entry wins; removals travel as entries marked deleted.

/** A local change: newer than what it replaces even if the clock lags, and waiting to be sent. */
export const stamped = (item, before, now = Date.now()) =>
  ({ ...item, updated: Math.max(now, (before?.updated || 0) + 1), dirty: true });

const bare = ({ dirty, ...entry }) => entry;

/**
 * One round: bring in what changed elsewhere, then send what changed here.
 * local: {raw(id), everything(), write(list, options)}; remote: {pull(cursor), push(entries)}.
 * save(state) keeps the cursor as soon as the pulled entries are in.
 * full: read the whole online copy, not only what is new, and send whatever it lacks.
 */
export async function syncOnce(local, remote, state, save = () => {}, full = false) {
  const apply = list => list.length && local.write(list, { stamp: false, from: 'sync' });
  // First time with this account: everything here still has to be sent.
  if (!state.cursor) apply(local.everything().map(e => ({ ...e, dirty: true })));

  const { entries, cursor } = await remote.pull(full ? null : state.cursor);
  if (full && state.cursor) {
    const online = new Set(entries.map(e => e.id));
    apply(local.everything().filter(e => !e.dirty && !online.has(e.id)).map(e => ({ ...e, dirty: true })));
  }
  const take = [];
  let received = 0;
  for (const theirs of entries) {
    const mine = local.raw(theirs.id);
    if (!mine || theirs.updated > mine.updated) received++;
    if (!mine || theirs.updated > mine.updated || (theirs.updated === mine.updated && mine.dirty)) take.push({ ...theirs, dirty: false });
    else if (theirs.updated < mine.updated && !mine.dirty) take.push({ ...mine, dirty: true });
  }
  apply(take);
  await save({ ...state, cursor });

  const send = local.everything().filter(e => e.dirty);
  if (send.length) {
    await remote.push(send.map(bare));
    // Anything edited while it was being sent stays marked and goes next time.
    apply(send.filter(e => local.raw(e.id)?.updated === e.updated).map(e => ({ ...local.raw(e.id), dirty: false })));
  }
  return { received, sent: send.length };
}
