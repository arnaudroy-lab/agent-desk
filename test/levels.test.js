import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_LEVELS, checkLevels, threshold, progressFor, helperStage } from '../public/levels.js';
import { createPetStore } from '../src/pets.js';
import { createSettings } from '../src/settings.js';

const custom = () => {
  const levels = structuredClone(DEFAULT_LEVELS);
  levels.level2 = 10000;
  levels.step = 2;
  levels.stages[1] = { level: 3, name: 'Stagiaire' };
  return levels;
};

test('les réglages par défaut gardent le barème actuel', () => {
  assert.equal(threshold(1), 0);
  assert.equal(threshold(2), 62500);
  assert.equal(progressFor(350214).level, 9);
});

test('seuil, multiplicateur et grades réglés changent le calcul', () => {
  assert.equal(threshold(4, custom()), 40000);
  assert.deepEqual(progressFor(40000, custom()), { level: 4, stage: 'apprentice', into: 0, needed: 40000 });
});

test('des réglages incohérents sont refusés', () => {
  assert.ok(checkLevels(custom()));
  const bad = [null, {}, { ...custom(), level2: 0 }, { ...custom(), step: 1 }, { ...custom(), stages: [] }];
  const swapped = custom(); swapped.stages[2].level = 2;
  const unnamed = custom(); unnamed.stages[0].name = '  ';
  const late = custom(); late.stages[0].level = 2;
  for (const value of [...bad, swapped, unnamed, late]) assert.equal(checkLevels(value), null);
});

test('chaque outil a son barème, qui survit au redémarrage et se remet à l’origine', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'desk-levels-')), 'desk.json');
  const settings = createSettings({ path });
  assert.deepEqual(settings.levels, { claude: DEFAULT_LEVELS, codex: DEFAULT_LEVELS, cursor: DEFAULT_LEVELS });
  assert.equal(await settings.setLevels('codex', { step: 9 }), false);
  assert.equal(await settings.setLevels('antigravity', custom()), false);
  assert.equal(await settings.setLevels('codex', custom()), true);
  await settings.setHold(30);
  const saved = createSettings({ path }).levels;
  assert.deepEqual(saved.codex, custom());
  assert.deepEqual(saved.claude, DEFAULT_LEVELS);
  assert.equal(await settings.setLevels('codex', null), true);
  assert.deepEqual(createSettings({ path }).levels.codex, DEFAULT_LEVELS);
});

test('l’ancien barème unique est repris pour les trois outils', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'desk-levels-')), 'desk.json');
  writeFileSync(path, JSON.stringify({ holdSeconds: 0, levels: custom() }));
  assert.deepEqual(createSettings({ path }).levels, { claude: custom(), codex: custom(), cursor: custom() });
});

test('le niveau d’un agent suit le barème de son outil', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'desk-levels-')), 'pets.json');
  const store = createPetStore({ path, levels: (tool) => (tool === 'codex' ? custom() : DEFAULT_LEVELS) });
  assert.equal(store.update('a', 10000).level, 1);
  assert.equal(store.add('b', 10000, 'codex').level, 2);
});

test('le robot d’un sous-agent sort de l’œuf puis grandit tous les sept actes', () => {
  assert.deepEqual([0, 1, 7, 8, 42, 43, 500].map(helperStage), ['curious', 'apprentice', 'apprentice', 'developer', 'security', 'master', 'master']);
});
