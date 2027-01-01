import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPetStore } from '../src/pets.js';

const temp = () => join(mkdtempSync(join(tmpdir(), 'desk-usage-')), 'pets.json');
const noon = (day) => new Date(2027, 0, day, 12).getTime();

test('les tokens gagnés se comptent par jour, par projet et par outil', async () => {
  let time = noon(1);
  const path = temp();
  const store = createPetStore({ path, now: () => time });
  // La première lecture d'un journal Claude reprend tout le passé de la session : elle sert de départ.
  store.update('s1', 5000, 'claude', 'boutique');
  store.update('s1', 8000, 'claude', 'boutique');
  time = noon(2);
  store.update('s1', 9000, 'claude', 'boutique');
  store.add('c1', 400, 'codex', 'api');
  await store.save();
  const usage = createPetStore({ path, now: () => time }).usage(7);
  assert.equal(usage.total, 4400);
  assert.equal(usage.days.length, 7);
  assert.deepEqual(usage.days.slice(-2), [{ day: '2027-01-01', tokens: 3000 }, { day: '2027-01-02', tokens: 1400 }]);
  assert.deepEqual(usage.projects, [{ name: 'boutique', tokens: 4000 }, { name: 'api', tokens: 400 }]);
  assert.deepEqual(usage.tools, [{ name: 'claude', tokens: 4000 }, { name: 'codex', tokens: 400 }]);
});

test('les jours de plus d’un mois sont oubliés', () => {
  let time = noon(1);
  const store = createPetStore({ path: temp(), now: () => time });
  store.add('c1', 10, 'codex', 'api');
  time = new Date(2027, 2, 1, 12).getTime();
  store.add('c1', 5, 'codex', 'api');
  assert.equal(store.usage(90).total, 5);
});
