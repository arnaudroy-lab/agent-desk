// La carte du monde : chaque projet est une terre, qui grandit avec les quêtes qu'on y réussit.
import { drawSprite } from './sprite.js';
import { landBoss, drawBoss } from './boss.js';
import { bind, getLang, t } from './i18n/index.js';
import { visible } from './text.js';
import { ARENAS, isOpen, stars } from './arenas.js';
import { REGIONS, LAND_REGIONS, SITES, regionById, neighbor } from './regions.js';
import { swipeStep, createWheelPager, createClickGuard } from './swipe.js';
import { drawReward } from './feats.js';

// Les huit clairières, aux mêmes places dans chaque région libre, en pourcentages.
// Une terre garde sa place tant que les précédentes restent affichées.
export const SPOTS = [[23, 23], [64, 19], [43, 43], [79, 48], [20, 56], [56, 66], [81, 76], [30, 79]].map(([x, y]) => ({ x, y }));
// Les places de chaque région libre : là où un lieu tient le milieu, une terre de moins.
const SLOTS = LAND_REGIONS.flatMap((region) => SPOTS.filter((spot) => !(regionById(region).site && spot === SPOTS[2])).map((spot) => ({ region, spot })));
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
  const kept = new Set([...all].sort((a, b) => Number(Boolean(b.heroes.length)) - Number(Boolean(a.heroes.length)) || b.quests - a.quests).slice(0, SLOTS.length));
  const shown = all.filter((land) => kept.has(land))
    .map((land, index) => ({ ...land, ...SLOTS[index] }));
  return { shown, hidden: all.length - shown.length };
}

// lands.webp : campement, village, château ; places.webp : les quatre lieux de duel. Cases carrées.
const LAND_CELL = 320;
const PICTURES = { camp: 0, village: 1, castle: 2 };
const sheets = new Map();
function paint(canvas, file, cell) {
  if (!sheets.has(file)) sheets.set(file, Object.assign(new Image(), { src: file }));
  const sheet = sheets.get(file);
  const draw = () => canvas.getContext('2d').drawImage(sheet, cell * LAND_CELL, 0, LAND_CELL, LAND_CELL, 0, 0, canvas.width, canvas.height);
  if (sheet.complete && sheet.naturalWidth) draw();
  else sheet.addEventListener('load', draw, { once: true });
}

