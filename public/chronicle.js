// La chronique du jour : ce que l'équipe a accompli depuis minuit, sessions fermées comprises.
export function createChronicle({ box, el, button, post, before }) {
  const close = () => {
    box.hidden = true;
    box.replaceChildren();
  };
  const hours = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`);
  const plural = (count, word) => `${count} ${word}${count > 1 ? 's' : ''}`;

  async function open() {
    before();
    const since = new Date().setHours(0, 0, 0, 0);
    const day = await post('/api/chronicle', { since });
    const card = el('div', null, '', 'card');
    const head = el('div', card, '', 'config-head');
    el('h2', head, 'Chronique du jour');
    el('p', head, new Date(since).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }), 'muted');
    const body = el('div', card, '', 'body');
    if (!day.ok) el('p', body, 'Chronique indisponible.', 'error');
    else if (!day.done && !day.lost) el('p', body, 'La journée commence : aucune quête terminée.', 'muted');
    else {
      el('p', body, `${plural(day.done, 'quête')} accomplie${day.done > 1 ? 's' : ''}${day.lost ? `, ${day.lost} abandonnée${day.lost > 1 ? 's' : ''}` : ''}`, 'state');
      el('p', body, `${hours(day.minutes)} de quêtes${day.team ? ` · ${plural(day.team, 'compagnon')} appelé${day.team > 1 ? 's' : ''}` : ''}`, 'muted');
      el('h3', body, 'Terres visitées');
      el('p', body, day.projects.map((p) => `${p.name} (${p.quests})`).join(' · '));
      if (day.trophies.length) {
        el('h3', body, 'Trophées gagnés');
        const list = el('ul', body, '', 'trophies');
        for (const name of day.trophies) el('li', list, `★ ${name}`);
      }
      el('h3', body, 'Récit');
      const list = el('ul', body, '', 'quests');
      for (const quest of day.quests) {
        const item = el('li', list, '', quest.done ? 'done' : 'lost');
        el('strong', item, quest.title);
        const at = new Date(quest.endedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        el('p', item, `${at} · ${quest.project ?? '?'} · ${hours(Math.max(1, Math.round((quest.endedAt - quest.startedAt) / 60000)))}`, 'muted');
      }
    }
    button(el('div', el('div', card, '', 'foot'), '', 'bar'), '‹', 'back', close).setAttribute('aria-label', 'Retour à la grille');
    box.replaceChildren(card);
    box.hidden = false;
  }

  return {
    close,
    toggle: () => (box.hidden ? open() : close()),
    get opened() {
      return !box.hidden;
    },
  };
}
