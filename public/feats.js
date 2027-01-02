// Les hauts faits, le bestiaire et le titan : ce que le desk compte et que la page montre.
import { VALUE } from './shop.js';
import { lootFor } from './loot.js';
import { localized } from './i18n/index.js';

export const TITAN_HP = 60;

// « reward » : des pièces versées une fois ; « deco » : la case de rewards.webp accrochée à la taverne.
export const FEATS = [
  { id: 'dragons', goal: 10, count: (n) => n.slain.dragon, deco: { cell: 1, x: 7, y: 28, size: 11 } },
  { id: 'hunter', goal: 50, count: (n) => n.slain.golem + n.slain.goblin + n.slain.dragon, deco: { cell: 2, x: 93, y: 28, size: 11 } },
  { id: 'naturalist', goal: 15, count: (n) => n.known, reward: 50 },
  { id: 'smith', goal: 5, count: (n) => n.forges, reward: 20 },
  { id: 'streak', goal: 7, count: (n) => n.streak, reward: 30 },
  { id: 'titan', goal: 1, count: (n) => n.titans, deco: { cell: 3, x: 33, y: 47, size: 9 } },
].map((feat) => {
  if (feat.deco) localized(feat.deco, { name: `feat.${feat.id}.deco` });
  return localized(feat, { name: `feat.${feat.id}.name`, hint: `feat.${feat.id}.hint` });
});

// Une quête réussie entame le titan de ce que son butin vaut : 1, 3 ou 10.
export const raidDamage = (quests) => quests.reduce((sum, quest) => sum + (VALUE[lootFor(quest)?.rarity] ?? 0), 0);

// rewards.webp : quatre cases carrées. 0 : le titan ; ensuite les décorations des hauts faits.
export const REWARD_CELL = 320;
let sheet;
export function drawReward(canvas, cell) {
  canvas.width = canvas.height = REWARD_CELL;
  sheet ??= Object.assign(new Image(), { src: 'rewards.webp' });
  const draw = () => canvas.getContext('2d').drawImage(sheet, cell * REWARD_CELL, 0, REWARD_CELL, REWARD_CELL, 0, 0, REWARD_CELL, REWARD_CELL);
  if (sheet.complete && sheet.naturalWidth) draw();
  else sheet.addEventListener('load', draw, { once: true });
}
