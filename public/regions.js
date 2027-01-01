// Le monde : neuf régions en carré. Une par écran, on passe de l'une à la voisine.
const region = (id, name, col, row, more = {}) => ({ id, name, col, row, ...more, background: id === 'village' ? 'map.webp' : `region-${id}.webp` });

// L'ordre des lieux est celui des cases de sites.webp.
export const SITES = [
  { id: 'merchant', name: 'Marchand' }, { id: 'board', name: 'Tableau des quêtes' },
  { id: 'caravan', name: 'Caravane' }, { id: 'hall', name: 'Panthéon' },
];

export const REGIONS = [
  region('forest', 'Forêt maudite', 0, 0, { arena: 'forest' }), region('mountains', 'Montagnes', 1, 0, { site: 'hall' }), region('volcano', 'Volcan', 2, 0, { arena: 'volcano' }),
  region('lake', 'Lac', 0, 1, { site: 'merchant' }), region('village', 'Village', 1, 1), region('desert', 'Désert', 2, 1, { site: 'caravan' }),
  region('yard', 'Cour d’entraînement', 0, 2, { arena: 'yard' }), region('plains', 'Plaines', 1, 2, { site: 'board' }), region('crypt', 'Crypte oubliée', 2, 2, { arena: 'crypt' }),
];

// L'ordre dans lequel les projets s'installent : le village, puis les régions libres.
export const LAND_REGIONS = ['village', 'plains', 'lake', 'desert', 'mountains'];

export const regionById = (id) => REGIONS.find((r) => r.id === id);

export function neighbor(id, dx, dy) {
  const from = regionById(id);
  return REGIONS.find((r) => r.col === from.col + dx && r.row === from.row + dy)?.id ?? id;
}
