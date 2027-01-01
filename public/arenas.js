// Les lieux de duel : leur décor, leurs trois monstres et leur place sur la carte.
const foe = (name, the, cell, hp, hit, trait = null) => ({ name, the, cell, hp, hit, trait });

// La faiblesse ou la défense d'un monstre, dite sous son nom.
export const TRAITS = {
  shell: { name: 'Carapace', hint: 'les frappes font moitié moins' },
  parry: { name: 'Craint la parade', hint: 'la riposte est doublée' },
  regen: { name: 'Régénère', hint: 'un coup puissant ou une parade réussie l’en empêche' },
  dodge: { name: 'Insaisissable', hint: 'esquive parfois les frappes' },
};

export const ARENAS = [
  { id: 'yard', name: 'Cour d’entraînement', level: 1, unlock: 1, title: 'Recrue', background: 'arena.webp', sheet: 'monsters.webp',
    foes: [foe('Golem', 'le golem', 0, 24, 3), foe('Gobelin', 'le gobelin', 1, 30, 4), foe('Dragon', 'le dragon', 2, 40, 5)] },
  { id: 'forest', name: 'Forêt maudite', level: 2, unlock: 5, title: 'Pisteur', background: 'arena-forest.webp', sheet: 'foes-forest.webp',
    foes: [foe('Loup des brumes', 'le loup des brumes', 0, 29, 5, 'parry'), foe('Araignée géante', 'l’araignée géante', 1, 36, 6, 'dodge'), foe('Tréant', 'le tréant', 2, 45, 7, 'regen')] },
  { id: 'crypt', name: 'Crypte oubliée', level: 3, unlock: 10, title: 'Gardien', background: 'arena-crypt.webp', sheet: 'foes-crypt.webp',
    foes: [foe('Squelette', 'le squelette', 0, 51, 7, 'shell'), foe('Spectre', 'le spectre', 1, 64, 8, 'dodge'), foe('Liche', 'la liche', 2, 78, 9, 'parry')] },
  { id: 'volcano', name: 'Volcan', level: 4, unlock: 20, title: 'Tueur de dragon', background: 'arena-volcano.webp', sheet: 'foes-volcano.webp',
    foes: [foe('Salamandre', 'la salamandre', 0, 56, 9, 'regen'), foe('Golem de lave', 'le golem de lave', 1, 69, 10, 'shell'), foe('Dragon noir', 'le dragon noir', 2, 84, 11)] },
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
export const titleOf = (ids = []) => ARENAS.filter((arena) => ids.includes(arena.id)).at(-1)?.title ?? null;

// Les victoires que le desk n'a pas encore reçues : à renvoyer, la précédente d'abord.
export const unsentWins = (won) => [...won].sort((a, b) => ARENAS.findIndex((x) => x.id === a.arena) - ARENAS.findIndex((x) => x.id === b.arena));
