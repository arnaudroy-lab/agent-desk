import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPetStore } from '../src/pets.js';
import { dailyQuest, coinsOf, DAILY, DAILY_REWARD } from '../public/shop.js';

const temp = () => join(mkdtempSync(join(tmpdir(), 'desk-daily-')), 'pets.json');
const quest = (startedAt, more = {}) => ({ title: 'q', project: 'p', startedAt, endedAt: startedAt + 1000, done: true, actions: 1, failures: 0, team: 0, ...more });
const day = (n) => `2027-01-0${n}`;

test('l’objectif change avec le jour et reste le même toute la journée', () => {
  const ids = DAILY.map((_, i) => dailyQuest(day(i + 1), []).id);
  assert.equal(new Set(ids).size, DAILY.length);
  assert.equal(dailyQuest(day(1), []).id, ids[0]);
});

test('la progression de chaque objectif se lit dans les quêtes réussies', () => {
  const quests = [quest(0), quest(1, { team: 2 }), quest(2, { project: 'autre', failures: 1 }), quest(3, { done: false })];
  const progress = Object.fromEntries(DAILY.map((goal) => [goal.id, goal.count(quests.filter((q) => q.done))]));
  assert.deepEqual(progress, { project: 2, clean: 2, total: 3, team: 1, boss: 1 });
});

test('l’objectif atteint paie une seule fois dans la journée', async () => {
  const now = () => new Date(2027, 0, 1, 12).getTime();
  const store = createPetStore({ path: temp(), now });
  const goal = dailyQuest(day(1), []);
  // De quoi remplir n'importe lequel des objectifs.
  const quests = Array.from({ length: 6 }, (_, i) => quest(now() - 100000 + i, { team: 1, failures: i === 0 ? 1 : 0 }));
  store.keepQuests('s1', quests);
  await store.save();
  const first = store.tavern();
  assert.equal(first.quest.done, true);
  assert.equal(first.quest.id, goal.id);
  await store.save();
  assert.equal(store.tavern().coins, first.coins);
  assert.equal(first.coins, coinsOf(quests) + DAILY_REWARD);
});
