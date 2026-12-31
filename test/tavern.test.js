import test from 'node:test';
import assert from 'node:assert/strict';
import { zoneOf, place, poseX } from '../public/tavern.js';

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

test('le décor enchaîne ses quatre poses, côte à côte dans la planche', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(poseX), [0, 1254, 2508, 3762, 0]);
});

test('jusqu’à huit au comptoir, huit au feu et sept à la table, personne ne se chevauche', () => {
  const group = (status, count) => Array.from({ length: count }, (_, i) => agent(`${status}${i}`, { status }));
  for (const [counter, hearth, table] of [[0, 4, 0], [8, 8, 0], [4, 4, 7], [1, 8, 7], [8, 1, 3]]) {
    const spots = place([...group('question', counter), ...group('idle', hearth), ...group('working', table)]);
    for (const [i, a] of spots.entries()) {
      for (const b of spots.slice(i + 1)) {
        // Deux rangées : un héros et son nom tiennent dans 16 %. Une même rangée : 9 % pour un corps.
        assert.ok(Math.abs(a.y - b.y) >= 16 || (a.y === b.y && Math.abs(a.x - b.x) >= 9), `${a.id} et ${b.id} se chevauchent (${counter}/${hearth}/${table})`);
        // Les noms d'une même rangée se partagent la place.
        if (a.y === b.y) assert.ok((a.room + b.room) / 2 <= Math.abs(a.x - b.x) + 0.01, `noms de ${a.id} et ${b.id}`);
      }
    }
  }
});
