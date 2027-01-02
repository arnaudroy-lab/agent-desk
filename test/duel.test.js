import test from 'node:test';
import assert from 'node:assert/strict';
import { newDuel, levelBonus, playTurn, skillsFor, potionsFor, needsAttention, FOES, HERO_HP, heroChoices, bonusText } from '../public/duel.js';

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

const armed = (intent, bonus, extra = {}) => ({ ...newDuel(1, fixed(0), { attack: 0, guard: 0, heal: 0, ...bonus }), intent, ...extra });

test('l’arme frappe plus fort, à la frappe comme à la riposte', () => {
  assert.equal(playTurn(armed('hit', { attack: 3 }), 'strike', fixed(0)).foeHp, FOES[0].hp - 9);
  assert.equal(playTurn(armed('heavy', { attack: 2 }), 'parry', fixed(0)).foeHp, FOES[0].hp - 10);
});

test('le bouclier amortit, mais un coup qui porte fait toujours au moins un dégât', () => {
  assert.equal(playTurn(armed('hit', { guard: 9 }), 'strike', fixed(0)).hp, HERO_HP - 1);
  assert.equal(playTurn(armed('rest', { guard: 9 }), 'strike', fixed(0)).hp, HERO_HP);
});

test('le compagnon soigne chaque tour, sans dépasser le maximum', () => {
  const after = playTurn(armed('rest', { heal: 2 }, { hp: 10 }), 'strike', fixed(0));
  assert.deepEqual([after.hp, after.fx.healed], [12, 2]);
  assert.equal(playTurn(armed('rest', { heal: 3 }), 'strike', fixed(0)).hp, HERO_HP);
});

test('le choix met en tête le dernier héros joué, puis le mieux équipé, puis le plus expérimenté', () => {
  const hero = (id, level, gear) => ({ id, pet: { level }, gear });
  const all = [hero('a', 9), hero('b', 2, { weapon: 'runeblade' }), hero('c', 12)];
  assert.deepEqual(heroChoices(all).map((h) => h.id), ['b', 'c', 'a']);
  assert.deepEqual(heroChoices(all, 'a').map((h) => h.id), ['a', 'b', 'c']);
  assert.deepEqual(heroChoices([]), []);
  assert.equal(bonusText({ attack: 3, guard: 1, heal: 0 }), '+3 dégâts · −1 subi');
  assert.equal(bonusText({ attack: 0, guard: 0, heal: 0 }), 'Sans équipement');
});

test('une session terminée n’est plus proposée comme héros', () => {
  assert.deepEqual(heroChoices([{ id: 'a', status: 'ended' }, { id: 'b', status: 'idle' }]).map((h) => h.id), ['b']);
});

test('le niveau du héros donne des points de vie et des dégâts', () => {
  assert.deepEqual(levelBonus(1), { hp: 30, attack: 0 });
  assert.deepEqual(levelBonus(undefined), { hp: 30, attack: 0 });
  assert.deepEqual(levelBonus(9), { hp: 46, attack: 1 });
  assert.deepEqual(levelBonus(16), { hp: 60, attack: 2 });
  // Après le niveau 16, un PV par niveau, vingt au plus.
  assert.deepEqual([levelBonus(26).hp, levelBonus(36).hp, levelBonus(90).hp], [70, 80, 80]);
  const duel = newDuel(1, () => 0, undefined, undefined, 9);
  assert.deepEqual([duel.hp, duel.maxHp, duel.strength], [46, 46, 1]);
  assert.equal(playTurn(duel, 'strike', () => 0).fx.dealt, 7);
  assert.equal(playTurn({ ...duel, hp: 40 }, 'potion', () => 0).fx.healed, 6);
});

const veteran = (intent, level, extra = {}) => ({ ...newDuel(1, fixed(0), undefined, undefined, level), intent, ...extra });

test('les techniques viennent aux niveaux 5, 10 et 20', () => {
  assert.deepEqual([1, 5, 10, 20].map((level) => skillsFor(level).map((s) => s.id)), [[], ['power'], ['power', 'breath'], ['power', 'breath', 'riposte']]);
  const young = veteran('hit', 4);
  assert.equal(playTurn(young, 'power', fixed(0)), young);
});

test('le coup puissant double les dégâts, une seule fois, et le monstre répond', () => {
  const after = playTurn(veteran('hit', 5), 'power', fixed(0));
  assert.deepEqual([after.fx.dealt, after.fx.taken, after.used], [12, FOES[0].hit, ['power']]);
  assert.equal(playTurn(after, 'power', fixed(0)), after);
});

test('le second souffle rend la moitié des PV sans dépasser le maximum', () => {
  const low = veteran('rest', 10, { hp: 5 });
  assert.equal(playTurn(low, 'breath', fixed(0)).hp, 5 + Math.round(low.maxHp / 2));
  assert.equal(playTurn({ ...low, hp: low.maxHp - 1 }, 'breath', fixed(0)).hp, low.maxHp);
});

