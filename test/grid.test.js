import test from 'node:test';
import assert from 'node:assert/strict';
import { cells, pageCount, needsYou, waitingPages } from '../public/grid.js';

const agent = (id, slot, status = 'idle', requests = []) => ({ id, slot, status, requests });

test('chaque agent est à sa place dans une grille de 16', () => {
  const grid = cells([agent('a', 0), agent('b', 5), agent('c', 17)], 0);
  assert.equal(grid.length, 16);
  assert.deepEqual([grid[0].id, grid[5].id, grid[1]], ['a', 'b', null]);
  assert.equal(cells([agent('c', 17)], 1)[1].id, 'c');
  assert.equal(pageCount([agent('c', 17)]), 2);
  assert.equal(pageCount([]), 1);
});

test('un agent sans place encore attribuée remplit la première case libre', () => {
  const grid = cells([agent('new'), agent('a', 0)], 0);
  assert.deepEqual([grid[0].id, grid[1].id], ['a', 'new']);
  assert.equal(pageCount([agent('new')]), 1);
});

test('« besoin de toi » et pages à signaler', () => {
  assert.ok(needsYou(agent('a', 0, 'working')));
  assert.ok(needsYou(agent('a', 0, 'waiting')));
  assert.ok(needsYou(agent('a', 0, 'permission', [{ id: 1 }])));
  assert.ok(!needsYou(agent('a', 0, 'idle')));
  assert.deepEqual([...waitingPages([agent('a', 0, 'working'), agent('b', 20, 'question', [{ id: 1 }])])], [1]);
});
