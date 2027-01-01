// Les lieux de duel : leur décor, leurs trois monstres et leur place sur la carte.
const foe = (name, the, cell, hp, hit) => ({ name, the, cell, hp, hit });

export const ARENAS = [
  { id: 'yard', name: 'Cour d’entraînement', level: 1, unlock: 1, background: 'arena.webp', sheet: 'monsters.webp',
    foes: [foe('Golem', 'le golem', 0, 24, 3), foe('Gobelin', 'le gobelin', 1, 30, 4), foe('Dragon', 'le dragon', 2, 40, 5)] },
  { id: 'forest', name: 'Forêt maudite', level: 2, unlock: 5, background: 'arena-forest.webp', sheet: 'foes-forest.webp',
    foes: [foe('Loup des brumes', 'le loup des brumes', 0, 35, 6), foe('Araignée géante', 'l’araignée géante', 1, 44, 7), foe('Tréant', 'le tréant', 2, 55, 8)] },
  { id: 'crypt', name: 'Crypte oubliée', level: 3, unlock: 10, background: 'arena-crypt.webp', sheet: 'foes-crypt.webp',
    foes: [foe('Squelette', 'le squelette', 0, 48, 8), foe('Spectre', 'le spectre', 1, 60, 9), foe('Liche', 'la liche', 2, 74, 10)] },
  { id: 'volcano', name: 'Volcan', level: 4, unlock: 20, background: 'arena-volcano.webp', sheet: 'foes-volcano.webp',
    foes: [foe('Salamandre', 'la salamandre', 0, 60, 10), foe('Golem de lave', 'le golem de lave', 1, 74, 11), foe('Dragon noir', 'le dragon noir', 2, 91, 12)] },
];

export const arenaById = (id) => ARENAS.find((arena) => arena.id === id);

// Un lieu s'ouvre au niveau du héros, ou quand le précédent est gagné ; gagné, il le reste.
export function isOpen(id, cleared = [], level = 1) {
  const index = ARENAS.findIndex((arena) => arena.id === id);
  if (index < 0) return false;
  return level >= ARENAS[index].unlock || cleared.includes(id) || (index > 0 && cleared.includes(ARENAS[index - 1].id));
}

export const stars = (arena) => '★'.repeat(arena.level);


// Les victoires annoncées que le desk ne connaît pas encore : à renvoyer, la précédente d'abord.
export const unsentWins = (won, cleared) => ARENAS.filter((arena) => won.has(arena.id) && !cleared.includes(arena.id)).map((arena) => arena.id);
