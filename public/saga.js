import fr from './i18n/fr.js';
import { localized, t } from './i18n/index.js';

// La fiche de personnage : ce que le héros a vraiment fait, jamais ce qu'il a consommé.
// Le poids évite qu'un Capitaine n'existe pas : on lance bien moins de sous-agents qu'on ne lit de fichiers.
export const SKILLS = [['explore', 'scout', 1], ['forge', 'smith', 1], ['combat', 'warrior', 1], ['command', 'captain', 10]]
  .map(([key, classId, weight]) => localized({ key, classId, weight }, { label: `skill.${key}`, className: `class.${classId}` }));

export const skillScore = (saga, skill) => (saga?.[skill.key] ?? 0) * skill.weight;

// L'identifiant sert aux règles du jeu, le libellé à l'écran : le second change avec la langue.
export function classIdOf(saga) {
  const best = SKILLS.reduce((a, b) => (skillScore(saga, b) > skillScore(saga, a) ? b : a));
  return skillScore(saga, best) ? best.classId : 'novice';
}
export const classOf = (saga) => t(`class.${classIdOf(saga)}`);

// Le titre par défaut est écrit en français dans les journaux : lui seul se traduit à l'affichage.
export const questTitle = (title) => (title === fr['quest.new'] ? t('quest.new') : title);

export const TROPHIES = [
  ['first-quest', 'quests', 1], ['adventurer', 'quests', 10], ['forge', 'forge', 100], ['map', 'explore', 100],
  ['veteran', 'combat', 100], ['squad', 'squad', 3], ['clean', 'clean', 10],
].map(([id, key, goal]) => localized({ id, key, goal }, { name: `trophy.${id}.name`, hint: `trophy.${id}.hint` }));

export const trophiesFor = (saga) => TROPHIES.filter((t) => (saga?.[t.key] ?? 0) >= t.goal);
