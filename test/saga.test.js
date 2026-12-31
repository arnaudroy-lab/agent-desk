import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRegistry } from '../src/registry.js';
import { createPetStore } from '../src/pets.js';
import { classOf, trophiesFor, TROPHIES } from '../public/saga.js';

const hook = (registry, hook_event_name, more = {}) => registry.applyHook({ session_id: 's', cwd: '/p', hook_event_name, ...more });
const tool = (registry, tool_name, more = {}) => hook(registry, 'PreToolUse', { tool_name, tool_input: {}, ...more });

test('les actions remplissent les caractéristiques du héros, sous-agents compris', () => {
  const registry = createRegistry();
  hook(registry, 'UserPromptSubmit', { prompt: 'x' });
  hook(registry, 'SubagentStart', { agent_id: 'a', agent_type: 'Explore' });
  hook(registry, 'SubagentStart', { agent_id: 'b', agent_type: 'Plan' });
  ['Read', 'Grep', 'WebSearch'].forEach((name) => tool(registry, name, { agent_id: 'a' }));
  tool(registry, 'Edit');
  tool(registry, 'Bash');
  tool(registry, 'Agent');
  assert.deepEqual(registry.takeDeeds('s'), { explore: 3, forge: 1, combat: 1, command: 2, squad: 2 });
  // Pris une fois : rien n'est compté deux fois.
  assert.deepEqual(registry.takeDeeds('s'), {});
});

test('un message ouvre une quête, la fin du tour l’accomplit', () => {
  let time = 1000;
  const registry = createRegistry({ now: () => time });
  hook(registry, 'UserPromptSubmit', { prompt: 'Corrige le panier\nqui perd les articles' });
  hook(registry, 'SubagentStart', { agent_id: 'a' });
  assert.deepEqual(registry.get('s').quests, [{ title: 'Corrige le panier', startedAt: 1000, endedAt: null, team: 1, done: false }]);
  time = 61000;
  // Un second message pendant le tour fait partie de la même quête.
  hook(registry, 'UserPromptSubmit', { prompt: 'et vite' });
  hook(registry, 'Stop');
  assert.deepEqual(registry.get('s').quests, [{ title: 'Corrige le panier', startedAt: 1000, endedAt: 61000, team: 1, done: true }]);
  assert.equal(registry.takeDeeds('s').quests, 1);
});

test('une quête interrompue n’est pas accomplie, et un échec d’outil gâche le sans-faute', () => {
  const registry = createRegistry();
  hook(registry, 'UserPromptSubmit', { prompt: '<command-name>/x</command-name>' });
  hook(registry, 'Interrupt');
  assert.equal(registry.get('s').quests[0].title, 'Nouvelle quête');
  assert.equal(registry.get('s').quests[0].done, false);
  hook(registry, 'UserPromptSubmit', { prompt: 'encore' });
  hook(registry, 'PostToolUseFailure', { tool_name: 'Bash' });
  hook(registry, 'Stop');
  assert.deepEqual(registry.takeDeeds('s'), { quests: 1 });
  hook(registry, 'UserPromptSubmit', { prompt: 'propre' });
  hook(registry, 'Stop');
  assert.deepEqual(registry.takeDeeds('s'), { quests: 1, clean: 1 });
});

test('les compteurs s’additionnent et survivent au redémarrage ; l’équipe garde son record', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'desk-saga-')), 'pets.json');
  const store = createPetStore({ path });
  store.record('s', { forge: 2, squad: 3 });
  const total = store.record('s', { forge: 1, squad: 1 });
  assert.equal(total.forge, 3);
  assert.equal(total.squad, 3);
  await store.save();
  assert.equal(createPetStore({ path }).record('s', {}).forge, 3);
});

test('la classe suit la caractéristique dominante, et les trophées se gagnent', () => {
  assert.equal(classOf({}), 'Aspirant');
  assert.equal(classOf({ explore: 5, forge: 9, combat: 2 }), 'Forgeron');
  // Un sous-agent pèse bien plus qu'une lecture.
  assert.equal(classOf({ explore: 15, command: 2 }), 'Capitaine');
  assert.deepEqual(trophiesFor({}), []);
  assert.deepEqual(trophiesFor({ quests: 1, forge: 100, squad: 3 }).map((t) => t.id), ['first-quest', 'forge', 'squad']);
  assert.equal(TROPHIES.length, 7);
});
