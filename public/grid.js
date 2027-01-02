import { t } from './i18n/index.js';
import { helperStage } from './levels.js';

export const PAGE_SIZE = 16;

export const needsYou = (agent) => agent.requests.length > 0 || ['waiting', 'working', 'stopping'].includes(agent.status);

// Une place n'est pas encore attribuée pendant les premières secondes d'une session.
function positions(agents) {
  const taken = new Set(agents.map((a) => a.slot).filter(Number.isInteger));
  let next = 0;
  return agents.map((agent) => {
    if (Number.isInteger(agent.slot)) return [agent.slot, agent];
    while (taken.has(next)) next++;
    taken.add(next);
    return [next, agent];
  });
}

export function cells(agents, page) {
  const grid = Array(PAGE_SIZE).fill(null);
  for (const [slot, agent] of positions(agents)) {
    if (Math.floor(slot / PAGE_SIZE) === page) grid[slot % PAGE_SIZE] = agent;
  }
  return grid;
}

export const pageCount = (agents) => Math.max(1, ...positions(agents).map(([slot]) => Math.floor(slot / PAGE_SIZE) + 1));

// Toutes les cases prises : une grille de plus, pour y trouver « Nouvel agent ».
export function gridPages(agents) {
  const count = pageCount(agents);
  const full = Array.from({ length: count }, (_, i) => cells(agents, i)).every((grid) => grid.every(Boolean));
  return full ? count + 1 : count;
}

export const waitingPages = (agents) => new Set(positions(agents)
  .filter(([, agent]) => agent.requests.length || agent.status === 'waiting')
  .map(([slot]) => Math.floor(slot / PAGE_SIZE)));

// Sur le bureau : les plus urgents gagnent une place, mais chacun reste à la sienne, dans l'ordre de la grille.
export function companions(agents, max = 5) {
  const urgency = (a) => (a.requests.length || a.status === 'waiting' ? 0 : a.status === 'working' || a.status === 'stopping' ? 1 : a.unseen ? 2 : 3);
  const ordered = positions(agents.filter((a) => a.status !== 'ended')).sort(([a], [b]) => a - b).map(([, agent]) => agent);
  const kept = new Set([...ordered].sort((a, b) => urgency(a) - urgency(b)).slice(0, max));
  return { shown: ordered.filter((a) => kept.has(a)), more: ordered.length - kept.size };
}

// La bulle reste vide tant que l'agent n'a rien à dire : un bureau calme.
export function bubbleText(agent) {
  const request = agent.requests[0];
  if (request?.kind === 'permission') return t('request.allowTool', request.toolInput.command ?? request.toolInput.file_path ?? request.toolName);
  if (request?.kind === 'question') return request.toolInput.questions[0]?.question ?? t('bubble.question');
  if (request) return t('bubble.yourTurn');
  if (agent.status === 'waiting') return t('bubble.waiting');
  return agent.unseen ? t('bubble.done') : '';
}

// Une demande passe toujours avant la fête ; « Terminé » peut attendre.
function partyText(agent, party, gradeName) {
  if (!party || agent.requests.length || agent.status === 'waiting') return bubbleText(agent);
  return party.from ? t('party.evolved', gradeName(agent)) : t('party.level', party.level);
}

// Ce qu'il faut aux fenêtres des compagnons et à leur menu. La clé, liée au dossier, leur rend
// leur place et leur masquage à la session suivante.
export function companionCards(agents, hidden = new Set(), parties = new Map(), gradeName = () => '') {
  const seen = new Map();
  const keys = new Map();
  const alive = positions(agents.filter((a) => a.status !== 'ended')).sort(([a], [b]) => a - b).map(([, agent]) => agent);
  for (const a of alive) {
    const rank = seen.get(a.cwd) ?? 0;
    seen.set(a.cwd, rank + 1);
    keys.set(a, `${a.cwd}#${rank}`);
  }
  // Les masqués sortent avant le tri : ils ne prennent aucune des cinq places.
  const { shown, more } = companions(alive.filter((a) => !hidden.has(keys.get(a))));
  return {
    cards: shown.map((a, index) => ({
      key: keys.get(a), id: a.id, name: a.name, status: a.status, mood: a.mood ?? null,
      stage: a.pet?.stage ?? 'curious', tool: a.tool ?? null, more: index ? 0 : more,
      said: partyText(a, parties.get(a.id), gradeName),
      party: parties.get(a.id) ?? null,
      // Trois robots tiennent sous le personnage ; les autres sont comptés.
      robots: (a.helpers ?? []).slice(0, 3).map((helper) => helperStage(helper.actions)),
      extra: Math.max(0, (a.helpers ?? []).length - 3),
    })),
    all: alive.map((a) => ({ key: keys.get(a), name: a.name, tool: a.tool ?? null })),
  };
}
