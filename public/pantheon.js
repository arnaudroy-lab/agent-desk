// Le panthéon : les héros, leur niveau, leur titre et les lieux conquis.
import { drawSprite } from './sprite.js';
import { visible } from './text.js';
import { ARENAS, stars } from './arenas.js';
import { projectOf } from './gear.js';

// Un héros par projet : le plus haut niveau parmi ses sessions.
export function heroesOf(agents) {
  const best = new Map();
  for (const agent of agents) {
    const name = projectOf(agent);
    if (!best.has(name) || (agent.pet?.level ?? 1) > (best.get(name).pet?.level ?? 1)) best.set(name, agent);
  }
  return [...best].map(([project, agent]) => ({ project, agent, level: agent.pet?.level ?? 1, title: agent.title ?? null }))
    .sort((a, b) => b.level - a.level);
}

export function createPantheon({ box, el, button, spriteOptions, agents, cleared }) {
  const wall = Object.assign(new Image(), { src: 'trophies.webp' });
  const panel = el('div', box, '', 'pantheon');
  panel.hidden = true;
  const head = el('div', panel, '', 'duel-head');
  el('h2', head, 'Panthéon');
  const body = el('div', panel, '', 'hall');
  // Sous le panneau, comme chez le marchand.
  const foot = el('div', box, '', 'site-foot');
  foot.hidden = true;
  const show = (on) => {
    panel.hidden = foot.hidden = !on;
    box.classList.toggle('honoring', on);
  };
  button(foot, '✕', 'site-close', () => show(false)).setAttribute('aria-label', 'Revenir à la carte');

  return {
    get opened() {
      return !panel.hidden;
    },
    open() {
      body.replaceChildren();
      el('h3', body, 'Héros');
      const heroes = heroesOf(agents());
      if (!heroes.length) el('p', body, 'Aucune session en cours.', 'muted');
      const roster = el('ul', body);
      for (const { project, agent, level, title } of heroes) {
        const row = el('li', roster);
        const canvas = el('canvas', row);
        canvas.width = canvas.height = 128;
        drawSprite(canvas, 'idle', 0, { ...spriteOptions(agent), mood: null });
        const words = el('span', row);
        el('strong', words, visible(project));
        el('small', words, title ? `Niv. ${level} · ${title}` : `Niv. ${level}`);
      }
      el('h3', body, 'Lieux conquis');
      const places = el('ul', body);
      for (const [cell, arena] of ARENAS.entries()) {
        const won = cleared().includes(arena.id);
        const row = el('li', places, '', won ? '' : 'muted');
        const canvas = el('canvas', row, '', won ? '' : 'missing');
        canvas.width = canvas.height = 256;
        const draw = () => canvas.getContext('2d').drawImage(wall, cell * 256, 0, 256, 256, 0, 0, 256, 256);
        if (wall.complete && wall.naturalWidth) draw();
        else wall.addEventListener('load', draw, { once: true });
        el('span', row, `${arena.name} ${stars(arena)}${won ? ' ✓' : ''}`);
      }
      show(true);
    },
    close: () => show(false),
  };
}
