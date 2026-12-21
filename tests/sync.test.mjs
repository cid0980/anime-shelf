import test from 'node:test';
import assert from 'node:assert/strict';
import { syncOnce, stamped } from '../lib/sync.js';
import { device, entry } from './memory.js';

function cloud() {
  const docs = new Map();
  let tick = 0, pushed = 0;
  return {
    pull: async cursor => ({
      entries: [...docs.values()].filter(d => d.synced > (cursor ? cursor[0] : -1)).map(({ synced, ...e }) => e),
      cursor: [tick, 0],
    }),
    push: async list => { tick++; pushed += list.length; for (const e of list) docs.set(e.id, { ...e, synced: tick }); },
    docs,
    pushed: () => pushed,
  };
}
const two = () => { const c = cloud(); return [device(c, syncOnce), device(c, syncOnce), c]; };

test('a list added on one phone shows on the other', async () => {
  const [a, b, c] = two();
  a.put(entry('mushishi', { n: 1 }));
  a.put(entry('monster', { n: 2 }));
  await a.sync();
  await b.sync();
  assert.equal(b.local.all().length, 2);
  assert.equal(c.pushed(), 2);
  await a.sync();
  await b.sync();
  assert.equal(c.pushed(), 2, 'nothing is sent twice');
  assert.ok(!c.docs.get('t:monster').dirty, 'the local mark stays on the phone');
});

test('both phones keep their own additions', async () => {
  const [a, b] = two();
  a.put(entry('one'));
  b.put(entry('two'));
  await a.sync();
  await b.sync();
  await a.sync();
  assert.equal(a.local.all().length, 2);
  assert.equal(b.local.all().length, 2);
});

test('the newer change wins, and removals travel', async () => {
  const [a, b] = two();
  a.put(entry('one'));
  a.put(entry('two'));
  await a.sync();
  await b.sync();
  a.put({ ...a.get('one'), score: 6 });
  await new Promise(r => setTimeout(r, 5));
  b.put({ ...b.get('one'), score: 9 });
  b.put({ ...b.get('two'), deleted: true });
  await a.sync();
  await b.sync();
  await a.sync();
  assert.equal(a.get('one').score, 9);
  assert.equal(b.get('one').score, 9);
  assert.equal(a.local.all().length, 1);
});

test('an edit made while sending goes next time', async () => {
  const [a, b, c] = two();
  a.put(entry('one'));
  const push = c.push;
  c.push = async list => { a.put({ ...a.get('one'), note: 'typed meanwhile' }); c.push = push; return push(list); };
  await a.sync();
  assert.ok(a.get('one').dirty);
  await a.sync();
  await b.sync();
  assert.equal(b.get('one').note, 'typed meanwhile');
});

test('a slow clock cannot lose a newer edit', () => {
  const before = { id: 'x', updated: 5000 };
  assert.equal(stamped({ id: 'x' }, before, 1000).updated, 5001);
  assert.equal(stamped({ id: 'x' }, before, 9000).updated, 9000);
});
