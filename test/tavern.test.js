import test from 'node:test';
import assert from 'node:assert/strict';
import { zoneOf, place } from '../public/tavern.js';

const agent = (id, more = {}) => ({ id, status: 'idle', requests: [], background: [], updatedAt: 0, ...more });

test('chacun va à sa place : comptoir, tables ou coin du feu', () => {
  for (const status of ['permission', 'question', 'waiting', 'reply']) assert.equal(zoneOf(agent('a', { status })), 'counter');
  assert.equal(zoneOf(agent('a', { status: 'working', requests: [{}] })), 'counter');
  assert.equal(zoneOf(agent('a', { status: 'working' })), 'table');
  assert.equal(zoneOf(agent('a', { status: 'stopping' })), 'table');
  assert.equal(zoneOf(agent('a', { background: [{}] })), 'table');
  assert.equal(zoneOf(agent('a')), 'hearth');
  assert.equal(zoneOf(agent('a', { status: 'ended' })), 'hearth');
});

test('tous les agents entrent dans la salle, sans que deux occupent la même place', () => {
  const list = Array.from({ length: 24 }, (_, i) => agent(`x${i}`, { status: ['idle', 'working', 'question'][i % 3] }));
  const spots = place(list);
  assert.deepEqual(spots.map((spot) => spot.id), list.map((a) => a.id));
  assert.equal(new Set(spots.map((spot) => `${spot.x}:${spot.y}`)).size, list.length);
  for (const { x, y } of spots) assert.ok(x > 0 && x < 100 && y > 0 && y < 100, `${x}:${y} hors de la salle`);
});

test('le comptoir est à gauche, le feu à droite, les tables devant', () => {
  const [counter, hearth, table] = place([agent('a', { status: 'question' }), agent('b'), agent('c', { status: 'working' })]);
  assert.ok(counter.x < 50 && hearth.x > 50);
  assert.ok(table.y > counter.y && table.y > hearth.y);
});
