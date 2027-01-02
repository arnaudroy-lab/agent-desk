// La chronique : la journée, la semaine à partager et la consommation.
import { questTitle } from './saga.js';
import { formatDate, formatTime, t } from './i18n/index.js';
import { renderUsage, renderWeek } from './report.js';
import { dailyText } from './shop-view.js';

export function createChronicle({ box, el, button, post, before }) {
  let tab = 'day';
  let fromMap = false; // ouverte par un bâtiment : elle se ferme comme eux
  const close = () => {
    box.hidden = true;
    box.replaceChildren();
  };
  const hours = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`);

  async function open() {
    before();
    const card = el('div', null, '', 'card');
    const head = el('div', card, '', 'config-head');
    el('h2', head, t(`chronicle.${tab}`));
    const tabs = el('div', head, '', 'tabs');
    for (const key of ['day', 'week', 'usage']) {
      button(tabs, t(`chronicle.tab.${key}`), '', () => {
        tab = key;
        open();
      }).setAttribute('aria-pressed', String(tab === key));
    }
    const body = el('div', card, '', 'body');
    const foot = el('div', el('div', card, '', 'foot'), '', 'bar');
    foot.classList.toggle('from-map', fromMap);
    if (fromMap) button(foot, '✕', 'site-close', close).setAttribute('aria-label', t('common.backToMap'));
    else button(foot, '‹', 'back', close).setAttribute('aria-label', t('common.backToGrid'));
    box.replaceChildren(card);
    box.hidden = false;
    if (tab === 'week') {
      const week = await post('/api/week', {});
      return week.ok ? renderWeek(el, button, body, week) : void el('p', body, t('chronicle.noWeek'), 'error');
    }
    if (tab === 'usage') {
      const usage = await post('/api/usage', {});
      return usage.ok ? renderUsage(el, body, usage) : void el('p', body, t('chronicle.noUsage'), 'error');
    }
    const since = new Date().setHours(0, 0, 0, 0);
    const [day, tavern] = await Promise.all([post('/api/chronicle', { since }), post('/api/tavern', {})]);
    el('p', body, formatDate(since, { weekday: 'long', day: 'numeric', month: 'long' }), 'muted');
    if (tavern.ok) {
      el('h3', body, t('daily.title'));
      el('p', body, dailyText(tavern.quest), tavern.quest.done ? 'state' : '');
    }
    if (!day.ok) el('p', body, t('chronicle.noDay'), 'error');
    else if (!day.done && !day.lost) el('p', body, t('chronicle.empty'), 'muted');
    else {
      el('p', body, t('chronicle.score', day.done, day.lost), 'state');
      el('p', body, `${t('chronicle.time', hours(day.minutes))}${day.team ? ` · ${t('chronicle.called', day.team)}` : ''}`, 'muted');
      el('h3', body, t('chronicle.lands'));
      el('p', body, day.projects.map((p) => `${p.name} (${p.quests})`).join(' · '));
      if (day.trophies.length) {
        el('h3', body, t('chronicle.trophies'));
        const list = el('ul', body, '', 'trophies');
        for (const id of day.trophies) el('li', list, `★ ${t(`trophy.${id}.name`)}`);
      }
      el('h3', body, t('chronicle.story'));
      const list = el('ul', body, '', 'quests');
      for (const quest of day.quests) {
        const item = el('li', list, '', quest.done ? 'done' : 'lost');
        el('strong', item, questTitle(quest.title));
        const at = formatTime(quest.endedAt);
        el('p', item, `${at} · ${quest.project ?? '?'} · ${hours(Math.max(1, Math.round((quest.endedAt - quest.startedAt) / 60000)))}`, 'muted');
      }
    }
  }

  return {
    close,
    // Après un changement de langue : ce qui est ouvert est réécrit.
    redraw() {
      if (!box.hidden) open();
    },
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
