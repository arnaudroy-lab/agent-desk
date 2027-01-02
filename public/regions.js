import { localized } from './i18n/index.js';
// Le monde : neuf régions en carré. Une par écran, on passe de l'une à la voisine.
const region = (id, col, row, more = {}) => localized({ id, col, row, ...more, background: id === 'village' ? 'map.webp' : `region-${id}.webp` }, { name: `region.${id}` });

// L'ordre des lieux est celui des cases de sites.webp.
export const SITES = ['merchant', 'board', 'caravan', 'hall'].map((id) => localized({ id }, { name: `site.${id}` }));

export const REGIONS = [
  region('forest', 0, 0, { arena: 'forest' }), region('mountains', 1, 0, { site: 'hall' }), region('volcano', 2, 0, { arena: 'volcano' }),
  region('lake', 0, 1, { site: 'merchant' }), region('village', 1, 1), region('desert', 2, 1, { site: 'caravan' }),
  region('yard', 0, 2, { arena: 'yard' }), region('plains', 1, 2, { site: 'board' }), region('crypt', 2, 2, { arena: 'crypt' }),
];

// L'ordre dans lequel les projets s'installent : le village, puis les régions libres.
export const LAND_REGIONS = ['village', 'plains', 'lake', 'desert', 'mountains'];

export const regionById = (id) => REGIONS.find((r) => r.id === id);

export function neighbor(id, dx, dy) {
  const from = regionById(id);
  return REGIONS.find((r) => r.col === from.col + dx && r.row === from.row + dy)?.id ?? id;
}
