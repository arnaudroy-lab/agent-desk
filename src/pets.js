import { readFileSync, renameSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { progressFor } from '../public/levels.js';

// Le barème par défaut est celui d'agents-deck ; il se règle depuis le desk (voir public/levels.js).
export { progressFor };

function load(path) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  try {
    return JSON.parse(raw);
  } catch {
    // Mis de côté plutôt qu'écrasé : les niveaux restent récupérables.
    renameSync(path, `${path}.illisible-${Date.now()}`);
    return {};
  }
}

// Des compteurs, des places et le journal des quêtes : de chaque message, seulement le titre.
const JOURNALS_MAX = 100;
export function createPetStore({ path, levels = () => undefined }) {
  const pets = new Map(Object.entries(load(path)));
  let dirty = false;

  const pet = (id) => {
    if (!pets.has(id)) pets.set(id, { tokens: 0, slot: null });
    return pets.get(id);
  };

  return {
    update(id, tokens, tool = 'claude') {
      const entry = pet(id);
      if (tokens > entry.tokens) {
        entry.tokens = tokens;
        dirty = true;
      }
      return { tokens: entry.tokens, ...progressFor(entry.tokens, levels(tool)) };
    },

    // Codex et Cursor annoncent des tokens en plus, pas un total.
    add(id, tokens, tool) {
      return this.update(id, pet(id).tokens + tokens, tool);
    },

    // Les hauts faits s'additionnent ; l'équipe, elle, garde son record.
    record(id, deeds) {
      const entry = pet(id);
      for (const [key, count] of Object.entries(deeds)) {
        entry.saga ??= {};
        const value = key === 'squad' ? Math.max(entry.saga[key] ?? 0, count) : (entry.saga[key] ?? 0) + count;
        if (value !== entry.saga[key]) {
          entry.saga[key] = value;
          dirty = true;
        }
      }
      return { ...entry.saga };
    },

    quests: (id) => pets.get(id)?.quests ?? [],

    keepQuests(id, quests) {
      if (!quests.length || JSON.stringify(quests) === JSON.stringify(pet(id).quests)) return;
      pet(id).quests = quests;
      dirty = true;
      // Les vieux journaux s'effacent : le fichier ne doit pas garder les messages indéfiniment.
      const held = [...pets.values()].filter((entry) => entry.quests);
      held.sort((a, b) => b.quests.at(-1).startedAt - a.quests.at(-1).startedAt);
      for (const entry of held.slice(JOURNALS_MAX)) delete entry.quests;
    },

    // L'ordre est décidé par l'appelant : les places se suivent, sans trou.
    place(ids) {
      const slots = {};
      ids.forEach((id, slot) => {
        const entry = pet(id);
        if (entry.slot !== slot) {
          entry.slot = slot;
          dirty = true;
        }
        slots[id] = slot;
      });
      return slots;
    },

    async save() {
      if (!dirty) return;
      dirty = false;
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(`${path}.tmp`, JSON.stringify(Object.fromEntries(pets)), { mode: 0o600 });
      await rename(`${path}.tmp`, path);
    },
  };
}
