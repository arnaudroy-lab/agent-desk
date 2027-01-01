import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPetStore } from '../src/pets.js';
import { regions, tierOf, SPOTS } from '../public/world.js';
import { landBoss } from '../public/boss.js';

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

test('les terres remplissent le village, puis les régions à lieu, dont la clairière du milieu reste libre', () => {
  const lands = Array.from({ length: 45 }, (_, i) => ({ name: `p${i}`, quests: 100 - i }));
  const map = regions(lands, [{ id: '1', cwd: '/x/p44', status: 'idle' }]);
  assert.deepEqual([map.shown.length, map.hidden], [36, 9]);
  assert.deepEqual([0, 7, 8, 15, 22, 29].map((i) => map.shown[i].region), ['village', 'village', 'plains', 'lake', 'desert', 'mountains']);
  assert.deepEqual(map.shown[8].spot, SPOTS[0]);
  assert.ok(map.shown.slice(8).every((land) => land.spot !== SPOTS[2]));
  assert.ok(map.shown.some((land) => land.name === 'p44'));
});

test('un seul monstre par terre : le plus coriace des héros en peine', () => {
  const now = 20 * 60000;
  const agent = (id, startedAt, failures = 0, more = {}) => ({ id, status: 'working', quests: [{ startedAt, endedAt: null, failures, actions: 0 }], ...more });
  assert.equal(landBoss([agent('a', now - 60000)], now), null);
  assert.equal(landBoss([], now), null);
  assert.equal(landBoss([agent('golem', now - 4 * 60000), agent('goblin', now - 60000, 1)], now).agentId, 'goblin');
  const worst = landBoss([agent('goblin', now - 60000, 1), agent('dragon', 0, 0, { stuck: true })], now);
  assert.deepEqual([worst.kind, worst.agentId, worst.stuck, worst.hp], ['dragon', 'dragon', true, 100]);
});

test('un agent bloqué passe devant, pour que le « ! » se voie', () => {
  const agent = (id, failures, more = {}) => ({ id, status: 'working', quests: [{ startedAt: 0, endedAt: null, failures, actions: 0 }], ...more });
  assert.equal(landBoss([agent('goblin', 1), agent('golem', 0, { stuck: true })], 4 * 60000).agentId, 'golem');
});
