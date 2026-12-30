// Demandes retenues : chaque entrée garde ouverte la réponse à un hook jusqu'à une décision.
export function createPending({ timeoutMs = 600000 } = {}) {
  const items = new Map();
  const listeners = [];
  let nextId = 1;
  const emit = () => listeners.forEach((fn) => fn());

  function remove(id) {
    const item = items.get(id);
    if (!item) return null;
    clearTimeout(item.timer);
    items.delete(id);
    emit();
    return item;
  }

  function settle(id, output) {
    const item = remove(id);
    item?.respond(output);
    return Boolean(item);
  }

  return {
    hold({ sessionId, kind, event, respond, ttlMs = timeoutMs }) {
      const id = nextId++;
      // unref : une demande en attente ne doit pas empêcher le desk de s'arrêter.
      const timer = setTimeout(() => settle(id, {}), ttlMs).unref();
      items.set(id, { id, sessionId, kind, event, respond, timer, expiresAt: Date.now() + ttlMs });
      emit();
      return id;
    },
    settle,
    abandon: (id) => void remove(id),
    releaseWhere(predicate) {
      for (const item of [...items.values()]) if (predicate(item)) settle(item.id, {});
    },
    get: (id) => items.get(id),
    list: () => [...items.values()],
    onChange: (fn) => listeners.push(fn),
  };
}
