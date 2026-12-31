// La taverne : un second point de vue sur les mêmes agents. La place de chacun dit ce qu'il fait.
import { drawSprite, STATUSES } from './sprite.js';
import { visible } from './text.js';

const WAITS = ['permission', 'question', 'waiting', 'reply'];

export function zoneOf(agent) {
  if (agent.requests.length || WAITS.includes(agent.status)) return 'counter';
  if (agent.status === 'working' || agent.status === 'stopping' || agent.background.length) return 'table';
  return 'hearth';
}

// En pourcentages de la salle : bords de la zone, places par rangée et hauteur des pieds.
// Les tables s'arrêtent avant les deux lanternes posées aux bouts.
const ZONES = {
  counter: { left: 4, width: 45, perRow: 3, rows: [58, 71] },
  hearth: { left: 51, width: 45, perRow: 3, rows: [58, 71] },
  table: { left: 14, width: 72, perRow: 4, rows: [90, 79] },
};

export function place(agents) {
  const groups = { counter: [], hearth: [], table: [] };
  for (const agent of agents) groups[zoneOf(agent)].push(agent);
  const spots = new Map();
  for (const [zone, group] of Object.entries(groups)) {
    const { left, width, perRow, rows } = ZONES[zone];
    // Au-delà de deux rangées, on se serre : mieux vaut se toucher que se cacher tout à fait.
    const size = Math.max(perRow, Math.ceil(group.length / rows.length));
    group.forEach((agent, index) => {
      const row = Math.floor(index / size);
      const inRow = Math.min(size, group.length - row * size);
      spots.set(agent.id, { id: agent.id, zone, x: left + (width * (index - row * size + 0.5)) / inRow, y: rows[row] });
    });
  }
  return agents.map((agent) => spots.get(agent.id));
}

// Le décor est une image ; seules les lumières, le feu et les étoiles sont redessinés par-dessus.
// Toutes les coordonnées sont celles de l'image.
const SIZE = 1254;
const FIRE = { x: 865, y: 360, width: 157, height: 96 };
const CANDLES = [[608, 312], [708, 312], [558, 397]]; // milieu du pied de chaque flamme
const LANTERNS = [[88, 268], [133, 1048], [1122, 1048]];
const STARS = [[614, 158], [635, 176], [686, 157], [709, 171], [698, 197], [684, 207], [631, 257]];
const CUPS = [[828, 208], [1030, 208]];
// Ce qui passe devant les héros : le plateau de la table et les deux lanternes.
const FRONT = [[70, 1058, 1115, 82], [100, 976, 68, 84], [1089, 976, 68, 84]];

function glow(context, x, y, radius, alpha) {
  const light = context.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, `rgba(255, 170, 60, ${alpha})`);
  light.addColorStop(1, 'rgba(255, 170, 60, 0)');
  context.fillStyle = light;
  context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
}

// L'image elle-même est découpée en tranches qui ondulent : les flammes bougent sans changer de dessin.
function sway(context, image, { x, y, width, height }, frame, reach, step) {
  for (let top = 0; top < height; top += step) {
    // La base reste en place, la pointe danse le plus.
    const shift = Math.round(Math.sin(frame * 0.9 + top * 0.11) * reach * (1 - top / height)) * step;
    context.drawImage(image, x, y + top, width, step, x + shift, y + top, width, step);
  }
}

// Rien ne doit bouger hors de ce qui brûle : sinon les pierres ou la fenêtre ondulent avec la flamme.
function inside(context, outline, paint) {
  context.save();
  context.beginPath();
  outline();
  context.clip();
  paint();
  context.restore();
}

// L'âtre : une voûte un peu en retrait des pierres, fermée par la grille.
const hearthShape = (context) => () => {
  context.ellipse(945, 430, 78, 74, 0, Math.PI, 2 * Math.PI);
  context.lineTo(1023, FIRE.y + FIRE.height);
  context.lineTo(867, FIRE.y + FIRE.height);
};

