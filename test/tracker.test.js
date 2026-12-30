import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRegistry } from '../src/registry.js';
import { createPetStore } from '../src/pets.js';
import { refresh, tileOrder } from '../src/tracker.js';

test('le registre reçoit niveau, contexte et place', async () => {
  const registry = createRegistry();
  const store = createPetStore({ path: join(mkdtempSync(join(tmpdir(), 'desk-track-')), 'pets.json') });
  registry.syncSessions([{ sessionId: 's1', pid: 2, cwd: '/x/a', status: 'busy' }]);
  let changes = 0;
  registry.onChange(() => changes++);
  const reader = { read: async () => ({ tokens: 600000, context: 250000, detail: { input: 1 }, reply: { text: 'ok', at: 5 } }) };
  await refresh(registry, reader, store);
  const agent = registry.get('s1');
  assert.equal(agent.pet.level, 12);
  assert.equal(agent.slot, 0);
  // Au-delà de 200 000, la fenêtre est forcément celle d'un million.
  assert.equal(agent.context, 0.25);
  assert.deepEqual([agent.contextTokens, agent.contextSize], [250000, 1_000_000]);
  assert.deepEqual(agent.detail, { input: 1 });
  assert.deepEqual(agent.reply, { text: 'ok', at: 5 });
  await refresh(registry, reader, store);
  assert.equal(changes, 1);
});

test('les agents actifs d’abord, puis les moins longtemps au repos, les terminés à la fin', () => {
  const agent = (id, status, updatedAt, slot, background = []) => ({ id, status, updatedAt, slot, background });
  const order = tileOrder([
    agent('vieux', 'idle', 10, 0), agent('fini', 'ended', 90, 1), agent('actif2', 'working', 50, 3),
    agent('recent', 'idle', 40, 2), agent('actif1', 'waiting', 80, 2), agent('fond', 'idle', 5, undefined, [{}]),
  ]);
  // Les actifs gardent leur ordre entre eux : un nouvel outil ne doit pas les faire changer de case.
  assert.deepEqual(order.map((a) => a.id), ['actif1', 'actif2', 'fond', 'recent', 'vieux', 'fini']);
});
