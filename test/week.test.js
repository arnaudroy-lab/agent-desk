import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPetStore } from '../src/pets.js';

const temp = () => join(mkdtempSync(join(tmpdir(), 'desk-week-')), 'pets.json');
const now = () => new Date(2027, 0, 10, 12).getTime();
const quest = (ago, minutes, more = {}) => ({ title: 'secret', project: 'client-x', startedAt: now() - ago, endedAt: now() - ago + minutes * 60000, done: true, actions: 1, failures: 0, team: 0, ...more });
const DAY = 86400000;

test('le bilan compte la semaine, sans aucun nom de projet ni titre', () => {
  const store = createPetStore({ path: temp(), now });
  store.add('s1', 200000, 'codex', 'client-x');
  store.keepQuests('s1', [quest(DAY, 1), quest(2 * DAY, 5), quest(3 * DAY, 20), quest(3 * DAY - 1, 1, { done: false }), quest(9 * DAY, 20)]);
  const week = store.week();
  assert.equal(week.done, 3);
  assert.equal(week.tokens, 200000);
  assert.deepEqual(week.bosses, { golem: 1, goblin: 0, dragon: 1 });
  assert.equal(week.levels, 6);
  assert.deepEqual(week.heroes, [{ tool: 'codex', stage: 'apprentice', level: 7, gained: 6 }]);
  assert.doesNotMatch(JSON.stringify(week), /client-x|secret|s1/);
});
