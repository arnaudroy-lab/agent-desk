import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPetStore } from '../src/pets.js';
import { coinsOf, valueOf, CATALOG } from '../public/shop.js';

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
  // Redire une victoire est accepté sans rien doubler : un autre héros peut y gagner son titre.
  assert.equal(store.clear('yard'), true);
  assert.deepEqual(store.cleared(), ['yard']);
  assert.equal(store.clear('forest'), true);
  await store.save();
  assert.deepEqual(createPetStore({ path }).cleared(), ['yard', 'forest']);
});

test('la valeur d’un objet suit sa rareté', () => {
  assert.deepEqual(['common', 'rare', 'legendary'].map((rarity) => valueOf({ rarity })), [1, 3, 10]);
});

// Le pivot « sellFrom » est la première lecture du magasin : ce qui s'est terminé avant est déjà encaissé.
const PIVOT = 1e9;
const sellStore = (path = temp(), at = PIVOT) => createPetStore({ path, now: () => at });
const fresh = (i, minutes) => quest(2e9 + i * 1e7, minutes); // terminée après le pivot

test('un objet d’avant la mise en place est déjà encaissé', () => {
  const store = sellStore();
  store.keepQuests('s', [quest(0, 20)]);
  assert.equal(store.tavern().coins, 10);
  assert.equal(store.sell('s', 0), false);
  assert.equal(store.tavern().coins, 10);
});

test('un objet d’après se vend une seule fois', () => {
  const store = sellStore();
  store.keepQuests('s', [fresh(0, 20)]);
  assert.equal(store.tavern().coins, 0, 'il ne rapporte rien tant qu’il n’est pas vendu');
  assert.equal(store.sell('s', fresh(0, 20).startedAt), true);
  assert.equal(store.tavern().coins, 10);
  assert.equal(store.sell('s', fresh(0, 20).startedAt), false);
  assert.equal(store.tavern().coins, 10);
  assert.deepEqual(store.lootOf('s').sold, [fresh(0, 20).startedAt]);
});

test('la vente refuse une session inconnue, une quête abandonnée ou en cours', () => {
  const store = sellStore();
  const lost = quest(2e9, 20, { done: false });
  const open = quest(3e9, 20, { endedAt: null, done: false });
  store.keepQuests('s', [lost, open]);
  assert.equal(store.sell('inconnue', lost.startedAt), false);
  assert.equal(store.sell('s', lost.startedAt), false);
  assert.equal(store.sell('s', open.startedAt), false);
  assert.equal(store.sell('s', 12345), false, 'aucune quête ne commence là');
  assert.equal(store.tavern().coins, 0);
});

test('tout vendre les communs laisse les rares et les légendaires', () => {
  const store = sellStore();
  store.keepQuests('s', [fresh(0, 1), fresh(1, 5), fresh(2, 20)]);
  assert.equal(store.sellCommons(), 1);
  assert.equal(store.tavern().coins, 1);
  assert.deepEqual(store.lootOf('s').sold, [fresh(0, 1).startedAt]);
  assert.equal(store.sellCommons(), 0);
});

test('vente et pivot se gardent après redémarrage', async () => {
  const path = temp();
  const store = sellStore(path);
  store.keepQuests('s', [fresh(0, 5)]);
  store.sell('s', fresh(0, 5).startedAt);
  await store.save();
  const again = sellStore(path, 5e9);
  assert.deepEqual(again.lootOf('s'), { sold: [fresh(0, 5).startedAt], forged: [], since: PIVOT });
  assert.equal(again.tavern().coins, 3);
});

test('les pièces d’un desk ancien ne bougent pas à la mise à jour', () => {
  const path = temp();
  // Un fichier d'avant la vente : pas de « sellFrom », des pièces comptées par session.
  writeFileSync(path, JSON.stringify({ s: { tokens: 0, slot: null, quests: [quest(0, 20)] }, '@tavern': { owned: [], spent: 0, bonus: 0 } }));
  const store = sellStore(path);
  assert.equal(store.tavern().coins, 10);
  store.keepQuests('s', [quest(0, 20)]);
  assert.equal(store.tavern().coins, 10);
});

test('la boutique annonce combien de communs se vendent, sessions fermées comprises', () => {
  const store = sellStore();
  store.keepQuests('ouverte', [fresh(0, 1), fresh(1, 5)]);
  store.keepQuests('fermee', [fresh(2, 1), quest(0, 1)]);
  // Le rare, l'objet d'avant la mise en place : ni l'un ni l'autre ne se vend en bloc.
  assert.equal(store.tavern().commons, 2);
  store.sellCommons();
  assert.equal(store.tavern().commons, 0);
});
