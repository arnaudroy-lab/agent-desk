import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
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
