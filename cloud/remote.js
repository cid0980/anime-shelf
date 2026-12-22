// The online copy: one document per anime under the signed-in person's own shelf.
import { collection, doc, getCount, getDocs, query, where, orderBy, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore/lite';

/** Firestore ids can't contain "/". */
export const docId = id => encodeURIComponent(id).replace(/\./g, '%2E');

export function createRemote(db, uid) {
  const shelf = collection(db, 'shelves', uid, 'anime');
  return {
    /** Entries written since the cursor, and where to carry on next time. */
    async pull(cursor) {
      const since = cursor ? [where('synced', '>', new Timestamp(cursor[0], cursor[1]))] : [];
      const snap = await getDocs(query(shelf, ...since, orderBy('synced')));
      let next = cursor || [0, 0];
      const entries = snap.docs.map(d => {
        const { synced, ...entry } = d.data();
        next = [synced.seconds, synced.nanoseconds];
        return entry;
      });
      return { entries, cursor: next };
    },
    /** How many entries there are online, removed ones included. */
    async count() {
      return (await getCount(shelf)).data().count;
    },
    async push(entries) {
      for (let i = 0; i < entries.length; i += 400) {
        const batch = writeBatch(db);
        for (const e of entries.slice(i, i + 400)) batch.set(doc(shelf, docId(e.id)), { ...e, synced: serverTimestamp() });
        await batch.commit();
      }
    },
  };
}
