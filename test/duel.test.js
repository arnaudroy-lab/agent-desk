import test from 'node:test';
import assert from 'node:assert/strict';
import { newDuel, playTurn, potionsFor, needsAttention, FOES, HERO_HP } from '../public/duel.js';

const fixed = (value) => () => value;
const facing = (intent, extra = {}) => ({ ...newDuel(1, fixed(0)), intent, ...extra });

test('frapper blesse le monstre et l’expose à son coup', () => {
  const after = playTurn(facing('hit'), 'strike', fixed(0));
  assert.equal(after.foeHp, FOES[0].hp - 6);
  assert.equal(after.hp, HERO_HP - FOES[0].hit);
});

test('parer arrête le grand coup et riposte, mais amortit seulement le petit', () => {
  const heavy = playTurn(facing('heavy'), 'parry', fixed(0));
  assert.deepEqual([heavy.hp, heavy.foeHp], [HERO_HP, FOES[0].hp - 8]);
  const light = playTurn(facing('hit'), 'parry', fixed(0));
  assert.deepEqual([light.hp, light.foeHp], [HERO_HP - Math.ceil(FOES[0].hit / 2), FOES[0].hp]);
});

test('une potion soigne sans dépasser le maximum, et ne se boit qu’une fois', () => {
  const after = playTurn(facing('rest', { hp: 20 }), 'potion', fixed(0));
  assert.deepEqual([after.hp, after.potions], [HERO_HP, 0]);
  const empty = facing('hit', { potions: 0 });
  assert.equal(playTurn(empty, 'potion', fixed(0)), empty);
});

test('un monstre vaincu laisse la place au suivant, le dernier donne la victoire', () => {
  const next = playTurn(facing('hit', { foeHp: 1, hp: 10 }), 'strike', fixed(0));
  assert.deepEqual([next.foe, next.foeHp, next.hp, next.over], [1, FOES[1].hp, 20, null]);
  const last = playTurn(facing('hit', { foe: FOES.length - 1, foeHp: 1 }), 'strike', fixed(0));
  assert.equal(last.over, 'won');
  assert.equal(playTurn(last, 'strike', fixed(0)), last);
});

test('à zéro, le héros a perdu', () => {
  assert.equal(playTurn(facing('heavy', { hp: 3 }), 'strike', fixed(0)).over, 'lost');
});

test('les potions viennent des objets rares du sac, trois au plus', () => {
  assert.equal(potionsFor([]), 1);
  assert.equal(potionsFor([{ rarity: 'common' }, { rarity: 'rare' }]), 2);
  assert.equal(potionsFor(Array(6).fill({ rarity: 'legendary' })), 3);
});

test('le duel s’interrompt pour un agent qui attend', () => {
  const calm = { id: 'a', status: 'working', requests: [] };
  assert.equal(needsAttention([calm]), null);
  assert.equal(needsAttention([calm, { id: 'b', status: 'waiting', requests: [] }]).id, 'b');
  assert.equal(needsAttention([calm, { id: 'c', status: 'permission', requests: [{ id: 1 }] }]).id, 'c');
});

test('chaque tour dit ce qui s’est passé, pour les effets à l’écran', () => {
  assert.deepEqual(playTurn(facing('hit'), 'strike', fixed(0)).fx, { action: 'strike', dealt: 6, taken: FOES[0].hit, healed: 0, killed: false });
  assert.deepEqual(playTurn(facing('heavy'), 'parry', fixed(0)).fx, { action: 'parry', dealt: 8, taken: 0, healed: 0, killed: false });
  assert.deepEqual(playTurn(facing('rest', { hp: 20 }), 'potion', fixed(0)).fx, { action: 'potion', dealt: 0, taken: 0, healed: 10, killed: false });
  assert.deepEqual(playTurn(facing('hit', { foeHp: 1 }), 'strike', fixed(0)).fx, { action: 'strike', dealt: 6, taken: 0, healed: 0, killed: true });
});
