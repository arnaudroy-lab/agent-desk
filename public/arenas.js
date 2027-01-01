// Les lieux de duel : leur décor, leurs trois monstres et leur place sur la carte.
const foe = (name, the, cell, hp, hit) => ({ name, the, cell, hp, hit });

export const ARENAS = [
  { id: 'yard', name: 'Cour d’entraînement', level: 1, background: 'arena.webp', sheet: 'monsters.webp', spot: { x: 50, y: 90 },
    foes: [foe('Golem', 'le golem', 0, 24, 3), foe('Gobelin', 'le gobelin', 1, 30, 4), foe('Dragon', 'le dragon', 2, 40, 5)] },
  { id: 'forest', name: 'Forêt maudite', level: 2, background: 'arena-forest.webp', sheet: 'foes-forest.webp', spot: { x: 15, y: 11 },
    foes: [foe('Loup des brumes', 'le loup des brumes', 0, 32, 5), foe('Araignée géante', 'l’araignée géante', 1, 40, 6), foe('Tréant', 'le tréant', 2, 50, 7)] },
  { id: 'crypt', name: 'Crypte oubliée', level: 3, background: 'arena-crypt.webp', sheet: 'foes-crypt.webp', spot: { x: 16, y: 43 },
    foes: [foe('Squelette', 'le squelette', 0, 40, 7), foe('Spectre', 'le spectre', 1, 50, 8), foe('Liche', 'la liche', 2, 62, 9)] },
  { id: 'volcano', name: 'Volcan', level: 4, background: 'arena-volcano.webp', sheet: 'foes-volcano.webp', spot: { x: 81, y: 23 },
    foes: [foe('Salamandre', 'la salamandre', 0, 50, 9), foe('Golem de lave', 'le golem de lave', 1, 62, 10), foe('Dragon noir', 'le dragon noir', 2, 76, 11)] },
];

export const arenaById = (id) => ARENAS.find((arena) => arena.id === id);

// Un lieu s'ouvre quand le précédent est gagné.
export function isOpen(id, cleared = []) {
  const index = ARENAS.findIndex((arena) => arena.id === id);
  return index === 0 || (index > 0 && cleared.includes(ARENAS[index - 1].id));
}

export const highestOpen = (cleared = []) => ARENAS.findLast((arena) => isOpen(arena.id, cleared));

// Les victoires annoncées que le desk ne connaît pas encore : à renvoyer, la précédente d'abord.
export const unsentWins = (won, cleared) => ARENAS.filter((arena) => won.has(arena.id) && !cleared.includes(arena.id)).map((arena) => arena.id);
