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

export const waitingPages = (agents) => new Set(positions(agents)
  .filter(([, agent]) => agent.requests.length || agent.status === 'waiting')
  .map(([slot]) => Math.floor(slot / PAGE_SIZE)));
