// The real database code and security rules, against the local Firebase emulator.
// Run through: firebase emulators:exec "node tests/sync.emulator.mjs"
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, collection, getDocs, doc, setDoc } from 'firebase/firestore/lite';
import { createRemote } from '../cloud/remote.js';
import { syncOnce } from '../lib/sync.js';
import { device, entry } from './memory.js';

let apps = 0;
function database(uid) {
  const db = getFirestore(initializeApp({ projectId: 'anime-shelf-cid0980', apiKey: 'test' }, 'app' + ++apps));
  connectFirestoreEmulator(db, '127.0.0.1', 8080, uid ? { mockUserToken: { sub: uid } } : {});
  return db;
}
const phone = uid => device(createRemote(database(uid), uid), syncOnce, uid);
const step = name => console.log('ok -', name);

const a = phone('alice'), b = phone('alice');
for (let i = 1; i <= 900; i++) a.local.write([entry('show ' + i, { n: i })]);
a.put(entry('.hack//sign / re: zero', { n: 901, match: { id: 1, en: 'x', genres: ['Drama'], color: '' } }));
assert.equal((await a.sync()).sent, 901);
assert.equal((await b.sync()).received, 901);
assert.equal(b.local.all().length, 901);
assert.equal(b.get('.hack//sign / re: zero').match.genres[0], 'Drama');
step('a long list reaches the second phone, in batches, odd names included');

b.put({ ...b.get('show 1'), score: 9 });
a.put({ ...a.get('show 2'), deleted: true });
await b.sync();
await a.sync();
await b.sync();
assert.equal(a.get('show 1').score, 9);
assert.equal(b.get('show 2').deleted, true);
assert.equal(a.local.all().length, 900);
assert.equal(b.local.all().length, 900);
step('a score and a removal travel both ways');

const again = await a.sync();
assert.deepEqual([again.received, again.sent], [0, 0]);
step('a quiet round sends and receives nothing');

await assert.rejects(getDocs(collection(database('mallory'), 'shelves', 'alice', 'anime')), { code: 'permission-denied' });
await assert.rejects(setDoc(doc(database('mallory'), 'shelves', 'alice', 'anime', 'x'), { title: 'x' }), { code: 'permission-denied' });
await assert.rejects(getDocs(collection(database(null), 'shelves', 'alice', 'anime')), { code: 'permission-denied' });
step('nobody else, signed in or not, can read or write the shelf');

const m = phone('mallory');
await m.sync();
assert.equal(m.local.all().length, 0);
step('another account starts with its own empty shelf');
process.exit(0);
