// La taverne : un second point de vue sur les mêmes agents. La place de chacun dit ce qu'il fait.
import { bind, t } from './i18n/index.js';
import { drawSprite, STATUSES } from './sprite.js';
import { visible } from './text.js';
import { helperStage } from './levels.js';
import { bossFor, drawBoss } from './boss.js';
import { drawItem, hasNewLoot } from './loot.js';
import { createGearLayer } from './gear.js';
import { ARENAS } from './arenas.js';

const WAITS = ['permission', 'question', 'waiting', 'reply'];

export function zoneOf(agent) {
  if (agent.requests.length || WAITS.includes(agent.status)) return 'counter';
  if (agent.status === 'working' || agent.status === 'stopping' || agent.background.length) return 'table';
  return 'hearth';
}

// La bulle autorise seulement ce qu'elle montre en entier : une commande Bash courte, sur une ligne,
// sans caractère qui se confond avec un autre, et sans réglage caché qui changerait son effet.
const PLAIN = /^[\x20-\x7e\u00a1-\u00ac\u00ae-\u00ff\u0152\u0153\u20ac]{1,90}$/;
const fullyShown = ({ toolName, toolInput }) => toolName === 'Bash' && PLAIN.test(toolInput?.command ?? '')
  && Object.keys(toolInput).every((key) => ['command', 'description', 'timeout'].includes(key));

export function bubbleFor(agent) {
  const request = agent.requests[0];
  if (request?.kind === 'permission') {
    const allow = fullyShown(request);
    const what = allow ? t('quote', request.toolInput.command) : request.toolName;
    // La commande part à part : affichée telle quelle, espaces compris.
    return { text: t('request.allowTool', what), ...(allow && { command: request.toolInput.command }), allow, refuse: true, open: t('common.view') };
  }
  const plain = (text, open) => ({ text, allow: false, refuse: false, open });
  if (request?.kind === 'question') return plain(request.toolInput.questions[0]?.question ?? t('bubble.question'), t('common.reply'));
  if (request) return plain(t('bubble.yourTurn'), t('common.reply'));
  return agent.status === 'waiting' ? plain(t('bubble.waiting'), t('common.view')) : null;
}

