// La carte du monde : chaque projet est une terre, qui grandit avec les quêtes qu'on y réussit.
import { drawSprite } from './sprite.js';
import { visible } from './text.js';

// Les clairières de map.webp, en pourcentages. Une terre garde sa place tant que les précédentes restent affichées.
export const SPOTS = [[23, 23], [64, 19], [43, 43], [79, 48], [20, 56], [56, 66], [81, 76], [30, 79]].map(([x, y]) => ({ x, y }));
const TIERS = { camp: 'campement', village: 'village', castle: 'château' };
export const tierOf = (quests) => (quests >= 25 ? 'castle' : quests >= 5 ? 'village' : 'camp');

const projectOf = (agent) => agent.cwd.split('/').filter(Boolean).pop() ?? agent.name;

export function regions(lands, agents) {
  const present = agents.filter((agent) => agent.status !== 'ended');
  const all = lands.map((land) => ({ ...land, heroes: present.filter((agent) => projectOf(agent) === land.name) }));
  // Un projet où l'on travaille sans avoir encore rien fini est déjà un campement.
  for (const agent of present) {
    const name = projectOf(agent);
    if (!all.some((land) => land.name === name)) all.push({ name, quests: 0, heroes: present.filter((other) => projectOf(other) === name) });
  }
  // Faute de place : les terres habitées d'abord, puis les plus développées.
  const kept = new Set([...all].sort((a, b) => Number(Boolean(b.heroes.length)) - Number(Boolean(a.heroes.length)) || b.quests - a.quests).slice(0, SPOTS.length));
  const shown = all.filter((land) => kept.has(land)).map((land, index) => ({ ...land, spot: SPOTS[index] }));
  return { shown, hidden: all.length - shown.length };
}

// lands.webp : campement, village, château, en trois cases carrées.
const LAND_CELL = 320;
const PICTURES = { camp: 0, village: 1, castle: 2 };
let sheet;
function paint(canvas, tier) {
  sheet ??= Object.assign(new Image(), { src: 'lands.webp' });
  const draw = () => canvas.getContext('2d').drawImage(sheet, PICTURES[tier] * LAND_CELL, 0, LAND_CELL, LAND_CELL, 0, 0, canvas.width, canvas.height);
  if (sheet.complete && sheet.naturalWidth) draw();
  else sheet.addEventListener('load', draw, { once: true });
}

export function createWorld({ box, el, button, post, spriteOptions, open }) {
  let lands = [];
  let agents = [];
  let showing = false;
  let heroes = [];
  let signature = '';
  let ticks = 0;

  const launch = button(box, '🗺 Carte', 'map-open', () => show(true));
  const map = el('div', box, '', 'world');
  map.hidden = true;
  const places = el('div', map);
  const extra = el('p', map, '', 'extra');
  button(map, '✕', 'map-close', () => show(false)).setAttribute('aria-label', 'Revenir à la taverne');

  async function load() {
    const answer = await post('/api/world', {});
    if (answer.ok) lands = answer.lands;
    if (showing) update();
  }

  function show(on) {
    showing = on;
    map.hidden = !on;
    box.classList.toggle('mapping', on);
    if (!on) return;
    update();
    load();
  }

  function update() {
    const { shown, hidden } = regions(lands, agents);
    extra.textContent = hidden ? `+ ${hidden} terre${hidden > 1 ? 's' : ''} hors de la carte` : '';
    // Reconstruit seulement quand la carte change : un clic en cours n'est pas perdu.
    const next = JSON.stringify(shown.map((land) => [land.name, land.quests, land.heroes.map((hero) => [hero.id, hero.status, hero.pet?.stage])]));
    if (next === signature) return;
    signature = next;
    heroes = [];
    places.replaceChildren(...shown.map((land) => {
      const node = el('div', null, '', 'land');
      node.style.left = `${land.spot.x}%`;
      node.style.top = `${land.spot.y}%`;
      const tier = tierOf(land.quests);
      const icon = el('canvas', node);
      icon.width = icon.height = LAND_CELL;
      paint(icon, tier);
      el('strong', node, visible(land.name));
      el('span', node, `${TIERS[tier]} · ${land.quests}`);
      const party = el('div', node, '', 'party');
      for (const agent of land.heroes.slice(0, 3)) {
        const hero = button(party, '', '', () => open(agent.id));
        hero.title = visible(agent.name);
        hero.setAttribute('aria-label', visible(agent.name));
        const canvas = el('canvas', hero);
        canvas.width = canvas.height = 128;
        heroes.push({ canvas, agent });
      }
      if (land.heroes.length > 3) el('b', party, `+${land.heroes.length - 3}`);
      return node;
    }));
    draw(0);
  }

  function draw(frame) {
    for (const { canvas, agent } of heroes) drawSprite(canvas, agent.status, frame, { ...spriteOptions(agent), mood: null });
  }

  return {
    render(list) {
      agents = list;
      if (showing) update();
    },
    animate(frame) {
      if (!showing || box.hidden) return;
      draw(frame);
      // Une quête finie vient d'être enregistrée : la carte la rattrape sans qu'on la rouvre.
      if (++ticks % 40 === 0) load();
    },
  };
}
