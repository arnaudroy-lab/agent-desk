// La boutique de la taverne : le butin vaut des pièces, les pièces achètent des décorations.
import { lootFor } from './loot.js';

export const VALUE = { common: 1, rare: 3, legendary: 10 };
// L'ordre est celui des cases de decos.webp. « x » et « y » : la place de l'objet dans la salle, en pourcentages, au bord du plancher et dans les vides, pour ne cacher personne.
export const CATALOG = [
  { id: 'plant', name: 'Plante', price: 10, x: 7, y: 66, size: 11 },
  { id: 'cat', name: 'Chat', price: 25, x: 93, y: 66, size: 9 },
  { id: 'shield', name: 'Bouclier', price: 40, x: 7, y: 47, size: 9 },
  { id: 'swords', name: 'Épées croisées', price: 60, x: 93, y: 47, size: 10 },
  { id: 'cup', name: 'Coupe', price: 90, x: 52, y: 47, size: 8 },
  { id: 'dragon', name: 'Dragon apprivoisé', price: 200, x: 50, y: 79, size: 11 },
];

// Ce que rapporte un objet de butin à la vente.
export const valueOf = (item) => VALUE[item.rarity] ?? 0;
export const coinsOf = (quests) => quests.reduce((sum, quest) => sum + (VALUE[lootFor(quest)?.rarity] ?? 0), 0);

export const DAILY_REWARD = 10;
// Les objectifs du jour. « count » reçoit les quêtes réussies depuis minuit.
const most = (quests) => Math.max(0, ...Object.values(quests.reduce((all, q) => ({ ...all, [q.project]: (all[q.project] ?? 0) + 1 }), {})));
export const DAILY = [
  { id: 'project', title: 'Réussir 3 quêtes sur un même projet', goal: 3, count: most },
  { id: 'clean', title: 'Réussir 2 quêtes sans aucun échec d’outil', goal: 2, count: (quests) => quests.filter((q) => !q.failures).length },
  { id: 'total', title: 'Réussir 5 quêtes', goal: 5, count: (quests) => quests.length },
  { id: 'team', title: 'Réussir une quête avec un sous-agent', goal: 1, count: (quests) => quests.filter((q) => q.team).length },
  { id: 'boss', title: 'Vaincre un boss', goal: 1, count: (quests) => quests.filter((q) => (lootFor(q)?.rarity ?? 'common') !== 'common').length },
];

export function dailyQuest(day, quests) {
  // Tiré de la date : le même toute la journée, sur tous les écrans, sans rien enregistrer.
  const index = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000) % DAILY.length;
  const { id, title, goal, count } = DAILY[index];
  const progress = Math.min(goal, count(quests.filter((quest) => quest.done)));
  return { id, title, goal, progress, done: progress >= goal };
}
