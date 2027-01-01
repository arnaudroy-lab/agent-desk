// Au repos sans rien qui tourne : c'est la durée de ce repos qui classe la tuile.
const group = (agent) => (agent.status === 'ended' ? 2 : agent.status === 'idle' && !agent.background.length ? 1 : 0);

export const tileOrder = (agents) => [...agents].sort((a, b) => group(a) - group(b)
  // updatedAt date le dernier changement d'état : le plus récemment au repos passe devant.
  || (group(a) === 1 ? b.updatedAt - a.updatedAt : (a.slot ?? Infinity) - (b.slot ?? Infinity) || 0));

// Relie les compteurs des journaux aux sessions affichées.
export async function refresh(registry, reader, store) {
  const agents = tileOrder(registry.list());
  const slots = store.place(agents.map((agent) => agent.id));
  for (const { id, tool, cwd } of agents) {
    const project = cwd?.split('/').filter(Boolean).pop();
    const saga = store.record(id, registry.takeDeeds(id));
    registry.restoreQuests(id, store.quests(id));
    // Une quête encore ouverte n'est pas gardée : après un redémarrage, sa fin passerait peut-être inaperçue.
    store.keepQuests(id, registry.get(id)?.quests.filter((quest) => quest.endedAt !== null) ?? []);
    // Codex et Cursor : pas de journal à lire, leurs compteurs arrivent par les hooks.
    if (tool && tool !== 'claude') {
      registry.annotate(id, { pet: store.add(id, registry.takeTokens(id), tool, project), saga, slot: slots[id] });
      continue;
    }
    const { tokens, context, detail, reply } = await reader.read(id);
    // La taille de la fenêtre n'est pas dans le journal : au-delà de 200 000, c'est forcément 1 million.
    const contextSize = context > 200000 ? 1_000_000 : 200_000;
    registry.annotate(id, {
      pet: store.update(id, tokens, 'claude', project),
      saga,
      context: context / contextSize,
      contextTokens: context,
      contextSize,
      detail,
      reply,
      slot: slots[id],
    });
  }
  await store.save();
}

export function startTracker(registry, reader, store, { intervalMs = 3000 } = {}) {
  let timer;
  let stopped = false;
  async function tick() {
    registry.expire();
    registry.checkStuck();
    // Un journal illisible ou un disque plein ne doit pas faire tomber le desk.
    await refresh(registry, reader, store).catch((error) => console.error(`Niveaux : ${error.message}`));
    if (!stopped) timer = setTimeout(tick, intervalMs);
  }
  tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