test('la riposte ne part que sur un grand coup, qu’elle renvoie', () => {
  const calm = veteran('hit', 20);
  assert.equal(playTurn(calm, 'riposte', fixed(0)), calm);
  const after = playTurn(veteran('heavy', 20, { foeHp: 99 }), 'riposte', fixed(0));
  assert.deepEqual([after.fx.dealt, after.fx.taken, after.foeHp], [FOES[0].hit * 3, 0, 99 - FOES[0].hit * 3]);
});

const against = (trait, intent, extra = {}, random = fixed(0.9)) => ({ ...newDuel(1, random, undefined, [{ name: 'X', the: 'le x', cell: 0, hp: 100, hit: 5, trait }], 20), intent, ...extra });

test('la carapace n’arrête que la moitié d’une frappe simple', () => {
  assert.equal(playTurn(against('shell', 'rest'), 'strike', fixed(0)).fx.dealt, 4);
  assert.equal(playTurn(against('shell', 'rest'), 'power', fixed(0)).fx.dealt, 16);
  assert.equal(playTurn(against('shell', 'heavy'), 'parry', fixed(0)).fx.dealt, 10);
});

test('qui craint la parade reçoit le double de sa riposte', () => {
  assert.equal(playTurn(against('parry', 'heavy'), 'parry', fixed(0)).fx.dealt, 20);
  assert.equal(playTurn(against('parry', 'rest'), 'strike', fixed(0)).fx.dealt, 8);
});

test('qui régénère regagne 4 PV, sauf après un coup puissant ou une riposte, sans dépasser son maximum', () => {
  const hurt = { foeHp: 50 };
  assert.equal(playTurn(against('regen', 'rest', hurt), 'strike', fixed(0)).foeHp, 50 - 8 + 4);
  assert.equal(playTurn(against('regen', 'rest', hurt), 'power', fixed(0)).foeHp, 50 - 16);
  assert.equal(playTurn(against('regen', 'heavy', hurt), 'riposte', fixed(0)).foeHp, 50 - 15);
  assert.equal(playTurn(against('regen', 'rest'), 'potion', fixed(0)).foeHp, 100);
});

test('l’insaisissable esquive une frappe sur trois, jamais la parade', () => {
  assert.equal(playTurn(against('dodge', 'rest'), 'strike', fixed(0)).fx.dealt, 0);
  assert.equal(playTurn(against('dodge', 'rest'), 'strike', fixed(0.5)).fx.dealt, 9);
  assert.equal(playTurn(against('dodge', 'heavy'), 'parry', fixed(0)).fx.dealt, 10);
});

test('une parade réussie empêche aussi de régénérer, et le regain est dit', () => {
  assert.equal(playTurn(against('regen', 'heavy', { foeHp: 50 }), 'parry', fixed(0)).foeHp, 40);
  const healed = playTurn(against('regen', 'rest', { foeHp: 50 }), 'strike', fixed(0));
  assert.match(healed.log, /Il regagne 4/);
  assert.doesNotMatch(playTurn(against('regen', 'rest'), 'potion', fixed(0)).log, /regagne/);
});

const classed = (heroClass, intent, extra = {}) => ({ ...newDuel(1, fixed(0), undefined, FOES, 1, heroClass), intent, ...extra });

test('chaque classe a sa technique, une fois par combat, et l’aspirant aucune', () => {
  const shell = [{ ...FOES[0], trait: 'shell', hp: 100 }];
  const scout = playTurn(classed('Éclaireur', 'hit', { foes: shell, foeHp: 100 }), 'scout', fixed(0));
  assert.equal(scout.foeHp, 100 - 9); // 6 + 3, la carapace ne compte pas
  assert.equal(playTurn(scout, 'scout', fixed(0)), scout);
  const anvil = playTurn(classed('Forgeron', 'heavy'), 'anvil', fixed(0));
  assert.deepEqual([anvil.hp, anvil.foeHp], [HERO_HP, FOES[0].hp]);
  assert.equal(playTurn(classed('Guerrier', 'rest'), 'slash', fixed(0)).foeHp, FOES[0].hp - 9);
  const rally = playTurn(classed('Capitaine', 'rest', { hp: 10 }), 'rally', fixed(0));
  assert.deepEqual([rally.hp, rally.foeHp], [18, FOES[0].hp - 12]);
  const plain = classed('Aspirant', 'rest');
  for (const id of ['scout', 'anvil', 'slash', 'rally']) assert.equal(playTurn(plain, id, fixed(0)), plain);
  const other = classed('Guerrier', 'rest');
  assert.equal(playTurn(other, 'anvil', fixed(0)), other);
});
