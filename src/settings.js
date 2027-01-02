import { readFileSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DEFAULT_LEVELS, LEVEL_TOOLS, checkLevels } from '../public/levels.js';

// Au plus 9 minutes : Claude abandonne un hook au bout d'une dizaine.
export const HOLD_CHOICES = [0, 30, 60, 120, 300, 540];
const LANGUAGE_CHOICES = ['auto', 'fr', 'en'];
export const resolveLanguage = (choice, system) => (choice === 'auto' ? system : choice);

// Accès téléphone : tout ou rien, un réglage incomplet ou douteux est refusé en bloc.
// « local » n'a rien à saisir ; il garde les champs Cloudflare valides pour un retour en arrière.
export function checkPhone(value) {
  const { enabled, mode, host, team, aud, email } = value ?? {};
  if (typeof enabled !== 'boolean' || !['local', 'cloudflare', undefined].includes(mode)) return null;
  const complete = typeof host === 'string' && /^(?=.*[a-z])[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)
    && typeof team === 'string' && /^[a-z0-9-]+$/.test(team)
    && typeof aud === 'string' && /^[0-9a-f]{64}$/.test(aud)
    && typeof email === 'string' && /^[^\s@]+@[^\s@]+$/.test(email);
  const cloudflare = complete ? { host, team, aud, email } : null;
  if (mode === 'local') return { enabled, mode, ...cloudflare };
  return cloudflare ? { enabled, ...cloudflare } : null;
}

// Sans chemin, le réglage ne vit que le temps du desk.
export function createSettings({ path } = {}) {
  let holdSeconds = 0;
  let board; // port de la carte, renseigné à la main : absent, rien n'est envoyé
  let panel; // idem pour l'écran 4 pouces
  let phone = null;
  let language = 'auto';
  const levels = {}; // par outil ; absent : barème d'origine
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    if (HOLD_CHOICES.includes(saved.holdSeconds)) holdSeconds = saved.holdSeconds;
    if (LANGUAGE_CHOICES.includes(saved.language)) language = saved.language;
    board = saved.board;
    panel = saved.panel;
    phone = checkPhone(saved.phone);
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
    await writeFile(`${path}.tmp`, JSON.stringify({ holdSeconds, language: language === 'auto' ? undefined : language, board, panel, phone: phone ?? undefined, levels: Object.keys(levels).length ? levels : undefined }), { mode: 0o600 });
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
    get phone() {
      return phone;
    },
    async setPhone(value) {
      // Éteindre passe toujours, même avec un champ faux.
      const next = checkPhone(value) ?? (value?.enabled === false && phone ? { ...phone, enabled: false } : null);
      if (!next) return false;
      phone = next;
      await save();
      return true;
    },
    get board() {
      return board;
    },
    get panel() {
      return panel;
    },
    get language() {
      return language;
    },
    async setLanguage(value) {
      if (!LANGUAGE_CHOICES.includes(value)) return false;
      language = value;
      await save();
      return true;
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
