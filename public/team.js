// Vue « Équipe » façon jeu de rôle : l'agent en chef, ses sous-agents en compagnons.
import { getLang, t } from './i18n/index.js';
import { helperStage } from './levels.js';
import { drawSprite } from './sprite.js';

// Capacité des jauges, en cases : une barre pixel se lit d'un coup d'œil.
const CELLS = 20;

const lasted = ({ startedAt, endedAt }) => {
  const seconds = Math.max(0, Math.round((endedAt - startedAt) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
};

// La ligne d'un sous-agent, la même que sur l'écran 4 pouces : filet de couleur, robot, puis trois lignes.
export function memberRow({ el, visible, ago }, helper) {
  const gone = Boolean(helper.endedAt);
  const node = el('li', null, '', gone ? 'member gone' : 'member');
  const canvas = el('canvas', node);
  canvas.width = canvas.height = 256;
  // « ended » ne porte aucun signe : un robot fini est seulement atténué.
  const sprite = { canvas, options: { tool: 'subagent', stage: helperStage(helper.actions), mood: null }, status: gone ? 'ended' : 'working' };
  drawSprite(canvas, sprite.status, 0, sprite.options);
  const sheet = el('div', node);
  el('strong', sheet, visible(helper.type));
  el('p', sheet, `${t('count.actions', helper.actions)} · ${gone ? t('helper.lasted', lasted(helper)) : t('helper.started', ago(helper.startedAt))}`, 'muted');
  el('p', sheet, visible(helper.activity) || t(gone ? 'helper.done' : 'helper.starting'), 'muted');
  return { node, sprite };
}

export function createTeamView({ box, el, button, visible, ago, appOf, gradeLabel, activityLabel, spriteOptions }) {
  let id = null;
  let signature = '';
  let sprites = [];

  const hasTeam = (agent) => agent.subagents > 0 || agent.departed?.length > 0;

  const gauge = (parent, label, ratio, kind, text) => {
    const row = el('div', parent, '', `gauge ${kind}`);
    el('span', row, label);
    const cells = el('div', row, '', 'cells');
    const filled = Math.round(Math.min(1, Math.max(0, ratio)) * CELLS);
    for (let i = 0; i < CELLS; i++) el('i', cells, '', i < filled ? 'full' : '');
    el('small', row, text);
  };

  const hero = (parent, options, status) => {
    const canvas = el('canvas', parent);
    canvas.width = canvas.height = 256;
    sprites.push({ canvas, options, status });
    drawSprite(canvas, status, 0, options);
    return canvas;
  };

  function leader(agent) {
    const node = el('div', null, '', 'leader');
    hero(node, spriteOptions(agent), agent.status);
    const sheet = el('div', node);
    el('h2', sheet, agent.name);
    el('p', sheet, `${appOf(agent)} · ${t('level.short', agent.pet?.level ?? 1)} · ${gradeLabel(agent)}`, 'muted');
    // Les points de vie sont le contexte qui reste ; sans taille connue (Cursor), pas de barre inventée.
    if (agent.contextSize) gauge(sheet, t('unit.hp'), 1 - agent.context, 'hp', `${Math.round((1 - agent.context) * 100)} %`);
    const { into = 0, needed = 1, level = 1 } = agent.pet ?? {};
    gauge(sheet, 'XP', into / needed, 'xp', t('level.next', level + 1));
    el('p', sheet, `▶ ${activityLabel(agent)}${agent.activity ? ` · ${agent.activity}` : ''}`, 'action');
    return node;
  }

  function companion(helper) {
    const { node, sprite } = memberRow({ el, visible, ago }, helper);
    sprites.push(sprite);
    return node;
  }

  function close() {
    id = null;
    signature = '';
    sprites = [];
    box.hidden = true;
    box.replaceChildren();
  }

  function render(agents) {
    if (!id) return;
    const agent = agents.find((a) => a.id === id);
    if (!agent) return close();
    const departed = agent.departed ?? [];
    // Reconstruire à chaque image ferait sauter le défilement : seulement quand quelque chose change.
    // La minute en fait partie : sinon « lancé à l'instant » resterait figé.
    const next = JSON.stringify([Math.floor(Date.now() / 60000), agent.id, agent.name, agent.status, agent.activity, agent.context, agent.pet, agent.helpers, departed, gradeLabel(agent), getLang()]);
    if (next === signature) return;
    signature = next;
    sprites = [];
    const card = el('div', null, '', 'card');
    el('h3', card, `${t('card.team')} · ${visible(agent.name)}`, 'team-title');
    const body = el('div', card, '', 'body');
    body.append(leader(agent));
    const list = el('ul', body, '', 'members');
    for (const helper of [...agent.helpers, ...departed]) list.append(companion(helper));
    if (!agent.helpers.length && !departed.length) el('p', body, t('team.allBack'), 'muted');
    el('p', body, t('team.keys'), 'muted');
    const bar = el('div', el('div', card, '', 'foot'), '', 'bar');
    button(bar, '‹', 'back', close).setAttribute('aria-label', t('common.back'));
    box.replaceChildren(card);
  }

  return {
    render,
    close,
    get opened() {
      return id !== null;
    },
    open(agentId, agents) {
      id = agentId;
      signature = '';
      box.hidden = false;
      render(agents);
    },
    next(step, agents) {
      const teams = agents.filter((agent) => agent.id === id || hasTeam(agent));
      const at = teams.findIndex((agent) => agent.id === id);
      if (teams.length > 1) this.open(teams[(at + step + teams.length) % teams.length].id, agents);
    },
    animate(frame) {
      for (const { canvas, options, status } of sprites) drawSprite(canvas, status, frame, options);
    },
  };
}
