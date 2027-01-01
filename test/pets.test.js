import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { progressFor, createPetStore } from '../src/pets.js';

const temp = () => join(mkdtempSync(join(tmpdir(), 'desk-pets-')), 'sous', 'pets.json');

test('niveau 2 à 62 500 tokens, puis chaque seuil vaut 1,25 fois le précédent', () => {
  assert.deepEqual(progressFor(0), { level: 1, stage: 'curious', into: 0, needed: 62500 });
  assert.deepEqual(progressFor(62499), { level: 1, stage: 'curious', into: 62499, needed: 62500 });
  assert.deepEqual(progressFor(62500), { level: 2, stage: 'curious', into: 0, needed: 15625 });
});

test('même compte qu’agents-deck : 350 214 tokens font le niveau 9, à 22,3 k du 10', () => {
  const { level, into, needed } = progressFor(350214);
  assert.equal(level, 9);
  assert.equal(Math.round((needed - into) / 100), 223);
});

test('les grades changent aux niveaux 5, 10, 15, 20, 25, 30 et 40', () => {
  // Juste au-dessus du seuil du niveau voulu.
  const at = (level) => progressFor(Math.ceil(50000 * 1.25 ** (level - 1))).stage;
  assert.deepEqual([4, 5, 10, 15, 20, 25, 30, 39, 40, 50].map(at),
    ['curious', 'apprentice', 'developer', 'admin', 'devops', 'architect', 'security', 'security', 'master', 'master']);
});

test('les tokens ne baissent jamais et survivent au redémarrage', async () => {
  const path = temp();
  const store = createPetStore({ path });
  store.update('s1', 600000);
  assert.equal(store.update('s1', 10).level, 12);
  await store.save();
  assert.equal(createPetStore({ path }).update('s1', 0).tokens, 600000);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(path, 'utf8')).s1).sort(), ['slot', 'tokens']);
});

test('les places suivent l’ordre donné, sans trou', () => {
  const store = createPetStore({ path: temp() });
  assert.deepEqual(store.place(['a', 'b', 'c']), { a: 0, b: 1, c: 2 });
  assert.deepEqual(store.place(['c', 'a']), { c: 0, a: 1 });
});

test('un fichier illisible est mis de côté, pas écrasé', async () => {
  const path = temp();
  const store = createPetStore({ path });
  store.update('s1', 1);
  await store.save();
  writeFileSync(path, '{ cassé');
  createPetStore({ path });
  assert.ok(readdirSync(dirname(path)).some((f) => f.startsWith('pets.json.illisible')));
});

test('un héros assez haut en niveau fait compter une victoire sans les précédentes', () => {
  const store = createPetStore({ path: temp() });
  assert.equal(store.clear('volcano'), false);
  store.update('s1', 1e12);
  assert.equal(store.clear('volcano'), true);
});

test('chaque héros vainqueur garde le titre du lieu, même déjà gagné par un autre', async () => {
  const path = temp();
  const store = createPetStore({ path });
  assert.equal(store.clear('yard', 'alpha'), true);
  assert.equal(store.clear('yard', 'beta'), true);
  assert.equal(store.clear('forest', 'alpha'), true);
  assert.equal(store.clear('yard', '__proto__'), true);
  await store.save();
  const again = createPetStore({ path });
  assert.deepEqual([again.titlesOf('alpha'), again.titlesOf('beta'), again.titlesOf('__proto__'), again.titlesOf('inconnu'), again.cleared()], [['yard', 'forest'], ['yard'], [], [], ['yard', 'forest']]);
});
