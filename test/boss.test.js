import test from 'node:test';
import assert from 'node:assert/strict';
import { bossFor } from '../public/boss.js';

const agent = (quest) => ({ status: 'working', quests: [{ title: 't', startedAt: 0, endedAt: null, actions: 0, failures: 0, ...quest }] });

test('un boss paraît quand la quête dure ou trébuche, et disparaît quand elle finit', () => {
  assert.equal(bossFor(agent({}), 60000), null);
  assert.equal(bossFor(agent({}), 4 * 60000).name, 'Golem du long travail');
  assert.equal(bossFor(agent({ failures: 1 }), 60000).name, 'Gobelin des bugs');
  assert.equal(bossFor(agent({ failures: 1 }), 20 * 60000).name, 'Dragon de la quête sans fin');
  assert.equal(bossFor(agent({ endedAt: 5 }), 20 * 60000), null);
  assert.equal(bossFor({ status: 'working', quests: [] }, 0), null);
});

test('sa vie baisse avec les actions réussies, remonte sur un échec et ne tombe jamais à zéro', () => {
  const hp = (quest) => bossFor(agent(quest), 4 * 60000).hp;
  assert.equal(hp({}), 100);
  assert.ok(hp({ actions: 20 }) < hp({ actions: 10 }));
  assert.ok(hp({ actions: 20, failures: 3 }) > hp({ actions: 20 }));
  assert.equal(hp({ actions: 100000 }), 1);
});
