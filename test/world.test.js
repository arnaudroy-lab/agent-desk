import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPetStore } from '../src/pets.js';
import { regions, tierOf, SPOTS } from '../public/world.js';

const path = () => join(mkdtempSync(join(tmpdir(), 'world-')), 'pets.json');
const quest = (project, startedAt, done = true) => ({ title: 't', project, startedAt, endedAt: startedAt + 1, done });

test('chaque quête réussie compte une fois pour sa terre', () => {
  const store = createPetStore({ path: path() });
  store.keepQuests('a', [quest('site', 10), quest('site', 20, false)]);
  store.keepQuests('a', [quest('site', 10), quest('site', 20, false), quest('site', 30)]);
  store.keepQuests('b', [quest('api', 5)]);
  assert.deepEqual(store.world(), [{ name: 'api', quests: 1 }, { name: 'site', quests: 2 }]);
});

test('une terre ne rétrécit pas quand les vieux journaux s’effacent', () => {
  const store = createPetStore({ path: path() });
  for (let i = 0; i < 120; i++) store.keepQuests(`s${i}`, [quest('site', i)]);
  assert.deepEqual(store.world(), [{ name: 'site', quests: 120 }]);
});

test('le campement devient village puis château', () => {
  assert.deepEqual([0, 4, 5, 24, 25].map(tierOf), ['camp', 'camp', 'village', 'village', 'castle']);
});

test('la carte place les terres connues puis les nouvelles, avec leurs héros présents', () => {
  const agent = (id, cwd, status = 'working') => ({ id, cwd, status });
  const map = regions([{ name: 'site', quests: 7 }], [agent('1', '/x/neuf'), agent('2', '/x/site'), agent('3', '/x/site', 'ended')]);
  assert.deepEqual(map.shown.map((land) => [land.name, land.quests, land.heroes.map((hero) => hero.id)]), [['site', 7, ['2']], ['neuf', 0, ['1']]]);
  assert.deepEqual([map.shown[0].spot, map.hidden], [SPOTS[0], 0]);
});

test('au-delà de la place, les terres habitées passent avant les autres', () => {
  const lands = Array.from({ length: 12 }, (_, i) => ({ name: `p${i}`, quests: i }));
  const map = regions(lands, [{ id: '1', cwd: '/x/p0', status: 'idle' }]);
  assert.equal(map.shown.length, SPOTS.length);
  assert.equal(map.hidden, 12 - SPOTS.length);
  assert.equal(map.shown[0].name, 'p0');
});