export function createWorld({ box, el, button, post, spriteOptions, open, cleared, fight, visit, busy = () => false, sound = { play() {} } }) {
  // Ouvert si l'un des héros présents peut y entrer.
  const present = () => agents.filter((agent) => agent.status !== 'ended');
  const opened = (arena) => isOpen(arena.id, cleared(), Math.max(1, ...present().map((agent) => agent.pet?.level ?? 1)));
  const playable = (arena) => opened(arena) && present().length > 0;
  let lands = [];
  let agents = [];
  let showing = false;
  let heroes = [];
  let lairs = []; // les terres affichées, avec la place réservée à leur monstre
  let shownLands = [];
  let signature = '';
  let ticks = 0;

  const launch = button(box, '', 'map-open', () => show(true));
  bind(launch, () => `🗺 ${t('world.map')}`);
  const map = el('div', box, '', 'world');
  map.hidden = true;
  let here = 'village'; // la dernière région vue, tant que la page reste ouverte
  // Les lieux de duel, au milieu de leur région.
  const duels = ARENAS.map((arena, cell) => {
    const node = button(map, '', 'arena', () => {
      if (!playable(arena)) return;
      sound.play('door');
      show(false);
      fight(arena.id);
    });
    const canvas = el('canvas', node);
    canvas.width = canvas.height = LAND_CELL;
    paint(canvas, 'places.webp', cell);
    bind(el('strong', node), () => arena.name);
    const info = el('span', node);
    return { arena, node, info };
  });
  // Les lieux des régions libres, sur la clairière du milieu.
  const sites = SITES.map((site, cell) => {
    const node = button(map, '', 'site', () => {
      sound.play('door');
      // La boutique prend la place de la carte ; les autres s'ouvrent par-dessus.
      if (site.id === 'merchant') show(false);
      visit(site.id);
    });
    node.style.left = `${SPOTS[2].x}%`;
    node.style.top = `${SPOTS[2].y}%`;
    const canvas = el('canvas', node);
    canvas.width = canvas.height = LAND_CELL;
    paint(canvas, 'sites.webp', cell);
    bind(el('strong', node), () => site.name);
    return { site, node };
  });
  const places = el('div', map);
  // Le titan de la semaine menace tout le royaume : il se voit depuis chaque région.
  const titan = button(map, '', 'titan-sign', () => {
    sound.play('door');
    visit('hall');
  });
  titan.hidden = true;
  drawReward(el('canvas', titan), 0);
  const titanText = el('span', titan);
  const titanGauge = el('progress', titan);
  function raid({ hp, dealt, slain }) {
    titan.hidden = false;
    titan.classList.toggle('slain', slain);
    bind(titanText, () => (slain ? t('titan.slain') : `Titan ${hp - dealt}/${hp}`));
    titanGauge.max = hp;
    titanGauge.value = hp - dealt;
    bind(titan, () => (slain ? t('titan.slainLabel') : t('titan.healthLabel', hp - dealt, hp)), 'aria-label');
  }
  // Ce qui change au fil des victoires : le dessin, lui, reste.
  function signs() {
    for (const { arena, node, info } of duels) {
      const unlocked = opened(arena);
      node.classList.toggle('locked', !unlocked);
      node.disabled = !playable(arena);
      const text = unlocked ? `${stars(arena)} ${cleared().includes(arena.id) ? '✓' : '⚔'}` : t('world.locked', arena.unlock);
      info.textContent = text;
      node.setAttribute('aria-label', `${arena.name}, ${text}`);
    }
  }
  // Les flèches du bord, les points et la croix, cette dernière sous la carte.
  const ARROWS = [['west', -1, 0, '◀'], ['east', 1, 0, '▶'], ['north', 0, -1, '▲'], ['south', 0, 1, '▼']];
  const arrows = ARROWS.map(([side, dx, dy, glyph]) => ({ dx, dy, node: button(map, glyph, `arrow ${side}`, () => travel(dx, dy)) }));
  const foot = el('div', box, '', 'world-foot');
  foot.hidden = true;
  const dots = el('div', foot, '', 'minimap');
  const points = REGIONS.map((region) => {
    const node = button(dots, region.arena ? '⚔' : '', '', () => go(region.id));
    bind(node, () => region.name, 'title');
    return { region, node };
  });
  const title = el('strong', foot);
  bind(button(foot, '✕', 'map-close', () => show(false)), () => t('common.backToTavern'), 'aria-label');

  function go(id) {
    if (id === here) return;
    const from = regionById(here);
    const to = regionById(id);
    here = id;
    update();
    // La région arrive du côté d'où l'on vient.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.animate?.([{ translate: `${Math.sign(to.col - from.col) * 40}px ${Math.sign(to.row - from.row) * 40}px`, opacity: 0.3 }, { translate: '0', opacity: 1 }], { duration: still ? 1 : 180, easing: 'ease-out' });
  }
  const travel = (dx, dy) => go(neighbor(here, dx, dy));

  // Glisser change de région, dans les deux sens, sans ouvrir ce qui était sous le doigt.
  let pressed = null;
  const clickGuard = createClickGuard();
  map.addEventListener('pointerdown', (event) => {
    pressed = { x: event.clientX, y: event.clientY };
    clickGuard.swipe(0);
  });
  addEventListener('pointerup', (event) => {
    if (!pressed) return;
    const dx = event.clientX - pressed.x;
    const dy = event.clientY - pressed.y;
    pressed = null;
    const across = swipeStep(dx, dy);
    const down = swipeStep(dy, dx);
    clickGuard.swipe(across || down);
    if (across || down) travel(across, down);
  });
  addEventListener('pointercancel', () => (pressed = null));
  map.addEventListener('click', (event) => {
    if (!clickGuard.swallows(event)) return;
    event.stopPropagation();
    event.preventDefault();
  }, true);
  // Un seul verrou pour les deux sens : un geste qui tourne en route ne saute qu'une région.
  const wheel = createWheelPager();
  map.addEventListener('wheel', (event) => {
    if (event.ctrlKey) return; // pincer pour zoomer
    event.preventDefault();
    const across = Math.abs(event.deltaX) > Math.abs(event.deltaY);
    const step = wheel(across ? event.deltaX : event.deltaY, 0);
    if (step) travel(across ? step : 0, across ? 0 : step);
  }, { passive: false });
  addEventListener('keydown', (event) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    // Une fiche ou un tiroir par-dessus la carte garde les flèches ; avec Cmd ou Ctrl, elles sont au navigateur.
    if (!way || !showing || box.hidden || busy() || event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.('input, textarea, select')) return;
    event.preventDefault();
    travel(...way);
  });

  async function load() {
    const answer = await post('/api/world', {});
    if (answer.ok) lands = answer.lands;
    if (showing) update();
    const feats = await post('/api/feats', {});
    if (feats.ok) raid(feats.raid);
  }

  function show(on) {
    showing = on;
    map.hidden = foot.hidden = !on;
    box.classList.toggle('mapping', on);
    if (!on) return;
    update();
    load();
  }

  function update() {
    signs();
    const { shown, hidden } = regions(lands, agents);
    const region = regionById(here);
    map.style.backgroundImage = `url(${region.background})`;
    // Dit sous la carte : posé dessus, le compte recouvrait une terre.
    title.textContent = hidden ? `${region.name} · ${t('world.hidden', hidden)}` : region.name;
    for (const { arena, node } of duels) node.hidden = arena.id !== region.arena;
    for (const { site, node } of sites) node.hidden = site.id !== region.site;
    const focused = arrows.find(({ node }) => node === document.activeElement);
    for (const { dx, dy, node } of arrows) {
      const next = neighbor(here, dx, dy);
      node.hidden = next === here;
      node.title = regionById(next).name;
      node.setAttribute('aria-label', t('world.goTo', node.title));
    }
    // Au bord du monde la flèche s'efface : le clavier passe à la croix plutôt que de se perdre.
    if (focused?.node.hidden) foot.querySelector('.map-close').focus();
    for (const point of points) {
      const inhabited = shown.some((land) => land.region === point.region.id && land.heroes.some((hero) => ['working', 'waiting', 'stopping'].includes(hero.status)));
      point.node.classList.toggle('busy', inhabited);
      point.node.setAttribute('aria-current', String(point.region.id === here));
      point.label = `${point.region.name}${inhabited ? `, ${t('world.inhabited')}` : ''}`;
      point.node.setAttribute('aria-label', point.label);
    }
    shownLands = shown;
    const lying = shown.filter((land) => land.region === here);
    // Reconstruit seulement quand la carte change : un clic en cours n'est pas perdu.
    const next = getLang() + here + JSON.stringify(lying.map((land) => [land.name, land.quests, land.heroes.map((hero) => [hero.id, hero.status, hero.pet?.stage])]));
    if (next === signature) return hunt();
    signature = next;
    heroes = [];
    lairs = [];
    places.replaceChildren(...lying.map((land) => {
      const node = el('div', null, '', 'land');
      node.style.left = `${land.spot.x}%`;
      node.style.top = `${land.spot.y}%`;
      const tier = tierOf(land.quests);
      const icon = el('canvas', node);
      icon.width = icon.height = LAND_CELL;
      paint(icon, 'lands.webp', PICTURES[tier]);
      el('strong', node, visible(land.name));
      el('span', node, `${t(`tier.${tier}`)} · ${land.quests}`);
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
      const lair = button(node, '', 'lair', () => open(lair.dataset.agent));
      const foe = el('canvas', lair);
      foe.width = foe.height = 160;
      const life = el('progress', lair);
      life.max = 100;
      const alarm = el('b', lair, '!');
      lairs.push({ name: land.name, node: lair, canvas: foe, life, alarm, kind: null });
      return node;
    }));
    hunt();
    draw(0);
  }

  // Les monstres changent avec le temps : ils sont mis à jour sur place, sans reconstruire la carte.
  function hunt() {
    const now = Date.now();
    for (const lair of lairs) {
      const boss = landBoss(shownLands.find((land) => land.name === lair.name)?.heroes ?? [], now);
      lair.node.hidden = !boss;
      lair.kind = boss?.kind ?? null;
      if (!boss) continue;
      lair.node.dataset.agent = boss.agentId;
      lair.life.value = boss.hp;
      lair.alarm.hidden = !boss.stuck;
      lair.node.title = `${boss.name}${boss.stuck ? ` · ${t('world.stuck')}` : ''}`;
      lair.node.setAttribute('aria-label', `${lair.node.title}, ${visible(lair.name)}`);
      drawBoss(lair.canvas, boss.kind, 0);
    }
    for (const point of points) {
      const haunted = shownLands.some((land) => land.region === point.region.id && landBoss(land.heroes, now));
      point.node.classList.toggle('haunted', haunted);
      // Dit aussi aux lecteurs d'écran : la couleur seule ne suffit pas.
      // Le libellé de base est gardé à part : le retrouver dans le texte affiché dépendrait de la langue.
      const label = point.label;
      point.node.setAttribute('aria-label', haunted ? `${label}, ${t('world.haunted')}` : label);
    }
  }

  function draw(frame) {
    for (const { canvas, agent } of heroes) drawSprite(canvas, agent.status, frame, { ...spriteOptions(agent), mood: null });
    for (const { canvas, kind } of lairs) if (kind) drawBoss(canvas, kind, frame);
  }

  return {
    open: () => show(true),
    get opened() {
      return showing;
    },
    render(list) {
      agents = list;
      if (showing) update();
    },
    animate(frame) {
      if (!showing || box.hidden) return;
      // Une quête devient un boss sans qu'aucun message n'arrive : il suffit qu'elle dure.
      if (ticks % 20 === 0) hunt();
      draw(frame);
      // Une quête finie vient d'être enregistrée : la carte la rattrape sans qu'on la rouvre.
      if (++ticks % 40 === 0) load();
    },
  };
}
