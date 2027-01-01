import test from 'node:test';
import assert from 'node:assert/strict';
import { lootFor, bagOf, hasNewLoot } from '../public/loot.js';

const quest = (extra = {}) => ({ title: 'Corriger le menu', startedAt: 0, endedAt: 60_000, done: true, actions: 4, failures: 0, team: 0, deeds: {}, ...extra });

test('l’objet suit ce que le héros a le plus fait', () => {
  assert.equal(lootFor(quest({ deeds: { explore: 3, forge: 1 } })).kind, 'scroll');
  assert.equal(lootFor(quest({ deeds: { explore: 1, forge: 3 } })).kind, 'hammer');
  assert.equal(lootFor(quest({ deeds: { combat: 3 } })).kind, 'sword');
  assert.equal(lootFor(quest({ deeds: { explore: 8 }, team: 1 })).kind, 'banner');
  // Une quête gardée d'avant le butin ne dit pas ce qui a été fait.
  assert.equal(lootFor(quest({ deeds: undefined })).kind, 'scroll');
});

test('la rareté vient du monstre affronté, et seule une quête réussie paie', () => {
  assert.equal(lootFor(quest()).rarity, 'common');
  assert.equal(lootFor(quest({ endedAt: 4 * 60_000 })).rarity, 'rare');
  assert.equal(lootFor(quest({ failures: 1 })).rarity, 'rare');
  assert.equal(lootFor(quest({ endedAt: 16 * 60_000 })).rarity, 'legendary');
  assert.equal(lootFor(quest({ done: false })), null);
  assert.equal(lootFor(quest({ endedAt: null })), null);
});

test('le sac range le plus récent en tête et signale ce qui n’a pas été regardé', () => {
  const agent = { unseen: true, quests: [quest({ title: 'a' }), quest({ title: 'b', done: false }), quest({ title: 'c' })] };
  assert.deepEqual(bagOf(agent).map((item) => item.title), ['c', 'a']);
  assert.equal(hasNewLoot(agent), true);
  assert.equal(hasNewLoot({ ...agent, unseen: false }), false);
  assert.equal(hasNewLoot({ unseen: true, quests: [quest({ done: false })] }), false);
});
