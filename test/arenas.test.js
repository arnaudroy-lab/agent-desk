import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENAS, isOpen, highestOpen, unsentWins } from '../public/arenas.js';
import { newDuel, playTurn } from '../public/duel.js';

test('quatre lieux, ouverts l’un après l’autre', () => {
  assert.deepEqual(ARENAS.map((a) => a.id), ['yard', 'forest', 'crypt', 'volcano']);
  assert.deepEqual([isOpen('yard', []), isOpen('forest', []), isOpen('forest', ['yard']), isOpen('crypt', ['yard']), isOpen('inconnu', ['yard'])], [true, false, true, false, false]);
  assert.equal(highestOpen([]).id, 'yard');
  assert.equal(highestOpen(['yard', 'forest']).id, 'crypt');
  assert.equal(highestOpen(['yard', 'forest', 'crypt', 'volcano']).id, 'volcano');
});

// Chances de gagner d'un joueur avisé, sur une suite de hasard fixée pour que le test soit stable.
function odds(level, gear) {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const bonus = { attack: gear, guard: gear, heal: gear };
  let won = 0;
  for (let n = 0; n < 2000; n++) {
    let s = newDuel(1, random, bonus, ARENAS[level - 1].foes);
    while (!s.over) s = playTurn(s, s.intent === 'heavy' ? 'parry' : s.hp <= 12 && s.potions ? 'potion' : 'strike', random);
    won += s.over === 'won';
  }
  return won / 2000;
}

test('chaque niveau demande un meilleur équipement', () => {
  assert.ok(odds(1, 0) > 0.95);
  assert.ok(odds(2, 0) < 0.7 && odds(2, 1) > 0.9);
  assert.ok(odds(3, 1) < 0.6 && odds(3, 2) > 0.9);
  assert.ok(odds(4, 2) < 0.55 && odds(4, 3) > 0.85);
});

test('le duel prend les monstres du lieu et les nomme', () => {
  const duel = newDuel(1, () => 0, undefined, ARENAS[1].foes);
  assert.equal(duel.foeHp, 32);
  assert.equal(duel.log, 'Le loup des brumes s’avance.');
  const last = playTurn({ ...duel, foe: 2, foeHp: 1, intent: 'hit' }, 'strike', () => 0);
  assert.deepEqual([last.over, last.log], ['won', 'Victoire : le tréant est à terre.']);
});

test('une victoire que le desk n’a pas reçue est renvoyée, dans l’ordre des lieux', () => {
  assert.deepEqual(unsentWins(new Set(['forest', 'yard']), []), ['yard', 'forest']);
  assert.deepEqual(unsentWins(new Set(['yard', 'forest']), ['yard']), ['forest']);
  assert.deepEqual(unsentWins(new Set(['yard']), ['yard']), []);
});
