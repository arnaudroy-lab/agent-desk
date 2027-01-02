import { localized } from './i18n/index.js';
// Les boss : le visage d'une quête qui résiste. Leur vie est un jeu, personne ne sait quand un tour finira.
const LONG_MS = 3 * 60000;
const ENDLESS_MS = 15 * 60000;

// Les monstres sont des images : une planche de trois cases carrées, dans cet ordre.
export const BOSS_CELL = 320;
export const BOSSES = Object.fromEntries(['golem', 'goblin', 'dragon']
  .map((kind, cell) => [kind, localized({ cell }, { name: `boss.${kind}` })]));
// Les planches sont chargées au premier dessin seulement : ce module sert aussi au desk, qui n'affiche rien.

// Le monstre que vaut une quête à un instant donné, ou rien si elle n'a pas résisté.
export function kindFor(quest, at) {
  const age = at - quest.startedAt;
  if (!quest.failures && age < LONG_MS) return null;
  return age >= ENDLESS_MS ? 'dragon' : quest.failures ? 'goblin' : 'golem';
}

export function bossFor(agent, now) {
  const quest = agent.quests?.at(-1);
  if (!quest || quest.endedAt !== null || agent.status === 'ended') return null;
  const kind = kindFor(quest, now);
  if (!kind) return null;
  // Chaque action réussie porte un coup, un échec en annule trois ; il ne meurt qu'à la fin du tour.
  const hits = Math.max(0, (quest.actions ?? 0) - 3 * (quest.failures ?? 0));
  const hp = Math.min(100, Math.max(1, Math.round(100 * 0.97 ** hits)));
  return { kind, name: BOSSES[kind].name, hp };
}

const RANK = ['golem', 'goblin', 'dragon'];
// Sur la carte, une terre ne montre qu'un monstre : celui d'un agent bloqué, sinon le plus coriace.
export function landBoss(agents, now) {
  return agents.map((agent) => {
    const boss = bossFor(agent, now);
    return boss && { ...boss, agentId: agent.id, stuck: Boolean(agent.stuck) };
  }).filter(Boolean).sort((a, b) => b.stuck - a.stuck || RANK.indexOf(b.kind) - RANK.indexOf(a.kind))[0] ?? null;
}

const sheets = new Map();
export function drawFoe(canvas, file, cell, frame) {
  if (!sheets.has(file)) sheets.set(file, Object.assign(new Image(), { src: file }));
  const sheet = sheets.get(file);
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  // Pas encore chargée : le prochain battement s'en chargera.
  if (!sheet.complete || !sheet.naturalWidth) return;
  // Il respire : légèrement plus bas un battement sur deux.
  const lift = (Math.floor(frame / 4) % 2) * (canvas.height / 48);
  context.drawImage(sheet, cell * BOSS_CELL, 0, BOSS_CELL, BOSS_CELL, 0, lift, canvas.width, canvas.height);
}

export const drawBoss = (canvas, kind, frame) => drawFoe(canvas, 'monsters.webp', BOSSES[kind].cell, frame);
