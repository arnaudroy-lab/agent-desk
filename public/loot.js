// Le butin : un objet par quête réussie, tiré de ce que le héros y a fait. Rien n'est gardé à part :
// le journal des quêtes, déjà conservé, suffit à le retrouver.
import { kindFor } from './boss.js';
import { localized, t } from './i18n/index.js';

export const ITEMS = Object.fromEntries(Object.entries({ scroll: 'exploration', hammer: 'modifications', sword: 'commandes', banner: 'sous-agents' })
  .map(([kind, from]) => [kind, localized({ from }, { name: `item.${kind}` })]));
export const RARITIES = localized({}, { common: 'rarity.common', rare: 'rarity.rare', legendary: 'rarity.legendary' });
// L'accord et l'ordre des mots changent d'une langue à l'autre : chaque catalogue compose la sienne.
export const lootLabel = (kind, rarity) => t('loot.label', kind, rarity, ITEMS[kind].name, RARITIES[rarity]);

// loot.webp : cinq cases carrées. Le sac se pose près du héros, les autres sont les objets qu'il contient.
const CELL = 160;
const CELLS = { bag: 0, scroll: 1, hammer: 2, sword: 3, banner: 4 };
let sheet;

const rarityOf = (quest) => {
  const boss = kindFor(quest, quest.endedAt);
  return !boss ? 'common' : boss === 'dragon' ? 'legendary' : 'rare';
};

export function lootFor(quest) {
  if (!quest.done || quest.endedAt === null) return null;
  const { explore = 0, forge = 0, combat = 0 } = quest.deeds ?? {};
  // Comme sur la fiche de personnage, un sous-agent pèse dix actions : on en lance bien moins.
  const scores = [['scroll', explore], ['hammer', forge], ['sword', combat], ['banner', 10 * (quest.team ?? 0)]];
  const [kind] = scores.reduce((best, next) => (next[1] > best[1] ? next : best));
  // « id » : le début de la quête, qui désigne l'objet dans le journal comme à la vente.
  return { id: quest.startedAt, kind, rarity: rarityOf(quest), title: quest.title, at: quest.endedAt };
}

// Un objet vendu est noté par le serveur, pas dans le journal : le sac le retire, et son éventuelle potion de duel avec lui.
// « since » sépare les objets déjà encaissés d'avant la vente de ceux qui se vendent ; sans lui, rien ne se vend.
export const bagOf = (agent) => (agent.quests ?? []).map(lootFor).filter(Boolean)
  .filter((item) => !agent.loot?.sold.includes(item.id))
  // La forge élève un commun au rang de rare, potion de duel comprise.
  .map((item) => (agent.loot?.forged?.includes(item.id) ? { ...item, rarity: 'rare' } : item))
  .map((item) => ({ ...item, sellable: item.at >= (agent.loot?.since ?? Infinity) }))
  .reverse();

export const hasNewLoot = (agent) => Boolean(agent.unseen && agent.quests?.length && lootFor(agent.quests.at(-1)));

export function drawItem(canvas, kind) {
  sheet ??= Object.assign(new Image(), { src: 'loot.webp' });
  const draw = () => canvas.getContext('2d').drawImage(sheet, CELLS[kind] * CELL, 0, CELL, CELL, 0, 0, canvas.width, canvas.height);
  // Un objet n'est dessiné qu'une fois : s'il arrive avant l'image, il l'attend.
  if (sheet.complete && sheet.naturalWidth) draw();
  else sheet.addEventListener('load', draw, { once: true });
}
