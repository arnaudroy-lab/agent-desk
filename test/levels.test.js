import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_LEVELS, checkLevels, threshold, progressFor } from '../public/levels.js';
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

test('les niveaux réglés survivent au redémarrage, et se remettent à l’origine', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'desk-levels-')), 'desk.json');
  const settings = createSettings({ path });
  assert.deepEqual(settings.levels, DEFAULT_LEVELS);
  assert.equal(await settings.setLevels({ step: 9 }), false);
  assert.equal(await settings.setLevels(custom()), true);
  await settings.setHold(30);
  assert.deepEqual(createSettings({ path }).levels, custom());
  assert.equal(await settings.setLevels(null), true);
  assert.deepEqual(createSettings({ path }).levels, DEFAULT_LEVELS);
});
