import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPetStore } from '../src/pets.js';
import { coinsOf, CATALOG } from '../public/shop.js';

const temp = () => join(mkdtempSync(join(tmpdir(), 'desk-shop-')), 'pets.json');
const quest = (startedAt, minutes = 1, more = {}) => ({ title: 'q', project: 'p', startedAt, endedAt: startedAt + minutes * 60000, done: true, actions: 1, failures: 0, team: 0, ...more });

test('chaque objet de butin vaut des pièces selon sa rareté ; une quête abandonnée ne vaut rien', () => {
  assert.equal(coinsOf([quest(0), quest(1e6, 5), quest(2e6, 20), quest(3e6, 1, { done: false })]), 1 + 3 + 10);
});

test('une quête ne rapporte qu’une fois, et l’achat se garde après redémarrage', async () => {
  const path = temp();
  const store = createPetStore({ path });
  const loot = Array.from({ length: 4 }, (_, i) => quest(i * 1e7, 20));
  store.keepQuests('s1', loot);
  store.keepQuests('s1', loot.map((q) => ({ ...q })));
  assert.equal(store.tavern().coins, 40);
  const cheap = CATALOG[0];
  assert.equal(store.buy(cheap.id), true);
  assert.equal(store.buy(cheap.id), false, 'déjà acheté');
  assert.equal(store.buy('inconnu'), false);
  await store.save();
  const again = createPetStore({ path }).tavern();
  assert.deepEqual(again.owned, [cheap.id]);
  assert.equal(again.coins, 40 - cheap.price);
});

test('pas assez de pièces, pas d’achat', () => {
  const store = createPetStore({ path: temp() });
  assert.equal(store.buy(CATALOG[0].id), false);
  assert.deepEqual(store.tavern().owned, []);
});

const boss = (i) => quest(i * 1e7, 20);

test('l’armurerie exige les boss vaincus, et un objet n’est porté que par un héros', async () => {
  const path = temp();
  const store = createPetStore({ path });
  store.keepQuests('s1', [boss(0), boss(1)]);
  assert.equal(store.buy('axe'), false, 'trois boss exigés');
  assert.equal(store.equip('site', 'weapon', 'shortsword'), false, 'pas possédée');
  assert.equal(store.buy('shortsword'), true);
  assert.equal(store.equip('site', 'shield', 'shortsword'), false, 'mauvais emplacement');
  for (const project of ['', '__proto__', undefined]) assert.equal(store.equip(project, 'weapon', 'shortsword'), false);
  assert.equal(store.equip('site', 'weapon', 'shortsword'), true);
  assert.equal(store.equip('api', 'weapon', 'shortsword'), true);
  assert.deepEqual([store.gearOf('site'), store.gearOf('api')], [{}, { weapon: 'shortsword' }]);
  store.keepQuests('s1', Array.from({ length: 8 }, (_, i) => boss(i)));
  assert.equal(store.tavern().bosses, 8);
  assert.equal(store.buy('axe'), true);
  await store.save();
  const again = createPetStore({ path });
  assert.deepEqual([again.tavern().bosses, again.gearOf('api'), again.tavern().gear], [8, { weapon: 'shortsword' }, { api: { weapon: 'shortsword' } }]);
  assert.equal(again.equip('api', 'weapon', null), true);
  assert.deepEqual(again.gearOf('api'), {});
});

test('un fichier d’avant l’armurerie compte ses boss, même après l’effacement des vieux journaux', async () => {
  const path = temp();
  writeFileSync(path, JSON.stringify({ vieux: { tokens: 0, slot: null, quests: [boss(0), boss(1)] }, '@tavern': { owned: [], spent: 0, bonus: 0, claimed: [] } }));
  const store = createPetStore({ path });
  assert.equal(store.tavern().bosses, 2);
  for (let i = 0; i < 101; i++) store.keepQuests(`s${i}`, [quest(1e9 + i * 1e6)]);
  assert.equal(store.tavern().bosses, 2);
});

test('une session dont le journal a été effacé ne recompte pas ses quêtes', () => {
  const store = createPetStore({ path: temp() });
  store.keepQuests('ancienne', [boss(0)]);
  for (let i = 0; i < 101; i++) store.keepQuests(`s${i}`, [quest(1e9 + i * 1e6)]);
  const before = store.tavern();
  for (let pass = 0; pass < 3; pass++) store.keepQuests('ancienne', [boss(0)]);
  assert.deepEqual([store.tavern().bosses, store.tavern().coins], [before.bosses, before.coins]);
  store.keepQuests('ancienne', [boss(0), boss(1)]);
  assert.equal(store.tavern().bosses, before.bosses + 1);
});

test('les lieux se gagnent dans l’ordre, et la victoire est gardée', async () => {
  const path = temp();
  const store = createPetStore({ path });
  for (const id of ['forest', 'inconnu', undefined, ['yard']]) assert.equal(store.clear(id), false);
  assert.equal(store.clear('yard'), true);
  assert.equal(store.clear('yard'), false, 'déjà gagné');
  assert.equal(store.clear('forest'), true);
  await store.save();
  assert.deepEqual(createPetStore({ path }).cleared(), ['yard', 'forest']);
});
