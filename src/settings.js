import { readFileSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DEFAULT_LEVELS, LEVEL_TOOLS, checkLevels } from '../public/levels.js';

// Au plus 9 minutes : Claude abandonne un hook au bout d'une dizaine.
export const HOLD_CHOICES = [0, 30, 60, 120, 300, 540];

// Sans chemin, le réglage ne vit que le temps du desk.
export function createSettings({ path } = {}) {
  let holdSeconds = 0;
  let board; // port de la carte, renseigné à la main : absent, rien n'est envoyé
  let panel; // idem pour l'écran 4 pouces
  const levels = {}; // par outil ; absent : barème d'origine
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    if (HOLD_CHOICES.includes(saved.holdSeconds)) holdSeconds = saved.holdSeconds;
    board = saved.board;
    panel = saved.panel;
    // Avant les barèmes par outil, il n'y en avait qu'un : on le reprend pour les trois.
    const shared = checkLevels(saved.levels);
    for (const tool of Object.keys(LEVEL_TOOLS)) {
      const own = shared ?? checkLevels(saved.levels?.[tool]);
      if (own) levels[tool] = own;
    }
  } catch {
    // Fichier absent ou abîmé : un réglage se refait en un clic, inutile de refuser de démarrer.
  }

  async function save() {
    if (!path) return;
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(`${path}.tmp`, JSON.stringify({ holdSeconds, board, panel, levels: Object.keys(levels).length ? levels : undefined }), { mode: 0o600 });
    await rename(`${path}.tmp`, path);
  }

  return {
    get levels() {
      return Object.fromEntries(Object.keys(LEVEL_TOOLS).map((tool) => [tool, levels[tool] ?? DEFAULT_LEVELS]));
    },
    async setLevels(tool, value) {
      if (!Object.hasOwn(LEVEL_TOOLS, tool)) return false;
      const next = value === null ? null : checkLevels(value);
      if (value !== null && !next) return false;
      if (next) levels[tool] = next;
      else delete levels[tool];
      await save();
      return true;
    },
    get board() {
      return board;
    },
    get panel() {
      return panel;
    },
    get holdSeconds() {
      return holdSeconds;
    },
    async setHold(seconds) {
      if (!HOLD_CHOICES.includes(seconds)) return false;
      holdSeconds = seconds;
      await save();
      return true;
    },
  };
}
