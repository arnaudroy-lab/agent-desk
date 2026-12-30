import test from 'node:test';
import assert from 'node:assert/strict';
import { createPending } from '../src/pending.js';

const item = (sent) => ({ sessionId: 's1', kind: 'permission', event: {}, respond: (o) => sent.push(o) });

test('settle répond une seule fois', () => {
  const pending = createPending();
  const sent = [];
  const id = pending.hold(item(sent));
  assert.equal(pending.settle(id, { a: 1 }), true);
  assert.equal(pending.settle(id, { a: 2 }), false);
  assert.deepEqual(sent, [{ a: 1 }]);
});

test('au bout du délai, la réponse est vide', async () => {
  const pending = createPending({ timeoutMs: 10 });
  const sent = [];
  // Le minuteur ne doit pas retenir le processus : on attend nous-mêmes.
  pending.hold(item(sent));
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(sent, [{}]);
  assert.equal(pending.list().length, 0);
});

test('abandon retire la demande sans répondre', () => {
  const pending = createPending();
  const sent = [];
  pending.abandon(pending.hold(item(sent)));
  assert.equal(pending.list().length, 0);
  assert.deepEqual(sent, []);
});

test('releaseWhere répond vide aux demandes visées seulement', () => {
  const pending = createPending();
  const sent = [];
  pending.hold(item(sent));
  pending.hold({ ...item(sent), sessionId: 's2' });
  pending.releaseWhere((entry) => entry.sessionId === 's1');
  assert.deepEqual(sent, [{}]);
  assert.deepEqual(pending.list().map((e) => e.sessionId), ['s2']);
});
