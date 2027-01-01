import test from 'node:test';
import assert from 'node:assert/strict';
import { GEAR, SLOTS, gearBonus, bossesOf, projectOf, wearerOf } from '../public/gear.js';

const quest = (minutes, more = {}) => ({ title: 'q', project: 'p', startedAt: 0, endedAt: minutes * 60000, done: true, actions: 1, failures: 0, team: 0, ...more });

test('trois objets par emplacement, du moins cher au meilleur', () => {
  for (const slot of SLOTS) assert.deepEqual(GEAR.filter((item) => item.slot === slot).map((item) => [item.bosses, item.bonus]), [[0, 1], [3, 2], [10, 3]]);
});

test('ce que porte un héros s’additionne par emplacement', () => {
  assert.deepEqual(gearBonus({ weapon: 'axe', shield: 'woodshield', companion: 'phoenix' }), { attack: 2, guard: 1, heal: 3 });
  assert.deepEqual(gearBonus(undefined), { attack: 0, guard: 0, heal: 0 });
});

test('seules les quêtes réussies au butin rare ou légendaire comptent comme boss', () => {
  assert.equal(bossesOf([quest(1), quest(5), quest(20), quest(20, { done: false })]), 2);
});

test('un héros est désigné par son projet, et l’objet dit qui le porte', () => {
  assert.equal(projectOf({ cwd: '/Users/x/mon-projet/', name: 'n' }), 'mon-projet');
  assert.equal(projectOf({ cwd: '/', name: 'racine' }), 'racine');
  const gear = { alpha: { weapon: 'axe' }, beta: { shield: 'aegis' } };
  assert.deepEqual([wearerOf(gear, 'axe'), wearerOf(gear, 'aegis'), wearerOf(gear, 'owl'), wearerOf(undefined, 'axe')], ['alpha', 'beta', null, null]);
});
