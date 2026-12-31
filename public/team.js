// Vue « Équipe » façon jeu de rôle : l'agent en chef, ses sous-agents en compagnons.
import { helperStage } from './levels.js';
import { drawSprite } from './sprite.js';

// Capacité des jauges, en cases : une barre pixel se lit d'un coup d'œil.
const CELLS = 20;

export function createTeamView({ box, el, button, visible, ago, appOf, gradeLabel, activityLabel, spriteOptions, onDismiss }) {
  let id = null;
  // Rangée à côté de la fiche (grande fenêtre), ou ouverte par-dessus à la demande.
  let docked = false;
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
    el('p', sheet, `${appOf(agent)} · Niv. ${agent.pet?.level ?? 1} · ${gradeLabel(agent)}`, 'muted');
    // Les points de vie sont le contexte qui reste ; sans taille connue (Cursor), pas de barre inventée.
    if (agent.contextSize) gauge(sheet, 'PV', 1 - agent.context, 'hp', `${Math.round((1 - agent.context) * 100)} %`);
    const { into = 0, needed = 1, level = 1 } = agent.pet ?? {};
    gauge(sheet, 'XP', into / needed, 'xp', `niveau ${level + 1}`);
    el('p', sheet, `▶ ${activityLabel(agent)}${agent.activity ? ` · ${agent.activity}` : ''}`, 'action');
    return node;
  }

  const lasted = ({ startedAt, endedAt }) => {
    const seconds = Math.max(0, Math.round((endedAt - startedAt) / 1000));
    return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
  };

  function companion(helper, gone) {
    const node = el('li', null, '', gone ? 'gone' : '');
    hero(node, { tool: 'subagent', stage: helperStage(helper.actions), mood: null }, gone ? 'idle' : 'working');
    const sheet = el('div', node);
    el('strong', sheet, helper.type);
    const when = gone ? `durée ${lasted(helper)}` : `lancé ${ago(helper.startedAt)}`;
    el('p', sheet, `${helper.actions} action${helper.actions > 1 ? 's' : ''} · ${when}`, 'muted');
    // Fini, on garde sa dernière action : c'est ce qui dit après coup ce qu'il a fait.
    if (gone) el('p', sheet, '✓ Mission accomplie', 'action');
    if (!gone || helper.activity) el('p', sheet, gone ? visible(helper.activity) : `▶ ${helper.activity || 'Éclot…'}`, gone ? 'muted' : 'action');
    return node;
  }

  function close() {
    id = null;
    docked = false;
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
    const next = JSON.stringify([Math.floor(Date.now() / 60000), agent.id, agent.name, agent.status, agent.activity, agent.context, agent.pet, agent.helpers, departed, gradeLabel(agent)]);
    if (next === signature) return;
    signature = next;
    sprites = [];
    const card = el('div', null, '', 'card');
    el('h3', card, `Équipe · ${visible(agent.name)}`, 'team-title');
    const body = el('div', card, '', 'body');
    body.append(leader(agent));
    const list = el('ul', body, '', 'party');
    for (const helper of agent.helpers) list.append(companion(helper, false));
    for (const helper of departed) list.append(companion(helper, true));
    if (!agent.helpers.length && !departed.length) el('p', body, 'Tous les robots sont rentrés.', 'muted');
    if (!docked) el('p', body, 'Échap ferme · ← → équipe suivante', 'muted');
    const bar = el('div', el('div', card, '', 'foot'), '', 'bar');
    button(bar, docked ? '✕' : '‹', 'back', () => (docked ? onDismiss() : close())).setAttribute('aria-label', docked ? 'Masquer l’équipe' : 'Retour');
    box.replaceChildren(card);
  }

  return {
    render,
    close,
    // Vraie seulement pour la vue ouverte par-dessus : elle seule prend le clavier.
    get opened() {
      return id !== null && !docked;
    },
    get id() {
      return id;
    },
    get docked() {
      return docked;
    },
    open(agentId, agents, beside = false) {
      id = agentId;
      docked = beside;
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
