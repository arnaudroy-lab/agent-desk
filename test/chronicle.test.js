import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPetStore } from '../src/pets.js';

const open = (now) => createPetStore({ path: join(mkdtempSync(join(tmpdir(), 'desk-day-')), 'pets.json'), now });
const quest = (title, project, startedAt, minutes, more = {}) => ({ title, project, startedAt, endedAt: startedAt + minutes * 60000, team: 0, done: true, ...more });

test('la chronique réunit les quêtes et les trophées depuis le début de la journée', () => {
  let time = 500;
  const store = open(() => time);
  store.keepQuests('a', [quest('Hier', 'site', 0, 1), quest('Panier', 'boutique', 10_000_000, 12, { team: 2 })]);
  store.keepQuests('b', [quest('Factures', 'boutique', 20_000_000, 3, { done: false })]);
  store.record('a', { quests: 1 });
  time = 30_000_000;
  store.record('b', { quests: 1 });
  const day = store.chronicle(5_000_000);
  assert.deepEqual([day.done, day.lost, day.minutes, day.team], [1, 1, 15, 2]);
  assert.deepEqual(day.projects, [{ name: 'boutique', quests: 2 }]);
  assert.deepEqual(day.quests.map((q) => q.title), ['Factures', 'Panier']);
  // Seul le trophée gagné depuis le début de la journée compte.
  assert.deepEqual(day.trophies, ['Première quête']);
});

test('une journée vide reste lisible', () => {
  assert.deepEqual(open(() => 1).chronicle(0), { done: 0, lost: 0, minutes: 0, team: 0, projects: [], quests: [], trophies: [] });
});
