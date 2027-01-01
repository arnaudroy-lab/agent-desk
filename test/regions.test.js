import test from 'node:test';
import assert from 'node:assert/strict';
import { REGIONS, LAND_REGIONS, neighbor } from '../public/regions.js';
import { ARENAS } from '../public/arenas.js';

test('neuf régions, une par case, dont quatre à arène', () => {
  assert.equal(new Set(REGIONS.map((r) => `${r.col},${r.row}`)).size, 9);
  assert.ok(REGIONS.every((r) => [0, 1, 2].includes(r.col) && [0, 1, 2].includes(r.row) && r.background.endsWith('.webp')));
  assert.deepEqual(REGIONS.filter((r) => r.arena).map((r) => r.arena).sort(), ARENAS.map((a) => a.id).sort());
  assert.deepEqual(LAND_REGIONS, ['village', 'plains', 'lake', 'desert', 'mountains']);
});

test('chaque région libre a son lieu, le village et les arènes n’en ont pas', () => {
  assert.deepEqual(Object.fromEntries(REGIONS.filter((r) => r.site).map((r) => [r.id, r.site])), { mountains: 'hall', lake: 'merchant', desert: 'caravan', plains: 'board' });
});

test('on passe à la voisine, et rien ne bouge au bord du monde', () => {
  assert.deepEqual([neighbor('village', 1, 0), neighbor('village', -1, 0), neighbor('village', 0, -1), neighbor('village', 0, 1)], ['desert', 'lake', 'mountains', 'plains']);
  assert.deepEqual([neighbor('forest', -1, 0), neighbor('forest', 0, -1), neighbor('crypt', 1, 0), neighbor('crypt', 0, 1)], ['forest', 'forest', 'crypt', 'crypt']);
});
