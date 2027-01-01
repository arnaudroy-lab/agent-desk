// Le butin : un objet par quête réussie, tiré de ce que le héros y a fait. Rien n'est gardé à part :
// le journal des quêtes, déjà conservé, suffit à le retrouver.
import { kindFor } from './boss.js';

export const ITEMS = {
  scroll: { name: 'Parchemin', from: 'exploration' },
  hammer: { name: 'Marteau', from: 'modifications' },
  sword: { name: 'Épée', from: 'commandes' },
  banner: { name: 'Étendard', from: 'sous-agents' },
};
export const RARITIES = { common: 'commun', rare: 'rare', legendary: 'légendaire' };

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
  return { kind, rarity: rarityOf(quest), title: quest.title, at: quest.endedAt };
}

export const bagOf = (agent) => (agent.quests ?? []).map(lootFor).filter(Boolean).reverse();

export const hasNewLoot = (agent) => Boolean(agent.unseen && agent.quests?.length && lootFor(agent.quests.at(-1)));

export function drawItem(canvas, kind) {
  sheet ??= Object.assign(new Image(), { src: 'loot.webp' });
  const draw = () => canvas.getContext('2d').drawImage(sheet, CELLS[kind] * CELL, 0, CELL, CELL, 0, 0, canvas.width, canvas.height);
  // Un objet n'est dessiné qu'une fois : s'il arrive avant l'image, il l'attend.
  if (sheet.complete && sheet.naturalWidth) draw();
  else sheet.addEventListener('load', draw, { once: true });
}
