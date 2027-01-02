import { localized } from './i18n/index.js';

// Les lieux de duel : leur décor, leurs trois monstres et leur place sur la carte.
const foe = (arena, cell, hp, hit, trait = null) => localized({ cell, hp, hit, trait }, { name: `foe.${arena}.${cell}.name`, the: `foe.${arena}.${cell}.the` });

// La faiblesse ou la défense d'un monstre, dite sous son nom.
export const TRAITS = Object.fromEntries(['shell', 'parry', 'regen', 'dodge']
  .map((id) => [id, localized({}, { name: `trait.${id}.name`, hint: `trait.${id}.hint` })]));

export const ARENAS = [
  localized({ id: 'yard', level: 1, unlock: 1, background: 'arena.webp', sheet: 'monsters.webp',
    foes: [foe('yard', 0, 24, 3), foe('yard', 1, 30, 4), foe('yard', 2, 40, 5)] }, { name: 'arena.yard.name', title: 'arena.yard.title' }),
  localized({ id: 'forest', level: 2, unlock: 5, background: 'arena-forest.webp', sheet: 'foes-forest.webp',
    foes: [foe('forest', 0, 29, 5, 'parry'), foe('forest', 1, 36, 6, 'dodge'), foe('forest', 2, 45, 7, 'regen')] }, { name: 'arena.forest.name', title: 'arena.forest.title' }),
  localized({ id: 'crypt', level: 3, unlock: 10, background: 'arena-crypt.webp', sheet: 'foes-crypt.webp',
    foes: [foe('crypt', 0, 51, 7, 'shell'), foe('crypt', 1, 64, 8, 'dodge'), foe('crypt', 2, 78, 9, 'parry')] }, { name: 'arena.crypt.name', title: 'arena.crypt.title' }),
  localized({ id: 'volcano', level: 4, unlock: 20, background: 'arena-volcano.webp', sheet: 'foes-volcano.webp',
    foes: [foe('volcano', 0, 56, 9, 'regen'), foe('volcano', 1, 69, 10, 'shell'), foe('volcano', 2, 84, 11)] }, { name: 'arena.volcano.name', title: 'arena.volcano.title' }),
];

export const arenaById = (id) => ARENAS.find((arena) => arena.id === id);

// Un lieu s'ouvre au niveau du héros, ou quand le précédent est gagné ; gagné, il le reste.
export function isOpen(id, cleared = [], level = 1) {
  const index = ARENAS.findIndex((arena) => arena.id === id);
  if (index < 0) return false;
  return level >= ARENAS[index].unlock || cleared.includes(id) || (index > 0 && cleared.includes(ARENAS[index - 1].id));
}

export const stars = (arena) => '★'.repeat(arena.level);


// Le titre d'un héros : celui du lieu le plus haut qu'il a gagné.
export const titleIdOf = (ids = []) => ARENAS.filter((arena) => ids.includes(arena.id)).at(-1)?.id ?? null;
export const titleOf = (ids = []) => arenaById(titleIdOf(ids))?.title ?? null;

// Les victoires que le desk n'a pas encore reçues : à renvoyer, la précédente d'abord.
export const unsentWins = (won) => [...won].sort((a, b) => ARENAS.findIndex((x) => x.id === a.arena) - ARENAS.findIndex((x) => x.id === b.arena));
