import { readFileSync, renameSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { progressFor } from '../public/levels.js';
import { kindFor } from '../public/boss.js';
import { TROPHIES, trophiesFor } from '../public/saga.js';
import { CATALOG, DAILY_REWARD, coinsOf, dailyQuest, valueOf } from '../public/shop.js';
import { lootFor } from '../public/loot.js';
import { FEATS, TITAN_HP, raidDamage } from '../public/feats.js';
import { SLOTS, bossesOf, gearById } from '../public/gear.js';
import { isOpen } from '../public/arenas.js';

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

// Le jour local, et non UTC : « aujourd'hui » doit changer à minuit chez l'utilisateur.
export const dayOf = (at) => {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
};
// Les derniers jours, du plus ancien à aujourd'hui. Reculer par date évite les pièges du changement d'heure.
const lastDays = (count, at) => Array.from({ length: count }, (_, i) => {
  const date = new Date(at);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - (count - 1 - i));
  return dayOf(date);
});
const DAYS_KEPT = 31;
const ranked = (totals) => [...totals].map(([name, tokens]) => ({ name, tokens })).sort((a, b) => b.tokens - a.tokens);

// Des compteurs, des places et le journal des quêtes : de chaque message, seulement le titre.
const JOURNALS_MAX = 100;
export function createPetStore({ path, levels = () => undefined, now = Date.now }) {
  // « @tavern » n'est pas une session : il est gardé à part pour ne pas entrer dans les totaux.
  const { '@tavern': saved, ...sessions } = load(path);
  const pets = new Map(Object.entries(sessions));
  const tavern = { owned: [], spent: 0, bonus: 0, claimed: [], gear: {}, cleared: [], titles: {}, sold: {}, sales: 0, forged: {}, forges: 0, wins: {}, feats: [], titans: [], raid: null, days: [], ...saved };
  let dirty = false;
  // Une arène gagnée avant le bestiaire compte pour une victoire.
  for (const id of tavern.cleared) tavern.wins[id] ??= 1;
  // Le jour où la vente du butin a commencé : avant, un objet rapportait seul et ses pièces sont acquises.
  if (tavern.sellFrom === undefined) {
    tavern.sellFrom = now();
    dirty = true;
  }
  // Après ce jour, un objet ne rapporte qu'à la vente : seuls les objets d'avant entrent dans les pièces d'une session.
  const legacy = (quests) => quests.filter((quest) => quest.endedAt !== null && quest.endedAt < tavern.sellFrom);

  const pet = (id) => {
    if (!pets.has(id)) pets.set(id, { tokens: 0, slot: null });
    return pets.get(id);
  };

  // Ce qui a été gagné depuis la dernière lecture, rangé au jour où on le voit.
  const spend = (entry, gained) => {
    const today = dayOf(now());
    (entry.days ??= {})[today] = (entry.days[today] ?? 0) + gained;
    const oldest = lastDays(DAYS_KEPT, now())[0];
    for (const day of Object.keys(entry.days)) if (day < oldest) delete entry.days[day];
  };

  const advance = (id, tokens, tool, project, counted) => {
    const entry = pet(id);
    if (tokens > entry.tokens) {
      if (project) Object.assign(entry, { project, tool });
      if (counted || entry.tokens > 0) spend(entry, tokens - entry.tokens);
      entry.tokens = tokens;
      dirty = true;
    }
    return { tokens: entry.tokens, ...progressFor(entry.tokens, levels(tool)) };
  };

  // Les sessions avec ce qu'elles ont consommé sur la période.
  const spent = (days) => [...pets.values()].map((entry) => ({ entry, gained: days.reduce((sum, day) => sum + (entry.days?.[day] ?? 0), 0) }))
    .filter(({ gained }) => gained > 0);

  // La quête du jour : l'état affiché, et la récompense versée une fois.
  const today = () => {
    const day = dayOf(now());
    const quests = [...pets.values()].flatMap((entry) => entry.quests ?? []).filter((quest) => quest.endedAt !== null && dayOf(quest.endedAt) === day);
    const quest = { ...dailyQuest(day, quests), reward: DAILY_REWARD };
    // Une quête récompensée reste faite, même si son journal s'efface ensuite.
    if (tavern.claimed.includes(day)) return { ...quest, progress: quest.goal, done: true };
    if (quest.done) {
      tavern.claimed = [...tavern.claimed, day].slice(-DAYS_KEPT);
      tavern.bonus += DAILY_REWARD;
      dirty = true;
    }
    return quest;
  };

  // Les boss vaincus ouvrent l'armurerie ; comptés à part, comme les pièces, quand un journal s'efface.
  const bosses = () => [...pets.values()].reduce((sum, entry) => sum + (entry.bosses ?? bossesOf(entry.quests ?? [])), 0);
  // Rangé par projet : une session se ferme, son héros garderait sinon ses armes avec elle.
  const gearOf = (project) => (Object.hasOwn(tavern.gear, project) ? { ...tavern.gear[project] } : {});
  const titlesOf = (project) => (Object.hasOwn(tavern.titles, project) ? [...tavern.titles[project]] : []);
  // Le plus haut niveau des héros : le desk juge lui-même si un lieu leur est ouvert.
  const bestLevel = () => [...pets.values()].reduce((best, entry) => Math.max(best, progressFor(entry.tokens, levels(entry.tool ?? 'claude')).level), 1);

  // Les monstres de projet vaincus, par espèce ; comptés à part, comme les pièces, quand un journal s'efface.
  const slayed = (quests, totals = { golem: 0, goblin: 0, dragon: 0 }) => {
    for (const quest of quests) {
      const kind = quest.done && quest.endedAt !== null ? kindFor(quest, quest.endedAt) : null;
      if (kind) totals[kind]++;
    }
    return totals;
  };
  const beasts = () => {
    const slain = { golem: 0, goblin: 0, dragon: 0 };
    for (const entry of pets.values()) for (const [kind, count] of Object.entries(entry.slain ?? slayed(entry.quests ?? []))) slain[kind] += count;
    return { slain, arenas: { ...tavern.wins } };
  };

  const done = () => [...pets.values()].flatMap((entry) => entry.quests ?? []).filter((quest) => quest.done && quest.endedAt !== null);

  // Les jours d'affilée avec une quête réussie, jusqu'à aujourd'hui (ou hier : la journée n'est pas finie).
  const streak = () => {
    const days = new Set([...tavern.days, ...done().map((quest) => dayOf(quest.endedAt))]);
    const back = lastDays(DAYS_KEPT, now()).reverse();
    if (!days.has(back[0])) back.shift();
    const gap = back.findIndex((day) => !days.has(day));
    return gap < 0 ? back.length : gap;
  };

  const weekOf = () => {
    const monday = new Date(now());
    monday.setHours(12, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return dayOf(monday);
  };

  // Les coups portés au titan sont comptés à part : un journal plafonné ne doit pas lui rendre de vie.
  const blows = () => {
    const week = weekOf();
    if (tavern.raid?.week !== week) {
      tavern.raid = { week, dealt: raidDamage(done().filter((quest) => dayOf(quest.endedAt) >= week)) };
      dirty = true;
    }
    return tavern.raid;
  };

  // Le titan de la semaine, du lundi au dimanche.
  const raid = () => {
    const { week, dealt: struck } = blows();
    const dealt = Math.min(TITAN_HP, struck);
    if (dealt >= TITAN_HP && !tavern.titans.includes(week)) {
      tavern.titans = [...tavern.titans, week];
      dirty = true;
    }
    const slain = tavern.titans.includes(week);
    return { hp: TITAN_HP, dealt: slain ? TITAN_HP : dealt, slain, week };
  };

  // Les hauts faits : relevés à chaque lecture, acquis et payés une seule fois.
  const feats = () => {
    const titan = raid();
    const found = beasts();
    const known = Object.values(found.slain).filter(Boolean).length + 3 * Object.keys(found.arenas).length;
    const numbers = { slain: found.slain, known, forges: tavern.forges, streak: streak(), titans: tavern.titans.length };
    const list = FEATS.map(({ id, name, hint, goal, count, reward = 0 }) => {
      const progress = Math.min(goal, count(numbers));
      if (progress >= goal && !tavern.feats.includes(id)) {
        tavern.feats = [...tavern.feats, id];
        tavern.bonus += reward;
        dirty = true;
      }
      const won = tavern.feats.includes(id);
      return { id, name, hint, goal, reward, progress: won ? goal : progress, done: won };
    });
    return { list, beasts: found, raid: titan };
  };

  const forgedIn = (id) => (Object.hasOwn(tavern.forged, id) ? tavern.forged[id] : []);

  // L'objet d'une quête s'il se vend encore : d'après la mise en place, et pas déjà vendu.
  const sellable = (id, quest) => {
    const made = lootFor(quest);
    const item = made && forgedIn(id).includes(quest.startedAt) ? { ...made, rarity: 'rare' } : made;
    if (!item || item.at < tavern.sellFrom) return null;
    return Object.hasOwn(tavern.sold, id) && tavern.sold[id].includes(quest.startedAt) ? null : item;
  };
  // Tous les communs qui se vendent, y compris ceux de sessions fermées dont le journal est gardé.
  const commons = () => [...pets].flatMap(([id, entry]) => (entry.quests ?? []).filter((quest) => sellable(id, quest)?.rarity === 'common').map((quest) => [id, quest.startedAt]));

  function sellOne(id, started) {
    const quest = pets.get(id)?.quests?.find((entry) => entry.startedAt === started);
    const item = quest && sellable(id, quest);
    if (!item) return false;
    (Object.hasOwn(tavern.sold, id) ? tavern.sold[id] : (tavern.sold[id] = [])).push(started);
    tavern.sales += valueOf(item);
    dirty = true;
    return true;
  }

  return {
    update(id, tokens, tool = 'claude', project) {
      return advance(id, tokens, tool, project, false);
    },

    // Codex et Cursor annoncent des tokens en plus, pas un total.
    add(id, tokens, tool, project) {
      return advance(id, pet(id).tokens + tokens, tool, project, true);
    },

    // Le bilan est fait pour être montré : ni titre de quête, ni projet, ni identifiant de session.
    week() {
      const days = lastDays(7, now());
      const quests = [...pets.values()].flatMap((entry) => entry.quests ?? [])
        .filter((quest) => quest.done && quest.endedAt !== null && days.includes(dayOf(quest.endedAt)));
      const bosses = { golem: 0, goblin: 0, dragon: 0 };
      for (const quest of quests) {
        const kind = kindFor(quest, quest.endedAt);
        if (kind) bosses[kind]++;
      }
      const heroes = spent(days).map(({ entry, gained }) => {
        const tool = entry.tool ?? 'claude';
        const after = progressFor(entry.tokens, levels(tool));
        const before = progressFor(entry.tokens - gained, levels(tool));
        return { tool, stage: after.stage, level: after.level, gained: after.level - before.level };
      }).sort((a, b) => b.level - a.level);
      return {
        from: days[0],
        to: days.at(-1),
        done: quests.length,
        minutes: Math.round(quests.reduce((sum, quest) => sum + quest.endedAt - quest.startedAt, 0) / 60000),
        tokens: this.usage(7).total,
        levels: heroes.reduce((sum, hero) => sum + hero.gained, 0),
        bosses,
        heroes: heroes.slice(0, 4),
      };
    },

    usage(count = 7) {
      const days = lastDays(count, now());
      const sessions = spent(days);
      const by = (key) => {
        const totals = new Map();
        for (const { entry, gained } of sessions) totals.set(entry[key] ?? '?', (totals.get(entry[key] ?? '?') ?? 0) + gained);
        return ranked(totals);
      };
      return {
        total: sessions.reduce((sum, { gained }) => sum + gained, 0),
        days: days.map((day) => ({ day, tokens: sessions.reduce((sum, { entry }) => sum + (entry.days[day] ?? 0), 0) })),
        projects: by('project'),
        tools: by('tool'),
      };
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
        // Des identifiants : c'est la page qui les nomme, dans sa langue.
        trophies: TROPHIES.filter((trophy) => won.has(trophy.id)).map((trophy) => trophy.id),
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

    tavern() {
      const quest = today();
      // D'abord les hauts faits : leur récompense entre dans les pièces annoncées.
      feats();
      const earned = [...pets.values()].reduce((sum, entry) => sum + (entry.coins ?? coinsOf(legacy(entry.quests ?? []))), 0);
      return { coins: earned + tavern.sales + tavern.bonus - tavern.spent, owned: [...tavern.owned], bosses: bosses(), gear: structuredClone(tavern.gear), quest, commons: commons().length, forges: tavern.forges, feats: [...tavern.feats] };
    },

    buy(item) {
      const found = CATALOG.find((entry) => entry.id === item) ?? gearById(item);
      if (!found || tavern.owned.includes(item) || this.tavern().coins < found.price || bosses() < (found.bosses ?? 0)) return false;
      tavern.owned.push(item);
      tavern.spent += found.price;
      dirty = true;
      return true;
    },

    // Ce que le serveur dit de son butin à chaque héros : les objets vendus, et d'où l'on vend.
    lootOf: (id) => ({ sold: Object.hasOwn(tavern.sold, id) ? [...tavern.sold[id]] : [], forged: [...forgedIn(id)], since: tavern.sellFrom }),

    feats,

    // Trois communs d'une même session : le plus ancien devient rare, les deux autres partent sans pièces.
    forge(id) {
      const three = (pets.get(id)?.quests ?? []).filter((quest) => sellable(id, quest)?.rarity === 'common').slice(0, 3);
      if (three.length < 3) return false;
      const [kept, ...used] = three.map((quest) => quest.startedAt);
      (Object.hasOwn(tavern.forged, id) ? tavern.forged[id] : (tavern.forged[id] = [])).push(kept);
      (Object.hasOwn(tavern.sold, id) ? tavern.sold[id] : (tavern.sold[id] = [])).push(...used);
      tavern.forges++;
      dirty = true;
      return true;
    },

    // Vend un objet du journal : seul un objet d'après la mise en place, réussi et pas déjà vendu, rapporte.
    sell: (id, started) => sellOne(id, started),

    // Tous les communs d'un coup, y compris ceux de sessions fermées dont le journal est gardé.
    sellCommons() {
      return commons().filter(([id, started]) => sellOne(id, started)).length;
    },

    gearOf,
    owned: () => [...tavern.owned],
    cleared: () => [...tavern.cleared],

    // Un lieu ne compte que s'il était ouvert : par la victoire d'avant ou par le niveau d'un héros.
    // Un lieu déjà gagné donne encore son titre au nouveau vainqueur.
    clear(id, project) {
      if (!isOpen(id, tavern.cleared, bestLevel())) return false;
      if (!tavern.cleared.includes(id)) tavern.cleared.push(id);
      // Chaque victoire compte pour le bestiaire.
      tavern.wins[id] = (tavern.wins[id] ?? 0) + 1;
      dirty = true;
      if (typeof project === 'string' && project && project !== '__proto__' && !titlesOf(project).includes(id)) {
        tavern.titles[project] = [...titlesOf(project), id];
        dirty = true;
      }
      return true;
    },
    titlesOf,

    // « item » à null retire ce que l'emplacement portait.
    equip(project, slot, item) {
      if (typeof project !== 'string' || !project || project === '__proto__' || !SLOTS.includes(slot)) return false;
      if (item !== null && (gearById(item)?.slot !== slot || !tavern.owned.includes(item))) return false;
      // Un seul exemplaire : il quitte le héros qui le portait.
      for (const [name, worn] of Object.entries(tavern.gear)) {
        if (item !== null && worn[slot] === item) delete worn[slot];
        if (!Object.keys(worn).length) delete tavern.gear[name];
      }
      const worn = gearOf(project);
      if (item === null) delete worn[slot];
      else worn[slot] = item;
      if (Object.keys(worn).length) tavern.gear[project] = worn;
      else delete tavern.gear[project];
      dirty = true;
      return true;
    },

    quests: (id) => pets.get(id)?.quests ?? [],

    keepQuests(id, quests) {
      if (!quests.length || JSON.stringify(quests) === JSON.stringify(pet(id).quests)) return;
      // Compté à part : le journal s'efface avec le temps, une terre ne doit pas rétrécir.
      const entry = pet(id);
      const known = new Set((entry.quests ?? []).map((quest) => quest.startedAt));
      entry.lands ??= tally(entry.quests ?? []);
      entry.coins ??= coinsOf(legacy(entry.quests ?? []));
      entry.bosses ??= bossesOf(entry.quests ?? []);
      entry.slain ??= slayed(entry.quests ?? []);
      // « countedUntil » survit au journal effacé : sans lui, une session encore ouverte recompterait tout.
      const added = quests.filter((quest) => !known.has(quest.startedAt) && !(quest.startedAt <= entry.countedUntil));
      // Avant de remplacer le journal : le décompte de la semaine part de l'ancien.
      const fought = blows();
      const won = added.filter((quest) => quest.done && quest.endedAt !== null);
      fought.dealt += raidDamage(won.filter((quest) => dayOf(quest.endedAt) >= fought.week));
      const oldest = lastDays(DAYS_KEPT, now())[0];
      tavern.days = [...new Set([...tavern.days, ...won.map((quest) => dayOf(quest.endedAt))])].filter((day) => day >= oldest);
      tally(added, entry.lands);
      entry.coins += coinsOf(legacy(added));
      entry.bosses += bossesOf(added);
      slayed(added, entry.slain);
      entry.quests = quests;
      dirty = true;
      // Les vieux journaux s'effacent : le fichier ne doit pas garder les messages indéfiniment.
      const held = [...pets.values()].filter((entry) => entry.quests);
      held.sort((a, b) => b.quests.at(-1).startedAt - a.quests.at(-1).startedAt);
      for (const old of held.slice(JOURNALS_MAX)) {
        old.lands ??= tally(old.quests);
        old.coins ??= coinsOf(legacy(old.quests));
        old.bosses ??= bossesOf(old.quests);
        old.slain ??= slayed(old.quests);
        old.countedUntil = Math.max(...old.quests.map((quest) => quest.startedAt));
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
      today();
      dirty = false;
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(`${path}.tmp`, JSON.stringify({ ...Object.fromEntries(pets), '@tavern': tavern }), { mode: 0o600 });
      await rename(`${path}.tmp`, path);
    },
  };
}
