import test from 'node:test';
import assert from 'node:assert/strict';
import { listSessions, startPolling, forceStop } from '../src/sessions.js';
import { createRegistry } from '../src/registry.js';

const session = { pid: 4242, cwd: '/x/blog', sessionId: 's1', name: 'Blog', status: 'busy' };
const output = (stdout) => async () => ({ stdout });

test('la sortie de claude agents --json est analysée', async () => {
  assert.deepEqual(await listSessions(output(JSON.stringify([session, { pid: 1 }]))), [session]);
});

test('commande en échec ou réponse illisible : null', async () => {
  assert.equal(await listSessions(async () => { throw new Error('absent'); }), null);
  assert.equal(await listSessions(output('pas du JSON')), null);
  assert.equal(await listSessions(output('{}')), null);
});

test('une liste indisponible ne vide pas le registre, et les lectures ne se chevauchent pas', async () => {
  const registry = createRegistry();
  const answers = [[session], null, null];
  let running = 0;
  let overlap = false;
  let calls = 0;
  const list = async () => {
    overlap ||= running > 0;
    running++;
    await new Promise((resolve) => setTimeout(resolve, 10));
    running--;
    return answers[calls++] ?? null;
  };
  const stop = startPolling(registry, { intervalMs: 1, list });
  await new Promise((resolve) => setTimeout(resolve, 60));
  stop();
  assert.ok(calls >= 3);
  assert.equal(overlap, false);
  assert.equal(registry.get('s1').status, 'working');
});

test('forceStop signale le processus relu à l’instant', async () => {
  const signals = [];
  const result = await forceStop('s1', { list: async () => [session], kill: (...args) => signals.push(args) });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(signals, [[4242, 'SIGTERM']]);
});

test('forceStop sans session ou sans liste : aucun signal', async () => {
  const signals = [];
  const kill = (...args) => signals.push(args);
  assert.equal((await forceStop('zz', { list: async () => [session], kill })).ok, false);
  assert.equal((await forceStop('s1', { list: async () => null, kill })).ok, false);
  assert.equal((await forceStop('s1', { list: async () => [{ ...session, pid: 0 }], kill })).ok, false);
  assert.deepEqual(signals, []);
});

test('forceStop rapporte l’échec du signal', async () => {
  const result = await forceStop('s1', { list: async () => [session], kill: () => { throw new Error('ESRCH'); } });
  assert.deepEqual(result, { ok: false, error: 'ESRCH' });
});
