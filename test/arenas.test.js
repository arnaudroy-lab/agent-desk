import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENAS, arenaById, isOpen, unsentWins, titleOf } from '../public/arenas.js';
import { newDuel, playTurn } from '../public/duel.js';

test('quatre lieux, ouverts l’un après l’autre', () => {
  assert.deepEqual(ARENAS.map((a) => a.id), ['yard', 'forest', 'crypt', 'volcano']);
  assert.deepEqual([isOpen('yard', []), isOpen('forest', []), isOpen('forest', ['yard']), isOpen('crypt', ['yard']), isOpen('inconnu', ['yard'])], [true, false, true, false, false]);
});

// Chances de gagner d'un joueur avisé, sur une suite de hasard fixée pour que le test soit stable.
function odds(id, level, gear) {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const bonus = { attack: gear, guard: gear, heal: gear };
  let won = 0;
  for (let n = 0; n < 2000; n++) {
    let s = newDuel(1, random, bonus, arenaById(id).foes, level);
    while (!s.over) {
      const ready = (skill) => playTurn(s, skill, () => 0.5) !== s;
      const action = s.intent === 'heavy' ? (ready('riposte') ? 'riposte' : 'parry')
        : s.hp <= s.maxHp / 2.5 && ready('breath') ? 'breath' : s.hp <= 12 && s.potions ? 'potion' : ready('power') ? 'power' : 'strike';
      s = playTurn(s, action, random);
    }
    won += s.over === 'won';
  }
  return won / 2000;
}

test('au niveau d’entrée, un lieu est risqué sans équipement et gagnable avec', () => {
  assert.ok(odds('yard', 1, 0) > 0.95);
  // De plus en plus dur sans équipement : environ 40 %, 25 % puis 20 %.
  for (const [id, level, low, high] of [['forest', 5, 0.35, 0.47], ['crypt', 10, 0.2, 0.3], ['volcano', 20, 0.14, 0.25]]) {
    const bare = odds(id, level, 0);
    assert.ok(bare > low && bare < high, `${id} ${bare}`);
    assert.ok(odds(id, level, 1) > 0.7, id);
    assert.ok(odds(id, level, 2) > 0.95, id);
  }
  // Monter encore aide, sans rendre l'équipement inutile sur le volcan.
  assert.ok(odds('volcano', 40, 0) > odds('volcano', 20, 0) && odds('volcano', 40, 0) < 0.75);
});

test('le duel prend les monstres du lieu et les nomme', () => {
  const duel = newDuel(1, () => 0, undefined, ARENAS[1].foes);
  assert.equal(duel.foeHp, 29);
  assert.equal(duel.log, 'Le loup des brumes s’avance.');
  const last = playTurn({ ...duel, foe: 2, foeHp: 1, intent: 'hit' }, 'strike', () => 0);
  assert.deepEqual([last.over, last.log], ['won', 'Victoire : le tréant est à terre.']);
});

test('les victoires en attente repartent dans l’ordre des lieux, chacune avec son héros', () => {
  const won = [{ arena: 'forest', project: 'a' }, { arena: 'yard', project: 'b' }];
  assert.deepEqual(unsentWins(won).map((w) => `${w.arena}:${w.project}`), ['yard:b', 'forest:a']);
  assert.deepEqual(unsentWins([]), []);
});

test('le titre affiché est celui du lieu le plus haut', () => {
  assert.deepEqual([titleOf([]), titleOf(['yard']), titleOf(['volcano', 'forest']), titleOf(['inconnu'])], [null, 'Recrue', 'Tueur de dragon', null]);
});

test('le niveau du héros ouvre un lieu sans la victoire d’avant, et un lieu gagné reste ouvert', () => {
  assert.deepEqual(ARENAS.map((a) => a.unlock), [1, 5, 10, 20]);
  assert.deepEqual([isOpen('forest', [], 4), isOpen('forest', [], 5), isOpen('crypt', [], 15), isOpen('volcano', [], 19), isOpen('volcano', [], 20)], [false, true, true, false, true]);
  assert.equal(isOpen('crypt', ['crypt'], 1), true);
});
