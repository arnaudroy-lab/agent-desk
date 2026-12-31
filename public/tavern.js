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
// Trois bandes espacées d’au moins 16 % : un héros et son nom ne recouvrent pas la bande voisine.
// Les tables s'arrêtent avant les deux lanternes posées aux bouts.
const ZONES = {
  counter: { left: 4, width: 45, perRow: 4, rows: [56, 74] },
  hearth: { left: 51, width: 45, perRow: 4, rows: [56, 74] },
  table: { left: 14, width: 72, perRow: 7, rows: [90] },
};

export function place(agents) {
  const groups = { counter: [], hearth: [], table: [] };
  for (const agent of agents) groups[zoneOf(agent)].push(agent);
  const spots = new Map();
  for (const [zone, group] of Object.entries(groups)) {
    const { left, width, perRow, rows } = ZONES[zone];
    // Toutes les rangées pleines, on se serre : mieux vaut se toucher que se cacher tout à fait.
    const size = Math.max(perRow, Math.ceil(group.length / rows.length));
    group.forEach((agent, index) => {
      const row = Math.floor(index / size);
      const inRow = Math.min(size, group.length - row * size);
      // « room » : la largeur qui revient à chacun, pour que les noms ne se marchent pas dessus.
      spots.set(agent.id, { id: agent.id, zone, x: left + (width * (index - row * size + 0.5)) / inRow, y: rows[row], room: Math.min(16, width / inRow) });
    });
  }
  return agents.map((agent) => spots.get(agent.id));
}

// Le décor est une planche de quatre poses côte à côte : feu, bougies, lanternes et tavernier s'y animent.
const SIZE = 1254;
const POSES = 4;
export const poseX = (frame) => (frame % POSES) * SIZE;

// Ce qui passe devant les héros : le plateau de la table et les deux lanternes.
const FRONT = [[70, 1058, 1115, 82], [100, 976, 68, 84], [1089, 976, 68, 84]];

// Un même morceau de la pose du moment, à la même place sur le calque.
function paint(canvas, sheet, frame, [x, y, width, height]) {
  canvas.getContext('2d').drawImage(sheet, poseX(frame) + x, y, width, height, x, y, width, height);
}

export function createTavern({ box, el, button, spriteOptions, open }) {
  const room = el('div', box, '', 'room');
  const layer = (className) => {
    const canvas = el('canvas', room, '', className);
    canvas.width = canvas.height = SIZE;
    return canvas;
  };
  const back = layer('scene');
  const front = layer('scene front');
  const sheet = new Image();
  sheet.src = 'tavern.webp';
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
    // Tant que la planche n'est pas là, rien à peindre : le prochain battement s'en chargera.
    if (sheet.complete && sheet.naturalWidth) {
      paint(back, sheet, frame, [0, 0, SIZE, SIZE]);
      // Les lanternes du premier plan clignotent aussi : on efface avant de repeindre.
      front.getContext('2d').clearRect(0, 0, SIZE, SIZE);
      for (const part of FRONT) paint(front, sheet, frame, part);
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
        const { x, y, room: width } = spots[index];
        // La position se règle sans déplacer le nœud : un clic en cours n'est pas perdu.
        node.style.left = `${x}%`;
        node.style.top = `${y}%`;
        // Le nom se mesure au bouton, large de 16 % de la salle.
        name.style.maxWidth = `calc(${(width / 16) * 100}% - 2px)`;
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
