import test from 'node:test';
import assert from 'node:assert/strict';
import { swipeStep, createWheelPager } from '../public/swipe.js';

test('un glissement horizontal net change de grille, dans son sens', () => {
  assert.equal(swipeStep(-80, 10), 1);
  assert.equal(swipeStep(80, 10), -1);
  assert.equal(swipeStep(-30, 0), 0);
  assert.equal(swipeStep(-80, 90), 0);
});

test('au pavé tactile, un geste ne tourne qu’une page', () => {
  let now = 0;
  const wheel = createWheelPager(() => now);
  const steps = [20, 20, 20, 40, 40].map((dx) => { now += 16; return wheel(dx, 0); });
  assert.deepEqual(steps, [0, 0, 1, 0, 0]);
  now += 400;
  assert.equal(wheel(-60, 0), -1);
  now += 400;
  assert.equal(wheel(10, 80), 0);
});