// Trois robots tiennent à côté du héros ; les autres sont comptés.
export function robotsOf(agent) {
  const helpers = agent.helpers ?? [];
  return { stages: helpers.slice(0, 3).map((helper) => helperStage(helper.actions)), more: Math.max(0, helpers.length - 3) };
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

// Un clic juste après l'arrivée d'une demande viserait peut-être une autre commande.
const ARM_MS = 500;

export function createTavern({ box, el, button, spriteOptions, open, decide }) {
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
  // Les trophées d'arène, au mur : un par lieu gagné, dans l'ordre des lieux.
  const trophies = ARENAS.map((arena, cell) => {
    const canvas = el('canvas', room, '', 'arena-trophy');
    canvas.width = canvas.height = 256;
    bind(canvas, () => t('tavern.trophy', arena.name), 'title');
    canvas.style.left = `${29 + cell * 14}%`;
    canvas.hidden = true;
    return { id: arena.id, cell, canvas };
  });
  const wall = new Image();
  wall.src = 'trophies.webp';
  const hang = () => {
    if (!wall.complete || !wall.naturalWidth) return;
    for (const { cell, canvas } of trophies) canvas.getContext('2d').drawImage(wall, cell * 256, 0, 256, 256, 0, 0, 256, 256);
  };
  wall.addEventListener('load', hang);

  const bubble = el('div', room, '', 'bubble');
  bubble.hidden = true;
  const words = el('p', bubble);
  const command = el('code', bubble);
  const actions = el('div', bubble, '', 'choices');
  let asked = null; // { id de l'agent, id de la demande }
  let armedAt = 0;
  const choose = (type) => () => {
    if (!asked?.request || Date.now() < armedAt) return;
    decide(asked.request, { type });
  };
  const allow = bind(button(actions, '', 'allow', choose('allow')), () => t('request.allow'));
  const refuse = bind(button(actions, '', 'deny', choose('deny')), () => t('request.deny'));
  const more = button(actions, '', '', () => asked && open(asked.agent));

  // Une seule bulle à la fois, pour la première demande : les autres héros gardent leur signe.
  function showBubble(agents, spots) {
    const index = agents.findIndex((agent) => agent.requests.length);
    const found = index >= 0 ? index : agents.findIndex((agent) => agent.status === 'waiting');
    const content = found >= 0 ? bubbleFor(agents[found]) : null;
    bubble.hidden = !content;
    if (!content) return void (asked = null);
    const agent = agents[found];
    const request = agent.requests[0]?.id ?? null;
    if (asked?.agent !== agent.id || asked.request !== request) armedAt = Date.now() + ARM_MS;
    asked = { agent: agent.id, request };
    words.textContent = `${visible(agent.name)}${t('punct.colon')}${content.command ? t('bubble.allow') : visible(content.text)}`;
    command.hidden = !content.command;
    command.textContent = content.command ?? '';
    allow.hidden = !content.allow;
    refuse.hidden = !content.refuse;
    more.textContent = content.open;
    // Au-dessus de la première rangée, quel que soit le héros : la bulle ne cache personne.
    const left = Math.min(46, Math.max(2, spots[found].x - 26));
    bubble.style.left = `${left}%`;
    bubble.style.setProperty('--tail', `${spots[found].x - left}`);
  }

  const guest = (id) => {
    if (!guests.has(id)) {
      const node = button(room, '', 'guest', () => open(id));
      const canvas = el('canvas', node);
      canvas.width = canvas.height = 256;
      const foe = el('i', node, '', 'foe');
      foe.hidden = true;
      const life = el('b', foe);
      const monster = el('canvas', foe);
      monster.width = monster.height = 192;
      const bag = el('canvas', node, '', 'bag');
      bag.width = bag.height = 160;
      drawItem(bag, 'bag');
      guests.set(id, { wear: createGearLayer(node), node, canvas, name: el('span', node), team: el('i', node, '', 'robots'), robots: [], signature: '', foe, life, monster, bag, fight: null });
    }
    return guests.get(id);
  };
  // Les robots ne sont reconstruits que si l'équipe change.
  function setTeam(place, agent) {
    const { stages, more: others } = robotsOf(agent);
    const signature = `${stages.join()}+${others}`;
    if (signature === place.signature) return;
    place.signature = signature;
    place.team.replaceChildren();
    place.robots = stages.map((stage) => {
      const canvas = el('canvas', place.team);
      canvas.width = canvas.height = 256;
      return { canvas, stage };
    });
    if (others) el('b', place.team, `+${others}`);
  }
  // Restaure une animation même si la précédente n'est pas finie.
  const replay = (node, className) => {
    node.classList.remove('hit', 'fallen');
    void node.offsetWidth;
    node.classList.add(className);
  };
  // Le boss tremble à chaque coup porté, et s'écroule quand la quête est gagnée.
  function setFoe(seat, agent, frame) {
    const boss = bossFor(agent, Date.now());
    const quest = agent.quests?.at(-1);
    if (boss) {
      const hit = seat.fight && quest.actions > seat.fight.actions;
      seat.fight = { kind: boss.kind, actions: quest.actions };
      seat.foe.hidden = false;
      seat.foe.title = `${boss.name}, ${boss.hp} %`;
      seat.life.style.setProperty('--hp', `${boss.hp}%`);
      drawBoss(seat.monster, boss.kind, frame);
      if (hit) replay(seat.foe, 'hit');
      else seat.foe.classList.remove('fallen');
    } else if (seat.fight) {
      seat.fight = null;
      if (quest?.done) {
        seat.life.style.setProperty('--hp', '0%');
        replay(seat.foe, 'fallen');
      } else seat.foe.hidden = true;
    }
  }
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
      const seat = guests.get(agent.id);
      const { canvas, robots } = seat;
      setFoe(seat, agent, frame);
      drawSprite(canvas, agent.status, frame, { ...spriteOptions(agent), ...(agent.status === 'idle' && { mood: null }) });
      for (const robot of robots) drawSprite(robot.canvas, 'working', frame, { tool: 'subagent', stage: robot.stage, mood: null });
    }
  };

  return {
    render(agents, frame, visibleRoom, cleared = []) {
      for (const { id, canvas } of trophies) canvas.hidden = !cleared.includes(id);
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
        const seat = guest(agent.id);
        const { node, name } = seat;
        setTeam(seat, agent);
        seat.wear(agent.gear);
        seat.bag.hidden = !hasNewLoot(agent);
        const { x, y, room: width } = spots[index];
        // La position se règle sans déplacer le nœud : un clic en cours n'est pas perdu.
        node.style.left = `${x}%`;
        node.style.top = `${y}%`;
        // Le nom se mesure au bouton, large de 16 % de la salle.
        name.style.maxWidth = `calc(${(width / 16) * 100}% - 2px)`;
        node.dataset.status = agent.status;
        node.style.setProperty('--status', STATUSES[agent.status].color);
        node.title = `${visible(agent.name)}${agent.titleId ? `, ${t(`arena.${agent.titleId}.title`)}` : ''}${t('punct.colon')}${STATUSES[agent.status].label}`;
        name.textContent = visible(agent.name);
        // Sous le nom, et non en infobulle : un téléphone n'en a pas.
        if (agent.titleId) el('small', name, t(`arena.${agent.titleId}.title`), 'honor');
      });
      showBubble(agents, spots);
      draw(frame);
    },
    animate(frame) {
      if (!box.hidden) draw(frame);
    },
  };
}
