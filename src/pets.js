import { readFileSync, renameSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { progressFor } from '../public/levels.js';
import { TROPHIES, trophiesFor } from '../public/saga.js';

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

// Les quêtes réussies par projet, et la date de la première : ce qui fait grandir une terre.
const tally = (quests, lands = {}) => {
  for (const quest of quests) {
    if (!quest.done) continue;
    const land = (lands[quest.project ?? '?'] ??= { done: 0, since: quest.startedAt });
    land.done++;
    land.since = Math.min(land.since, quest.startedAt);
  }
  return lands;
};

// Des compteurs, des places et le journal des quêtes : de chaque message, seulement le titre.
const JOURNALS_MAX = 100;
export function createPetStore({ path, levels = () => undefined, now = Date.now }) {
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
      const had = new Set(trophiesFor(entry.saga).map((trophy) => trophy.id));
      for (const [key, count] of Object.entries(deeds)) {
        entry.saga ??= {};
        const value = key === 'squad' ? Math.max(entry.saga[key] ?? 0, count) : (entry.saga[key] ?? 0) + count;
        if (value !== entry.saga[key]) {
          entry.saga[key] = value;
          dirty = true;
        }
      }
      // La date du trophée, pour la chronique du jour où il a été gagné.
      for (const trophy of trophiesFor(entry.saga)) {
        if (!had.has(trophy.id)) (entry.earned ??= {})[trophy.id] = now();
      }
      return { ...entry.saga };
    },

    // Ce qui s'est passé depuis « since », toutes sessions confondues, fermées comprises.
    chronicle(since) {
      const entries = [...pets.values()];
      const quests = entries.flatMap((entry) => entry.quests ?? []).filter((quest) => quest.endedAt >= since)
        .sort((a, b) => b.endedAt - a.endedAt);
      const projects = new Map();
      for (const quest of quests) projects.set(quest.project ?? '?', (projects.get(quest.project ?? '?') ?? 0) + 1);
      const won = new Set(entries.flatMap((entry) => Object.entries(entry.earned ?? {}).filter(([, at]) => at >= since).map(([id]) => id)));
      return {
        done: quests.filter((quest) => quest.done).length,
        lost: quests.filter((quest) => !quest.done).length,
        minutes: Math.round(quests.reduce((sum, quest) => sum + quest.endedAt - quest.startedAt, 0) / 60000),
        team: quests.reduce((sum, quest) => sum + (quest.team ?? 0), 0),
        projects: [...projects].map(([name, count]) => ({ name, quests: count })).sort((a, b) => b.quests - a.quests),
        quests: quests.slice(0, 30),
        trophies: TROPHIES.filter((trophy) => won.has(trophy.id)).map((trophy) => trophy.name),
      };
    },

    // Les terres de la carte, dans l'ordre de leur découverte.
    world() {
      const total = new Map();
      for (const entry of pets.values()) {
        for (const [name, { done, since }] of Object.entries(entry.lands ?? tally(entry.quests ?? []))) {
          const land = total.get(name) ?? { quests: 0, since };
          total.set(name, { quests: land.quests + done, since: Math.min(land.since, since) });
        }
      }
      return [...total].sort(([, a], [, b]) => a.since - b.since).map(([name, { quests }]) => ({ name, quests }));
    },

    quests: (id) => pets.get(id)?.quests ?? [],

    keepQuests(id, quests) {
      if (!quests.length || JSON.stringify(quests) === JSON.stringify(pet(id).quests)) return;
      // Compté à part : le journal s'efface avec le temps, une terre ne doit pas rétrécir.
      const entry = pet(id);
      const known = new Set((entry.quests ?? []).map((quest) => quest.startedAt));
      entry.lands ??= tally(entry.quests ?? []);
      tally(quests.filter((quest) => !known.has(quest.startedAt)), entry.lands);
      entry.quests = quests;
      dirty = true;
      // Les vieux journaux s'effacent : le fichier ne doit pas garder les messages indéfiniment.
      const held = [...pets.values()].filter((entry) => entry.quests);
      held.sort((a, b) => b.quests.at(-1).startedAt - a.quests.at(-1).startedAt);
      for (const old of held.slice(JOURNALS_MAX)) {
        old.lands ??= tally(old.quests);
        delete old.quests;
      }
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
