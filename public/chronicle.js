// La chronique : la journée, la semaine à partager et la consommation.
import { renderUsage, renderWeek } from './report.js';
import { dailyText } from './shop-view.js';

const TABS = { day: 'Chronique du jour', week: 'Bilan de la semaine', usage: 'Consommation' };
export function createChronicle({ box, el, button, post, before }) {
  let tab = 'day';
  let fromMap = false; // ouverte par un bâtiment : elle se ferme comme eux
  const close = () => {
    box.hidden = true;
    box.replaceChildren();
  };
  const hours = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`);
  const plural = (count, word) => `${count} ${word}${count > 1 ? 's' : ''}`;

  async function open() {
    before();
    const card = el('div', null, '', 'card');
    const head = el('div', card, '', 'config-head');
    el('h2', head, TABS[tab]);
    const tabs = el('div', head, '', 'tabs');
    for (const [key, label] of [['day', 'Jour'], ['week', 'Semaine'], ['usage', 'Conso']]) {
      button(tabs, label, '', () => {
        tab = key;
        open();
      }).setAttribute('aria-pressed', String(tab === key));
    }
    const body = el('div', card, '', 'body');
    const foot = el('div', el('div', card, '', 'foot'), '', 'bar');
    foot.classList.toggle('from-map', fromMap);
    if (fromMap) button(foot, '✕', 'site-close', close).setAttribute('aria-label', 'Revenir à la carte');
    else button(foot, '‹', 'back', close).setAttribute('aria-label', 'Retour à la grille');
    box.replaceChildren(card);
    box.hidden = false;
    if (tab === 'week') {
      const week = await post('/api/week', {});
      return week.ok ? renderWeek(el, button, body, week) : void el('p', body, 'Bilan indisponible.', 'error');
    }
    if (tab === 'usage') {
      const usage = await post('/api/usage', {});
      return usage.ok ? renderUsage(el, body, usage) : void el('p', body, 'Consommation indisponible.', 'error');
    }
    const since = new Date().setHours(0, 0, 0, 0);
    const [day, tavern] = await Promise.all([post('/api/chronicle', { since }), post('/api/tavern', {})]);
    el('p', body, new Date(since).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }), 'muted');
    if (tavern.ok) {
      el('h3', body, 'Quête du jour');
      el('p', body, dailyText(tavern.quest), tavern.quest.done ? 'state' : '');
    }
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
  }

  return {
    close,
    // Pour les lieux de la carte, qui ouvrent directement un onglet.
    show(wanted) {
      fromMap = true;
      tab = wanted;
      open();
    },
    toggle() {
      if (!box.hidden) return close();
      fromMap = false;
      open();
    },
    get fromMap() {
      return !box.hidden && fromMap;
    },
    get opened() {
      return !box.hidden;
    },
  };
}
