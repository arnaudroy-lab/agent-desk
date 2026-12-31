// La fiche de personnage : ce que le héros a vraiment fait, jamais ce qu'il a consommé.
// Le poids évite qu'un Capitaine n'existe pas : on lance bien moins de sous-agents qu'on ne lit de fichiers.
export const SKILLS = [
  { key: 'explore', label: 'Exploration', className: 'Éclaireur', weight: 1 },
  { key: 'forge', label: 'Forge', className: 'Forgeron', weight: 1 },
  { key: 'combat', label: 'Combat', className: 'Guerrier', weight: 1 },
  { key: 'command', label: 'Commandement', className: 'Capitaine', weight: 10 },
];

export const skillScore = (saga, skill) => (saga?.[skill.key] ?? 0) * skill.weight;

export function classOf(saga) {
  const best = SKILLS.reduce((a, b) => (skillScore(saga, b) > skillScore(saga, a) ? b : a));
  return skillScore(saga, best) ? best.className : 'Aspirant';
}

export const TROPHIES = [
  { id: 'first-quest', name: 'Première quête', hint: 'Une quête accomplie', key: 'quests', goal: 1 },
  { id: 'adventurer', name: 'Aventurier', hint: '10 quêtes accomplies', key: 'quests', goal: 10 },
  { id: 'forge', name: 'Maître forgeron', hint: '100 modifications', key: 'forge', goal: 100 },
  { id: 'map', name: 'Cartographe', hint: '100 explorations', key: 'explore', goal: 100 },
  { id: 'veteran', name: 'Vétéran', hint: '100 commandes', key: 'combat', goal: 100 },
  { id: 'squad', name: 'Chef d’équipe', hint: '3 sous-agents en même temps', key: 'squad', goal: 3 },
  { id: 'clean', name: 'Sans accroc', hint: '10 quêtes sans un échec d’outil', key: 'clean', goal: 10 },
];

export const trophiesFor = (saga) => TROPHIES.filter((t) => (saga?.[t.key] ?? 0) >= t.goal);
