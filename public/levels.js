import fr from './i18n/fr.js';
import { t } from './i18n/index.js';
// Règle des niveaux, partagée par le desk (calcul) et la page (aperçu en direct).
export const DEFAULT_LEVELS = {
  level2: 62500,
  step: 1.25,
  stages: ['curious', 'apprentice', 'developer', 'admin', 'devops', 'architect', 'security', 'master']
    // Les noms enregistrés restent français quelle que soit la langue : l'affichage les traduit.
    .map((key, index) => ({ level: [1, 5, 10, 15, 20, 25, 30, 40][index], name: fr[`stage.${key}`] })),
};
// Chaque outil suivi a son propre barème.
export const LEVEL_TOOLS = { claude: 'Claude', codex: 'Codex', cursor: 'Cursor' };
// Dans le même ordre que les images de heroes/.
export const STAGE_KEYS = ['curious', 'apprentice', 'developer', 'admin', 'devops', 'architect', 'security', 'master'];

// Un sous-agent n'a pas de tokens à lui : son robot grandit avec ses actions, de l'œuf au dernier grade.
// Seul un nom resté par défaut suit la langue ; un nom choisi appartient à l'utilisateur.
export const stageName = (name, key) => (name === fr[`stage.${key}`] ? t(`stage.${key}`) : name);
export const storedStageName = (shown, key) => (shown.trim() === t(`stage.${key}`) ? fr[`stage.${key}`] : shown);

export const helperStage = (actions) => STAGE_KEYS[Math.min(STAGE_KEYS.length - 1, Math.ceil(actions / 7))];

const between = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

// Renvoie des réglages propres, ou null : un barème incohérent bloquerait le calcul ou les grades.
export function checkLevels(value) {
  const { level2, step, stages } = value ?? {};
  if (!between(level2, 1000, 10_000_000) || !between(step, 1.05, 3) || stages?.length !== STAGE_KEYS.length) return null;
  const clean = stages.map((stage) => ({ level: stage?.level, name: String(stage?.name ?? '').trim() }));
  const ordered = clean.every(({ level, name }, i) => Number.isInteger(level) && between(level, 1, 999)
    && (i === 0 ? level === 1 : level > clean[i - 1].level) && name.length > 0 && name.length <= 24);
  return ordered ? { level2, step, stages: clean } : null;
}

// Tokens à partir desquels on est à ce niveau.
export const threshold = (level, { level2, step } = DEFAULT_LEVELS) => (level <= 1 ? 0 : level2 * step ** (level - 2));

export function progressFor(tokens, levels = DEFAULT_LEVELS) {
  let level = 1;
  while (tokens >= threshold(level + 1, levels)) level++;
  const floor = threshold(level, levels);
  const stage = STAGE_KEYS[levels.stages.findLastIndex((s) => level >= s.level)];
  return { level, stage, into: tokens - floor, needed: threshold(level + 1, levels) - floor };
}
