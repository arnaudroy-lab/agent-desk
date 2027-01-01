// Le monde : neuf régions en carré. Une par écran, on passe de l'une à la voisine.
const region = (id, name, col, row, arena) => ({ id, name, col, row, arena, background: id === 'village' ? 'map.webp' : `region-${id}.webp` });

export const REGIONS = [
  region('forest', 'Forêt maudite', 0, 0, 'forest'), region('mountains', 'Montagnes', 1, 0), region('volcano', 'Volcan', 2, 0, 'volcano'),
  region('lake', 'Lac', 0, 1), region('village', 'Village', 1, 1), region('desert', 'Désert', 2, 1),
  region('yard', 'Cour d’entraînement', 0, 2, 'yard'), region('plains', 'Plaines', 1, 2), region('crypt', 'Crypte oubliée', 2, 2, 'crypt'),
];

// L'ordre dans lequel les projets s'installent : le village, puis les régions libres.
export const LAND_REGIONS = ['village', 'plains', 'lake', 'desert', 'mountains'];

export const regionById = (id) => REGIONS.find((r) => r.id === id);

export function neighbor(id, dx, dy) {
  const from = regionById(id);
  return REGIONS.find((r) => r.col === from.col + dx && r.row === from.row + dy)?.id ?? id;
}