export function drawLife(canvas, image, frame) {
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, SIZE, SIZE);
  inside(context, hearthShape(context), () => sway(context, image, FIRE, frame, 1.6, 6));
  for (const [x, y] of CANDLES) {
    inside(context, () => context.ellipse(x, y - 14, 10, 15, 0, 0, 2 * Math.PI),
      () => sway(context, image, { x: x - 12, y: y - 28, width: 24, height: 28 }, frame + x, 1.1, 4));
  }

  // Des braises qui montent dans l'âtre, chacune à son rythme.
  inside(context, hearthShape(context), () => {
    for (let i = 0; i < 6; i++) {
      const rise = (frame * (5 + (i % 3)) + i * 37) % 90;
      context.fillStyle = rise < 45 ? '#ffd23f' : '#f2912b';
      context.fillRect(900 + ((i * 53) % 90) + Math.round(Math.sin((frame + i) / 2)) * 6, 445 - rise, 6, 6);
    }
  });

  // Une étoile sur sept s'éteint à tour de rôle, deux coupes brillent de loin en loin.
  const dim = STARS[Math.floor(frame / 3) % STARS.length];
  context.fillStyle = '#0d2a6bcc';
  context.fillRect(dim[0] - 7, dim[1] - 8, 14, 17);
  const shine = Math.floor(frame / 2) % 24;
  if (shine < 3) {
    const [x, y] = CUPS[Math.floor(frame / 48) % CUPS.length];
    const size = [6, 12, 6][shine];
    context.fillStyle = '#ffffff';
    context.fillRect(x - size, y - 3, 2 * size + 6, 6);
    context.fillRect(x, y - size - 3, 6, 2 * size + 6);
  }

  // Les lueurs s'ajoutent à l'image au lieu de la voiler.
  context.globalCompositeOperation = 'lighter';
  const pulse = Math.sin(frame * 0.7) * 0.04 + Math.sin(frame * 1.9) * 0.02;
  glow(context, 945, 430, 210, 0.16 + pulse);
  glow(context, 945, 565, 150, 0.08 + pulse);
  for (const [x, y] of CANDLES) glow(context, x, y - 14, 44, 0.16 + pulse * 1.5);
  for (const [x, y] of LANTERNS) glow(context, x, y, 70, 0.14 + pulse);
  context.globalCompositeOperation = 'source-over';
}

export function createTavern({ box, el, button, spriteOptions, open }) {
  const room = el('div', box, '', 'room');
  const image = el('img', room, '', 'scene');
  image.src = 'tavern.webp';
  image.alt = '';
  const layer = (className) => {
    const canvas = el('canvas', room, '', className);
    canvas.width = canvas.height = SIZE;
    return canvas;
  };
  const life = layer('scene');
  const front = layer('scene front');
  let furnished = false;
  const guests = new Map(); // id de session → sa place
  let shown = [];

  const guest = (id) => {
    if (!guests.has(id)) {
      const node = button(room, '', 'guest', () => open(id));
      const canvas = el('canvas', node);
      canvas.width = canvas.height = 256;
      guests.set(id, { node, canvas, name: el('span', node) });
    }
    return guests.get(id);
  };
  const draw = (frame) => {
    // Tant que l'image n'est pas là, rien à découper : le prochain battement s'en chargera.
    if (image.complete && image.naturalWidth) {
      drawLife(life, image, frame);
      if (!furnished) {
        const context = front.getContext('2d');
        for (const [x, y, width, height] of FRONT) context.drawImage(image, x, y, width, height, x, y, width, height);
        furnished = true;
      }
    }
    for (const agent of shown) {
      // Au repos, la coche « a terminé » laisse la place aux « z » : on voit qu'il se repose.
      drawSprite(guests.get(agent.id).canvas, agent.status, frame, { ...spriteOptions(agent), ...(agent.status === 'idle' && { mood: null }) });
    }
  };

  return {
    render(agents, frame, visibleRoom) {
      box.hidden = !visibleRoom;
      if (!visibleRoom) return;
      shown = agents;
      const spots = place(agents);
      for (const [id, { node }] of guests) {
        if (agents.some((a) => a.id === id)) continue;
        node.remove();
        guests.delete(id);
      }
      agents.forEach((agent, index) => {
        const { node, name } = guest(agent.id);
        const { x, y } = spots[index];
        // La position se règle sans déplacer le nœud : un clic en cours n'est pas perdu.
        node.style.left = `${x}%`;
        node.style.top = `${y}%`;
        node.dataset.status = agent.status;
        node.style.setProperty('--status', STATUSES[agent.status].color);
        node.title = `${visible(agent.name)} : ${STATUSES[agent.status].label}`;
        name.textContent = visible(agent.name);
      });
      draw(frame);
    },
    animate(frame) {
      if (!box.hidden) draw(frame);
    },
  };
}
