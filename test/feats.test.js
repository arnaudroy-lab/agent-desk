import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPetStore } from '../src/pets.js';
import { FEATS, TITAN_HP, raidDamage } from '../public/feats.js';
import { bagOf } from '../public/loot.js';

const temp = () => join(mkdtempSync(join(tmpdir(), 'desk-feats-')), 'pets.json');
// Un mercredi à midi, heure locale.
const NOW = new Date(2027, 0, 6, 12).getTime();
const quest = (ago, minutes = 1, more = {}) => {
  const startedAt = NOW - ago;
  return { title: 'q', project: 'p', startedAt, endedAt: startedAt + minutes * 60000, done: true, actions: 1, failures: 0, team: 0, ...more };
};
const DAY = 86400000;
const HOUR = 3600000;
const store = (path = temp()) => createPetStore({ path, now: () => NOW });
// La vente et la forge ne prennent que les objets d'après leur mise en place.
const early = (path) => createPetStore({ path, now: () => NOW - 30 * DAY }).save();

test('forger : trois communs d’un héros donnent un rare, sans pièces en plus', async () => {
  const path = temp();
  await early(path);
  const desk = store(path);
  desk.keepQuests('s', [quest(5 * HOUR), quest(4 * HOUR), quest(3 * HOUR), quest(2 * HOUR)]);
  const coins = desk.tavern().coins;
  assert.equal(desk.forge('s'), true);
  assert.equal(desk.tavern().coins, coins);
  assert.equal(desk.tavern().forges, 1);
  const bag = bagOf({ quests: desk.quests('s'), loot: desk.lootOf('s') });
  assert.deepEqual(bag.map((item) => item.rarity).sort(), ['common', 'rare']);
  // Un seul commun restant : on ne forge plus, et un rare forgé ne se reforge pas.
  assert.equal(desk.forge('s'), false);
  assert.equal(desk.forge('inconnue'), false);
  assert.equal(desk.sell('s', bag.find((item) => item.rarity === 'rare').id), true);
  assert.equal(desk.tavern().coins, coins + 3);
});

test('les monstres de projet et d’arène remplissent le bestiaire', async () => {
  const path = temp();
  const desk = store(path);
  desk.keepQuests('s', [quest(3 * HOUR, 5), quest(2 * HOUR, 20), quest(HOUR, 1, { failures: 1 })]);
  assert.deepEqual(desk.feats().beasts.slain, { golem: 1, goblin: 1, dragon: 1 });
  assert.deepEqual(desk.feats().beasts.arenas, {});
  desk.clear('yard', 'p');
  await desk.save();
  assert.deepEqual(store(path).feats().beasts, { slain: { golem: 1, goblin: 1, dragon: 1 }, arenas: { yard: 1 } });
});

test('un haut fait s’acquiert une fois et paie une fois', () => {
  const desk = store();
  desk.keepQuests('s', Array.from({ length: 7 }, (_, i) => quest(i * DAY + HOUR)));
  const coins = desk.tavern().coins;
  const streak = desk.feats().list.find((feat) => feat.id === 'streak');
  assert.deepEqual([streak.progress, streak.done], [7, true]);
  assert.equal(desk.tavern().coins, coins);
  assert.ok(desk.tavern().feats.includes('streak'));
});

test('le titan perd de la vie avec les quêtes de la semaine, et tombe une fois', () => {
  const desk = store();
  // Lundi 4 janvier compte, dimanche 3 non.
  desk.keepQuests('s', [quest(2 * DAY), quest(3 * DAY), quest(HOUR, 20)]);
  assert.deepEqual(desk.feats().raid, { hp: TITAN_HP, dealt: 11, slain: false, week: '2027-01-04' });
  desk.keepQuests('t', Array.from({ length: 6 }, (_, i) => quest(2 * HOUR + i * 60000, 20)));
  assert.deepEqual([desk.feats().raid.dealt, desk.feats().raid.slain], [TITAN_HP, true]);
  assert.equal(desk.feats().list.find((feat) => feat.id === 'titan').done, true);
  assert.equal(raidDamage([quest(0, 20, { done: false })]), 0);
});

test('chaque haut fait a une récompense et une seule', () => {
  for (const feat of FEATS) assert.equal(Boolean(feat.reward) !== Boolean(feat.deco), true, feat.id);
});

test('un journal plafonné ne rend pas de vie au titan et ne casse pas la série', () => {
  const desk = store();
  const old = Array.from({ length: 7 }, (_, i) => quest((7 - i) * DAY - HOUR));
  desk.keepQuests('s', old);
  const many = Array.from({ length: 50 }, (_, i) => quest((50 - i) * 60000));
  desk.keepQuests('s', many);
  // 50 nouvelles, plus celles des jours depuis lundi déjà comptées (lundi, mardi, mercredi à 13 h moins un jour).
  assert.ok(desk.feats().raid.dealt >= 52, String(desk.feats().raid.dealt));
  assert.equal(desk.feats().list.find((feat) => feat.id === 'streak').done, true);
});

test('les arènes gagnées avant le bestiaire y figurent déjà', () => {
  const path = temp();
  writeFileSync(path, JSON.stringify({ '@tavern': { cleared: ['yard', 'forest'] } }));
  assert.deepEqual(store(path).feats().beasts.arenas, { yard: 1, forest: 1 });
});
