import { drawSprite, badgeColor, STATUSES, MOODS, STARS, STAGES, TOOL_LABELS } from './sprite.js';
import { bind, formatNumber, formatTime, getLang, relabel, setLang, t } from './i18n/index.js';
import { DEFAULT_LEVELS, LEVEL_TOOLS, checkLevels, stageName, storedStageName, threshold } from './levels.js';
import { createTeamView, memberRow } from './team.js';
import { cells, pageCount, gridPages, needsYou, waitingPages } from './grid.js';
import { swipeStep, createWheelPager, createClickGuard } from './swipe.js';
import { createPairing, createPhonePane, createStreamGuard, createReloader } from './phone.js';
import { createNewAgent, newAgentSlot, resumeCommand } from './new-agent.js';
import { visible } from './text.js';
import { SKILLS, TROPHIES, classOf, questTitle, skillScore, trophiesFor } from './saga.js';
import { createLevelWatch, partyStage, createPartyBell } from './celebrate.js';
import { createAlertWatch } from './alerts.js';
import { createShop } from './shop-view.js';
import { createTavern } from './tavern.js';
import { createDuel } from './duel.js';
import { createWorld } from './world.js';
import { bossFor, drawBoss } from './boss.js';
import { unsentWins } from './arenas.js';
import { bagOf, drawItem, lootLabel } from './loot.js';
import { valueOf } from './shop.js';
import { GEAR, SLOTS, SLOT_NAMES, createGearLayer, drawGear, projectOf } from './gear.js';
import { createChronicle } from './chronicle.js';
import { createPantheon } from './pantheon.js';
import { createSound } from './sound.js';
import { createSoundPane } from './sound-pane.js';

// Avant la première trame du desk (et à l'association d'un téléphone), seul le navigateur dit la langue.
setLang(navigator.language?.startsWith('fr') ? 'fr' : 'en');
document.documentElement.lang = getLang();
for (const [marker, attribute] of [['i18n', null], ['i18nTitle', 'title'], ['i18nAriaLabel', 'aria-label']]) {
  for (const node of document.querySelectorAll('*')) {
    if (node.dataset[marker]) bind(node, () => t(node.dataset[marker]), attribute);
  }
}

const tilesBox = document.getElementById('tiles');
const pagesBox = document.getElementById('pages');
const panel = document.getElementById('panel');
const banner = document.getElementById('banner');
const empty = document.getElementById('empty');
const holdSelect = document.getElementById('hold');
const viewButtons = { all: document.getElementById('view-all'), need: document.getElementById('view-need') };
const tiles = new Map(); // id de session → éléments de la tuile
const requestNodes = new Map(); // id de demande → formulaire, gardé pour ne pas perdre la saisie
let agents = [];
let owned = []; // les objets achetés, tels que le desk les annonce
let cleared = []; // les lieux de duel déjà gagnés
const won = new Map(); // « lieu / héros » gagnés ici, gardés tant que le desk ne les a pas reçus
let view = 'all';
// La taverne remplace la grille sans toucher au filtre ni à la page.
let inTavern = false;
let page = 0;
let selected = null;
// Agent qu'on vient de lancer : sa fiche s'ouvre dès qu'il apparaît.
let wanted = null;
// Un barème par outil ; le desk envoie les valeurs réglées.
let levels = Object.fromEntries(Object.keys(LEVEL_TOOLS).map((tool) => [tool, DEFAULT_LEVELS]));
let frame = 0;
// Les héros qui viennent de monter de niveau : id → détails de la fête.
const watchLevels = createLevelWatch();
let parties = new Map();
const partyBell = createPartyBell();
const newAlerts = createAlertWatch();
// Un clic sur « Autoriser » juste après un changement de contenu viserait peut-être une autre commande.
let armedAt = 0;
const ARM_DELAY_MS = 500;
const arm = () => (armedAt = Date.now() + ARM_DELAY_MS);

// Le lien porte un code à usage unique ; on l'ôte de l'adresse puis on l'échange contre le jeton.
const hash = new URLSearchParams(location.hash.slice(1));
const code = hash.get('code');
// Code d'association lu dans le QR code par le téléphone.
const pair = hash.get('pair');
if (code || pair) history.replaceState(null, '', location.pathname);
addEventListener('hashchange', () => location.reload());

// En mémoire seulement : le stockage du navigateur est écrit sur disque, où un agent pourrait le lire.
let token = '';
// Depuis le téléphone : pas de jeton dans la page, un cookie que le script ne peut pas lire.
let remote = false;
const reloadRemote = createReloader({ storage: sessionStorage, reload: () => location.reload() });

// Tout texte venant d'un agent passe par textContent : jamais interprété comme du HTML.
function el(tag, parent, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = visible(text);
  if (className) node.className = className;
  parent?.append(node);
  return node;
}

async function post(path, body) {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-desk-token': token },
      body: JSON.stringify(body),
      // Le desk ne redirige jamais : une redirection vient d'Access, dont la session a expiré.
      redirect: 'manual',
    });
    if (remote && res.type === 'opaqueredirect') reloadRemote();
    if (res.status === 401) {
      banner.hidden = false;
      // Téléphone retiré : recharger ramène à la saisie du code.
      if (remote) reloadRemote();
    }
    return res.ok ? await res.json() : { ok: false };
  } catch {
    banner.hidden = false;
    return { ok: false };
  }
}

function button(parent, label, className, action) {
  const node = el('button', parent, label, className);
  node.onclick = action;
  return node;
}

function requestView(request) {
  const box = el('section', null, '', 'request');
  const controls = [];
  const error = el('p', null, '', 'error');
  // Les boutons forment une rangée à part, qui reste en vue même sur une longue demande.
  const row = el('div', null, '', 'answer');

  async function decide(decision) {
    controls.forEach((c) => (c.disabled = true));
    const { ok } = await post('/api/decide', { id: request.id, decision });
    if (ok) return;
    controls.forEach((c) => (c.disabled = false));
    error.textContent = t('request.notTaken');
  }

  const passButton = () => controls.push(button(row, t('request.answerIn', appOf(agents.find((a) => a.requests.some((r) => r.id === request.id)))), '', () => decide({ type: 'pass' })));

  // Fin de tour retenue : la réponse se tape dans le champ du bas, ici on peut seulement le libérer.
  if (request.kind === 'reply') {
    const until = formatTime(request.expiresAt);
    el('strong', box, t('request.heldUntil', until));
    if (request.question) {
      // La question est montrée avec les boutons : on ne répond pas à ce qu'on n'a pas lu.
      el('p', box, request.question);
      const answer = async (text) => {
        if (Date.now() < armedAt) return;
        controls.forEach((c) => (c.disabled = true));
        const sessionId = agents.find((a) => a.requests.some((r) => r.id === request.id))?.id;
        const { ok } = await post('/api/message', { sessionId, text });
        if (ok) return;
        controls.forEach((c) => (c.disabled = false));
        error.textContent = t('request.answerNotSent');
      };
      for (const word of [t('request.yes'), t('request.no')]) controls.push(button(row, word, '', () => answer(word)));
    }
    controls.push(button(row, t('request.stopNow'), '', () => decide({ type: 'pass' })));
    box.append(error, row);
    return box;
  }

  if (request.kind === 'permission') {
    el('strong', box, t('request.allowTool', request.toolName));
    if (request.helper) el('p', box, t('request.fromHelper', request.helper), 'muted');
    const main = request.toolInput.command ?? request.toolInput.file_path;
    if (main) el('pre', box, String(main));
    // L'entrée complète reste visible : rien n'est autorisé sans pouvoir être lu.
    el('pre', box, JSON.stringify(request.toolInput, null, 2));
    controls.push(button(row, t('request.allow'), 'allow', () => {
      if (Date.now() >= armedAt) decide({ type: 'allow' });
    }));
    controls.push(button(row, t('request.deny'), 'deny', () => decide({ type: 'deny' })));
  } else {
    const readers = request.toolInput.questions.map((q, index) => {
      const fieldset = el('fieldset', box);
      el('legend', fieldset, q.question);
      const inputs = q.options.map((option) => {
        const label = el('label', fieldset);
        const input = document.createElement('input');
        input.type = q.multiSelect ? 'checkbox' : 'radio';
        input.name = `q-${request.id}-${index}`;
        input.value = option.label;
        label.append(input, ` ${option.label}`);
        if (option.description) el('small', label, option.description);
        return input;
      });
      const free = el('input', fieldset);
      free.type = 'text';
      free.placeholder = t('request.other');
      return () => {
        const picked = inputs.filter((i) => i.checked).map((i) => i.value);
        const other = free.value.trim();
        // Choix unique : le texte libre remplace l'option cochée.
        const values = q.multiSelect ? [...picked, ...(other ? [other] : [])] : [other || picked[0]].filter(Boolean);
        return [q.question, values.join(', ')];
      };
    });
    controls.push(button(row, t('common.send'), 'allow', () => {
      const entries = readers.map((read) => read());
      if (entries.some(([, value]) => !value)) return void (error.textContent = t('request.answerAll'));
      decide({ type: 'answer', answers: Object.fromEntries(entries) });
    }));
  }
  // Sans terminal, « répondre dans Claude » n'existe pas : ne rien répondre vaut refus.
  if (agents.find((a) => a.requests.some((r) => r.id === request.id))?.launched) el('p', box, t('request.expires'), 'muted');
  else passButton();
  box.append(error, row);
  return box;
}

const stageOf = (agent) => agent.pet?.stage ?? 'curious';
const spriteOptions = (agent) => {
  const party = parties.get(agent.id);
  return { stage: partyStage(party, stageOf(agent)), mood: agent.mood, tool: agent.tool, sparks: Boolean(party) };
};
// Dans quel outil répondre ; Claude est le cas courant.
const appOf = (agent) => TOOL_LABELS[agent?.tool] ?? 'Claude';
const levelLabel = (agent) => t('level.short', agent.pet?.level ?? 1);
const gradeLabel = (agent) => {
  const name = (levels[agent.tool] ?? levels.claude).stages[STAGES.indexOf(stageOf(agent))]?.name;
  return `${stageName(name, stageOf(agent))} ${'★'.repeat(STARS[stageOf(agent)])}`;
};
const thousands = (n) => `${formatNumber(n / 1000, { maximumFractionDigits: 1 })} k`;
const activityLabel = (agent) => {
  if (agent.stuck) return t('agent.silent');
  const mood = agent.status === 'working' || (agent.status === 'idle' && agent.mood === 'done') ? MOODS[agent.mood] : null;
  return mood ?? STATUSES[agent.status].label;
};

function tileView(id) {
  const root = el('button', null, '', 'tile');
  const face = el('span', root, '', 'face');
  const aura = el('span', face, '', 'aura');
  const canvas = el('canvas', aura);
  canvas.width = canvas.height = 256;
  const name = el('span', face, '', 'name');
  const meta = el('span', face, '', 'meta');
  const boss = el('canvas', root, '', 'tile-boss');
  boss.width = boss.height = 192;
  root.onclick = () => {
    chronicle.close();
    selected = selected === id ? null : id;
    closeConfig();
    arm();
    render();
  };
  return { root, aura, canvas, name, meta, boss, agent: null };
}

function updateTile(tile, agent) {
  tile.agent = agent;
  tile.root.dataset.status = agent.status;
  tile.root.dataset.stage = stageOf(agent);
  tile.root.style.setProperty('--project', badgeColor(agent.cwd));
  tile.root.style.setProperty('--context', agent.context ?? 0);
  tile.root.setAttribute('aria-pressed', String(selected === agent.id));
  tile.root.dataset.launched = String(Boolean(agent.launched));
  tile.root.title = `${visible(agent.name)}${t('punct.colon')}${activityLabel(agent)} · ${gradeLabel(agent)}`;
  tile.name.textContent = visible(agent.name);
  // Compteur court : avec le nom de l'outil devant, le libellé complet était coupé sur la tuile.
  const helpers = agent.subagents ? ` · +${agent.subagents}` : '';
  tile.root.dataset.unseen = String(agent.unseen);
  // La place manque sur une tuile : tant qu'une commande tourne, elle remplace le niveau (visible dans la fiche).
  const running = agent.background.length;
  tile.meta.textContent = running ? t('tile.background', running) : `${appOf(agent)} · ${agent.unseen ? t('tile.done') : levelLabel(agent)}${helpers}`;
  tile.root.dataset.background = String(running > 0);
  // Le silence prime sur le niveau et sur l'arrière-plan : c'est ce qui demande un coup d'œil.
  tile.root.dataset.stuck = String(Boolean(agent.stuck));
  if (agent.stuck) tile.meta.textContent = t('tile.silent');
  const party = parties.get(agent.id);
  tile.root.classList.toggle('party', Boolean(party));
  tile.aura.classList.toggle('party', Boolean(party));
  // La nouveauté prend la place du compteur, le temps de la fête.
  if (party) tile.meta.textContent = party.from ? t('party.evolution') : t('party.level', party.level);
  if (running) tile.root.title += ` · ${t('tile.backgroundHint')}`;
  if (agent.launched) tile.root.title += ` · ${t('agent.launchedHere')}`;
  const boss = bossFor(agent, Date.now());
  tile.boss.hidden = !boss;
  if (boss) {
    drawBoss(tile.boss, boss.kind, frame);
    tile.root.title += ` · ${boss.name}, ${boss.hp} %`;
  }
  drawSprite(tile.canvas, agent.status, frame, spriteOptions(agent));
}

// Ne déplacer les nœuds que s'ils changent : déplacer un bouton pendant un clic fait perdre le clic.
function setChildren(box, nodes) {
  if (nodes.length === box.children.length && nodes.every((node, i) => node === box.children[i])) return;
  const focused = document.activeElement;
  box.replaceChildren(...nodes);
  if (focused?.isConnected) focused.focus();
}
const emptyCells = Array.from({ length: 16 }, () => el('div', null, '', 'cell'));
const pageButtons = [];

function renderTiles() {
  const list = view === 'need' ? agents.filter(needsYou) : agents;
  const count = view === 'need' ? 1 : gridPages(agents);
  page = Math.min(page, count - 1);
  // « Tous » garde les places fixes, cases libres comprises ; « Besoin de toi » montre les agents à la suite.
  const slots = view === 'need' ? list : cells(agents, page);
  for (const id of tiles.keys()) if (!agents.some((a) => a.id === id)) tiles.delete(id);
  const add = view === 'need' ? -1 : newAgentSlot(slots);
  const nodes = slots.map((agent, index) => {
    if (!agent) return index === add ? newAgent.tile : emptyCells[index];
    if (!tiles.has(agent.id)) tiles.set(agent.id, tileView(agent.id));
    const tile = tiles.get(agent.id);
    try {
      updateTile(tile, agent);
    } catch (error) {
      console.error('Tuile illisible', agent.id, error);
    }
    return tile.root;
  });
  setChildren(tilesBox, nodes);
  const waiting = waitingPages(agents);
  gridBox.hidden = inTavern;
  pageCountShown = count;
  prevButton.hidden = nextButton.hidden = count < 2;
  prevButton.disabled = page === 0;
  nextButton.disabled = page === count - 1;
  // La salle accueille tout le monde d'un coup : pas de pages à tourner.
  pagesBox.hidden = inTavern || count < 2;
  setChildren(pagesBox, Array.from({ length: count }, (_, i) => {
    if (!pageButtons[i]) {
      pageButtons[i] = button(null, '', '', () => {
        page = i;
        render();
      });
      // Le point ne dit rien à un lecteur d'écran : le numéro reste dans son nom.
      bind(pageButtons[i], () => t('grid.page', i + 1), 'aria-label');
    }
    pageButtons[i].className = waiting.has(i) ? 'waiting' : '';
    pageButtons[i].setAttribute('aria-pressed', String(i === page));
    return pageButtons[i];
  }));
  empty.hidden = inTavern || list.length > 0;
  empty.textContent = view === 'need' ? t('grid.nobody') : t('grid.empty');
}

const gridBox = document.getElementById('grid');
const prevButton = document.getElementById('page-prev');
const nextButton = document.getElementById('page-next');
let pageCountShown = 1;

// La grille arrive du côté du geste.
function turnPage(step) {
  const next = page + step;
  if (!step || view !== 'all' || next < 0 || next >= pageCountShown) return;
  page = next;
  render();
  tilesBox.animate?.([{ transform: `translateX(${step * 40}px)`, opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 180, easing: 'ease-out' });
}
prevButton.onclick = () => turnPage(-1);
nextButton.onclick = () => turnPage(1);

let pressed = null;
const clickGuard = createClickGuard();
gridBox.addEventListener('pointerdown', (event) => {
  pressed = { x: event.clientX, y: event.clientY };
  clickGuard.swipe(0);
});
addEventListener('pointerup', (event) => {
  if (!pressed) return;
  const step = swipeStep(event.clientX - pressed.x, event.clientY - pressed.y);
  pressed = null;
  clickGuard.swipe(step);
  turnPage(step);
});
addEventListener('pointercancel', () => (pressed = null));
// Le clic qui suit un glissement ne doit pas ouvrir la tuile sous le doigt.
gridBox.addEventListener('click', (event) => {
  if (!clickGuard.swallows(event)) return;
  event.stopPropagation();
  event.preventDefault();
}, true);
const wheelPage = createWheelPager();
gridBox.addEventListener('wheel', (event) => {
  if (pageCountShown < 2 || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
  // Sinon le navigateur y verrait un retour en arrière.
  event.preventDefault();
  turnPage(wheelPage(event.deltaX, event.deltaY));
}, { passive: false });

// La fiche est construite une fois par agent puis mise à jour, pour ne pas voler le focus ni la saisie.
let card = null;
const SEGMENTS = 24;
const DETAIL = ['input', 'output', 'cacheRead', 'cacheWrite'];
const tokens = (n) => (n >= 1_000_000 ? `${formatNumber(n / 1_000_000, { maximumFractionDigits: 1 })} M` : n >= 1000 ? thousands(n) : String(n));
const ago = (at) => {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (minutes < 1) return t('ago.now');
  return minutes < 60 ? t('ago.minutes', minutes) : t('ago.hours', Math.round(minutes / 60));
};

function buildCard(id) {
  const root = el('div', null, '', 'card');
  const head = el('div', root, '', 'head');
  const aura = el('div', head, '', 'aura');
  const canvas = el('canvas', aura);
  canvas.width = canvas.height = 256;
  const banner = el('span', aura, '', 'aura-banner');
  banner.hidden = true;
  const wear = createGearLayer(aura);
  const badge = el('span', head, '', 'badge');
  const rank = el('div', head, '', 'rank');
  const level = el('p', rank, '', 'level');
  const progress = el('progress', rank);
  const name = el('h2', head);
  const honor = el('p', head, '', 'honor');
  const project = el('p', head, '', 'project');

  const body = el('div', root, '', 'body');
  const section = (title) => {
    const box = el('section', body);
    const heading = el('h3', box, title);
    return { box, heading };
  };
  const state = section(t('card.state'));
  const status = el('p', state.box, '', 'state');
  const cwd = el('p', state.box, '', 'muted');
  button(state.box, t('card.goto'), 'goto', async () => {
    const result = await post('/api/open', { sessionId: id });
    error.textContent = result.ok ? '' : t('card.gotoFailed', result.error ?? t('common.unknownError'));
  });
  const activity = el('p', state.box, '', 'muted');
  // Agents lancés par le desk : la cause d'un arrêt, puis la reprise dans un terminal.
  const failure = el('pre', state.box, '', 'failure');
  const resume = el('div', state.box, '', 'resume');
  const command = el('code', resume);
  button(resume, t('card.resume'), 'goto', async (event) => {
    const copied = await navigator.clipboard?.writeText(command.textContent).then(() => true, () => false);
    event.target.textContent = copied ? t('card.copied') : t('card.copyManually');
  });
  const helpers = section(t('card.helpers'));
  const helperList = el('ul', helpers.box, '', 'members');
  button(helpers.box, t('card.team'), 'team-open', () => team.open(id, agents));
  const fight = section(t('card.boss'));
  fight.box.className = 'fight';
  const monster = el('canvas', fight.box);
  monster.width = monster.height = 192;
  const life = el('progress', fight.box);
  life.max = 100;
  const hero = section(t('card.hero'));
  const skills = el('dl', hero.box, '', 'skills');
  const bars = SKILLS.map((skill) => {
    el('dt', skills, skill.label);
    const value = el('dd', skills);
    const bar = el('progress', value);
    return { skill, bar, count: el('span', value) };
  });
  const trophies = el('ul', hero.box, '', 'trophies');
  const equip = section(t('card.gear'));
  const equipList = el('div', equip.box, '', 'equip');
  const loot = el('details', body, '', 'loot');
  const lootTitle = el('summary', loot);
  const slots = el('div', loot, '', 'slots');
  const lootInfo = el('p', loot, '', 'muted');
  const quests = section(t('card.quests'));
  const questList = el('ul', quests.box, '', 'quests');
  const background = section(t('card.background'));
  const backgroundList = el('ul', background.box, '', 'helpers');
  const reply = section(t('card.reply'));
  const answer = el('p', reply.box, '', 'reply');
  const context = section(t('card.context'));
  const bar = el('div', context.box, '', 'segments');
  const segments = Array.from({ length: SEGMENTS }, () => el('i', bar));
  const usage = el('dl', context.box);
  const counters = Object.fromEntries(DETAIL.map((key) => {
    const item = el('div', usage);
    bind(el('dt', item), () => t(`detail.${key}`));
    return [key, el('dd', item)];
  }));
  const grade = el('p', body, '', 'muted');
  const error = el('p', body, '', 'error');
  el('p', body, t('card.keys'), 'muted');
  // La barre du bas reste en vue : le retour est toujours à la même place, même sur une longue réponse.
  const foot = el('div', root, '', 'foot');
  // Les demandes sont épinglées juste au-dessus des boutons : c'est ce qui attend une action.
  const requests = el('div', foot, '', 'requests');
  // Le champ reste replié : la fiche sert d'abord à lire, on n'écrit que de temps en temps.
  const queued = el('p', foot, '', 'queued');
  const tell = el('form', foot, '', 'tell');
  tell.hidden = true;
  const input = el('input', tell);
  input.type = 'text';
  input.maxLength = 4000;
  const submit = el('button', tell, t('common.send'));
  tell.onsubmit = async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || submit.disabled) return;
    const { ok } = await post('/api/message', { sessionId: id, text });
    // Le texte n'est effacé qu'une fois pris en compte : on ne le retape pas après un échec.
    if (ok) {
      input.value = '';
      showField(false);
    }
    error.textContent = ok ? '' : t('card.notSent');
  };
  const bottom = el('div', foot, '', 'bar');
  button(bottom, '‹', 'back', close).setAttribute('aria-label', t('common.backToGrid'));
  const talk = button(bottom, t('card.message'), 'talk', () => showField(tell.hidden));
  const showField = (shown) => {
    tell.hidden = !shown;
    talk.setAttribute('aria-expanded', String(shown));
    if (shown) input.focus();
  };
  // Échap replie d'abord le champ ; la fiche ne se ferme qu'au second appui.
  input.onkeydown = (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    showField(false);
    talk.focus();
  };
  showField(false);
  const actions = el('span', bottom, '', 'actions');
  const stop = button(actions, t('card.stop'), 'stop', () => post('/api/stop', { sessionId: id }));
  const end = button(actions, t('card.end'), 'end', () => post('/api/end', { sessionId: id }));
  const force = button(actions, t('card.force'), 'force', async () => {
    if (!confirm(t('card.forceConfirm', name.textContent))) return;
    const result = await post('/api/force-stop', { sessionId: id });
    error.textContent = result.ok ? '' : t('card.forceFailed', result.error ?? t('common.unknownError'));
  });
  return {
    id, root, aura, banner, canvas, badge, level, progress, grade, name, project, status, cwd, activity, requests, tell, queued, input, submit, talk, showField,
    honor, reply, answer, context, bar, segments, usage, counters, actions, stop, force, end, failure, resume, command, helpers, helperList, sprites: [], background, backgroundList, hero, bars, trophies, quests, questList, fight, monster, life, lootTitle, slots, lootInfo, lootSignature: null, wear, equipList, equipSignature: null,
  };
}

// Regarder la fiche suffit à retirer « pas encore regardé », une seule fois par tour fini.
let seenSent = '';
function markSeen(agent) {
  const key = `${agent.id}:${agent.finishedAt}`;
  if (!agent.unseen || document.hidden || seenSent === key) return;
  seenSent = key;
  post('/api/seen', { sessionId: agent.id });
}

// L'app Mac élargit sa grande fenêtre tant qu'une fiche est ouverte, pour ne pas cacher la grille.
let panelShown = false;
function tellApp(shown) {
  if (shown === panelShown) return;
  panelShown = shown;
  window.webkit?.messageHandlers?.desk?.postMessage({ panel: shown });
}

// La taverne a une rangée de boutons en plus de la salle : l'app Mac allonge son popup le temps de la voir.
let tavernShown = null;
function tellTavern(shown) {
  if (shown === tavernShown) return;
  tavernShown = shown;
  window.webkit?.messageHandlers?.desk?.postMessage({ tavern: shown });
}

// Le panneau glisse hors de l'écran avant d'être vidé. La durée suit celle du CSS.
const SLIDE_MS = 220;
let closing = 0;

function closePanel() {
  tellApp(false);
  if (!card) return void (panel.hidden = true);
  card = null;
  panel.classList.add('closing');
  closing = setTimeout(() => {
    panel.classList.remove('closing');
    panel.hidden = true;
    panel.replaceChildren();
  }, SLIDE_MS);
}

const duration = (ms) => (ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60000)} min`);

// La fiche de personnage : caractéristiques, trophées, puis le journal des quêtes, la plus récente en tête.
function renderSaga(card, agent) {
  const saga = agent.saga ?? {};
  card.hero.heading.textContent = `${t('card.hero')} · ${classOf(saga)}`;
  // La barre se mesure à la caractéristique la plus forte : elle montre un profil, pas un score à battre.
  const top = Math.max(1, ...SKILLS.map((skill) => skillScore(saga, skill)));
  for (const { skill, bar, count } of card.bars) {
    bar.max = top;
    bar.value = skillScore(saga, skill);
    count.textContent = saga[skill.key] ?? 0;
  }
  const earned = trophiesFor(saga);
  card.trophies.replaceChildren(...earned.map((trophy) => {
    const item = el('li', null, `★ ${trophy.name}`);
    item.title = trophy.hint;
    return item;
  }), el('li', null, t('card.trophyCount', earned.length, TROPHIES.length), 'muted'));

  const list = [...(agent.quests ?? [])].reverse().slice(0, 5);
  card.quests.box.hidden = !list.length;
  card.questList.replaceChildren(...list.map((quest) => {
    const open = quest.endedAt === null;
    const item = el('li', null, '', open ? 'open' : quest.done ? 'done' : 'lost');
    el('strong', item, questTitle(quest.title));
    const team = quest.team ? ` · ${t('count.companions', quest.team)}` : '';
    el('p', item, open ? `${t('quest.running', duration(Date.now() - quest.startedAt))}${team}` : `${t(quest.done ? 'quest.completed' : 'quest.dropped', duration(quest.endedAt - quest.startedAt))}${team}`, 'muted');
    return item;
  }));
}

// Le sac : le plus récent en premier, complété de cases vides pour garder la forme d'un inventaire.
function renderBag(card, agent) {
  const items = bagOf(agent).slice(0, 24);
  card.lootTitle.textContent = t('bag.title', items.length);
  // Reconstruit seulement quand le contenu change : un clic en cours n'est pas perdu.
  const signature = items.map((item) => `${item.at}${item.sellable ? '+' : ''}`).join();
  if (signature === card.lootSignature) return;
  card.lootSignature = signature;
  card.lootInfo.textContent = items.length ? t('bag.hint') : t('bag.empty');
  const filled = items.map((item) => {
    // La valeur se lit ici : le choix est de vendre à la boutique ou de garder (une potion de duel pour un objet rare).
    const worth = ` · ${item.sellable ? t('bag.worth', valueOf(item)) : t('bag.cashed')}`;
    const words = `${lootLabel(item.kind, item.rarity)}${t('punct.colon')}${visible(questTitle(item.title))}${worth}`;
    const slot = button(card.slots, '', item.rarity, () => (card.lootInfo.textContent = words));
    slot.setAttribute('aria-label', words);
    slot.title = words;
    const canvas = el('canvas', slot);
    canvas.width = canvas.height = 160;
    drawItem(canvas, item.kind);
    return slot;
  });
  const empty = Array.from({ length: Math.max(0, 6 - items.length, (6 - (items.length % 6)) % 6) }, () => el('i', null));
  card.slots.replaceChildren(...filled, ...empty);
}

// Les objets achetés, par emplacement ; toucher celui qui est porté le retire.
function renderEquip(card, agent) {
  card.wear(agent.gear);
  const signature = `${owned.join()}|${JSON.stringify(agent.gear ?? {})}`;
  // Reconstruit seulement quand le contenu change : un clic en cours n'est pas perdu.
  if (signature === card.equipSignature) return;
  card.equipSignature = signature;
  const project = projectOf(agent);
  const rows = SLOTS.map((slot) => {
    const items = GEAR.filter((item) => item.slot === slot && owned.includes(item.id));
    if (!items.length) return null;
    const row = el('div', null);
    el('span', row, SLOT_NAMES[slot]);
    for (const item of items) {
      const worn = agent.gear?.[slot] === item.id;
      const choice = button(row, '', '', () => post('/api/equip', { project, slot, item: worn ? null : item.id }));
      choice.title = item.name;
      choice.setAttribute('aria-label', item.name);
      choice.setAttribute('aria-pressed', String(worn));
      const canvas = el('canvas', choice);
      canvas.width = canvas.height = 160;
      drawGear(canvas, item.id);
    }
    return row;
  }).filter(Boolean);
  card.equipList.replaceChildren(...(rows.length ? rows : [el('p', null, t('gear.buyHint'), 'muted')]));
}

// Coupure au dernier coup : la victoire repart au message suivant. Le desk refuse les doublons.
let sending = false;
async function sendWins() {
  if (sending) return;
  sending = true;
  for (const { arena, project } of unsentWins(won.values())) {
    const { ok } = await post('/api/victory', { arena, project });
    // Une victoire refusée ne doit pas retenir les suivantes.
    if (!ok) continue;
    won.delete(`${arena}/${project}`);
  }
  sending = false;
}
// Agents au repos : le flux se tait, il faut aussi réessayer de soi-même.
setInterval(sendWins, 5000);

function renderBoss(card, agent) {
  const boss = bossFor(agent, Date.now());
  card.fight.box.hidden = !boss;
  if (!boss) return;
  card.fight.heading.textContent = t('boss.health', boss.name, boss.hp);
  card.life.value = boss.hp;
  drawBoss(card.monster, boss.kind, frame);
}

function renderPanel() {
  const agent = agents.find((a) => a.id === selected);
  if (!agent) {
    selected = null;
    // Déjà en train de sortir : ne pas relancer l'animation à chaque mise à jour.
    return closePanel();
  }
  // Un clic pendant la sortie rouvre le panneau : on annule son effacement.
  clearTimeout(closing);
  panel.classList.remove('closing');
  panel.hidden = false;
  tellApp(true);
  if (card?.id !== agent.id) {
    card = buildCard(agent.id);
    panel.replaceChildren(card.root);
    panel.scrollTop = 0;
    arm();
  }
  panel.dataset.status = agent.status;
  panel.style.setProperty('--project', badgeColor(agent.cwd));
  drawSprite(card.canvas, agent.status, frame, spriteOptions(agent));
  // « celebration » : plus bas, « party » désigne l'équipe des sous-agents.
  const celebration = parties.get(agent.id);
  card.aura.classList.toggle('party', Boolean(celebration));
  card.banner.hidden = !celebration;
  if (celebration) card.banner.textContent = celebration.from ? t('party.evolution') : t('party.level', celebration.level);
  card.name.textContent = visible(agent.name);
  card.honor.textContent = agent.titleId ? t(`arena.${agent.titleId}.title`) : '';
  const ours = agent.launched;
  card.badge.textContent = agent.status === 'waiting' && !ours ? t('agent.waitingIn', appOf(agent)) : STATUSES[agent.status].label;
  card.project.textContent = visible(`${agent.cwd.split('/').filter(Boolean).pop() ?? ''}${ours ? ` · ⌂ ${t('agent.launchedHere')}` : ''}`);
  card.status.textContent = `${activityLabel(agent)}${agent.status === 'idle' && agent.finishedAt ? ` · ${t('agent.finished', ago(agent.finishedAt))}` : ''}`;
  card.cwd.textContent = visible(agent.cwd);
  card.activity.textContent = visible(agent.activity);
  card.failure.hidden = !ours?.error;
  card.failure.textContent = visible(ours?.error ?? '');
  card.resume.hidden = !ours || ours.running;
  if (ours) card.command.textContent = resumeCommand(agent.cwd, agent.id);

  // Les finis restent listés, grisés, à la suite de ceux qui travaillent.
  const party = [...agent.helpers, ...(agent.departed ?? [])];
  card.helpers.box.hidden = !party.length;
  card.helpers.heading.textContent = `${t('card.team')} · ${party.length}`;
  const rows = party.map((helper) => memberRow({ el, visible, ago }, helper));
  card.sprites = rows.map((row) => row.sprite);
  card.helperList.replaceChildren(...rows.map((row) => row.node));

  renderBoss(card, agent);
  renderSaga(card, agent);
  renderBag(card, agent);
  renderEquip(card, agent);

  card.background.box.hidden = !agent.background.length;
  card.backgroundList.replaceChildren(...agent.background.map((task) => {
    const item = el('li', null);
    el('strong', item, task.command);
    el('p', item, t('task.started', ago(task.startedAt)), 'muted');
    return item;
  }));

  const { pet, reply } = agent;
  card.level.textContent = pet ? `${levelLabel(agent)} · ${Math.floor((pet.into / pet.needed) * 100)} %` : '';
  card.progress.hidden = !pet;
  card.grade.textContent = pet ? `${gradeLabel(agent)} · ${t('level.remaining', tokens(pet.needed - pet.into), pet.level + 1)}` : '';
  if (pet) {
    card.progress.max = pet.needed;
    card.progress.value = pet.into;
  }

  card.reply.box.hidden = !reply;
  if (reply) {
    card.reply.heading.textContent = reply.at ? `${t('card.reply')} · ${ago(reply.at)}` : t('card.reply');
    // Réécrire le même texte ferait perdre la sélection en cours.
    const text = visible(reply.text);
    if (card.answer.textContent !== text) card.answer.textContent = text;
  }

  const { detail } = agent;
  card.context.box.hidden = !detail;
  if (detail) {
    // Cursor ne dit pas la taille du contexte : les compteurs restent, sans jauge à zéro.
    card.bar.hidden = !agent.contextSize;
    card.context.heading.textContent = agent.contextSize ? `${t('card.context')} · ${tokens(agent.contextTokens)} / ${tokens(agent.contextSize)} · ${Math.round(agent.context * 100)} %` : 'Tokens';
    const filled = Math.ceil(agent.context * SEGMENTS);
    card.segments.forEach((segment, index) => segment.classList.toggle('full', index < filled));
    for (const [key, node] of Object.entries(card.counters)) node.textContent = tokens(detail[key]);
  }

  // Un agent ne peut recevoir un texte que pendant qu'il travaille.
  const listening = ours ? ours.running && !ours.ending : ['working', 'waiting', 'permission', 'question', 'reply'].includes(agent.status);
  // Au repos le bouton reste là, atténué : absent, on le cherche ; le champ dit pourquoi il est fermé.
  card.talk.hidden = agent.status === 'ended';
  card.talk.classList.toggle('off', !listening);
  if (agent.status === 'ended') card.tell.hidden = true;
  card.input.disabled = card.submit.disabled = !listening;
  card.input.placeholder = ours ? t(listening ? 'input.anytime' : ours.ending ? 'input.ending' : 'input.ended') : listening ? t('input.next') : t('input.idle', appOf(agent));
  // Il attend une réponse : le champ s'ouvre seul, une fois, sans voler le focus aux mises à jour suivantes.
  const held = agent.requests.find((request) => request.kind === 'reply');
  if (held && card.opened !== held.id) {
    card.opened = held.id;
    card.showField(true);
  }
  card.queued.hidden = !agent.queued;
  card.queued.textContent = agent.queued ? t('card.queued', visible(agent.queued)) : '';
  card.actions.hidden = agent.status === 'ended';
  card.stop.disabled = agent.status === 'stopping' || agent.status === 'idle';
  card.stop.textContent = agent.status === 'stopping' ? t('card.stopping') : t('card.stop');
  card.force.hidden = ours ? !ours.running : !agent.pid;
  card.end.hidden = !ours?.running;
  card.end.disabled = Boolean(ours?.ending);

  const nodes = agent.requests.map((request) => {
    if (!requestNodes.has(request.id)) requestNodes.set(request.id, requestView(request));
    return requestNodes.get(request.id);
  });
  const current = [...card.requests.children];
  if (nodes.length !== current.length || nodes.some((node, i) => node !== current[i])) {
    const focused = document.activeElement;
    card.requests.replaceChildren(...nodes);
    if (focused?.isConnected) focused.focus();
    arm();
  }
  markSeen(agent);
}

// Le panneau de réglage est construit à l'ouverture : les mises à jour du desk n'écrasent pas la saisie.
const configBox = document.getElementById('config');
let heroes = [];
let configTab = null;
let language = 'auto';
const closeConfig = () => {
  newAgent.close();
  configBox.hidden = true;
  heroes = [];
  configBox.replaceChildren();
};

// Onglet d'un outil : son barème et ses propres héros.
function levelPane(tool, current, onInput) {
  const pane = el('div', null);
  el('p', pane, t('levels.hint', LEVEL_TOOLS[tool]), 'muted');
  el('h3', pane, t('levels.tokens'));
  const pair = el('div', pane, '', 'pair');
  const number = (parent, label, step) => {
    const wrap = el('label', parent, label);
    const input = el('input', wrap);
    Object.assign(input, { type: 'number', step, required: true });
    return input;
  };
  const level2 = number(pair, t('levels.level2'), 'any');
  const step = number(pair, t('levels.step'), 'any');
  el('h3', pane, t('levels.ranks'));
  const rows = STAGES.map((key, index) => {
    const row = el('div', pane, '', 'hero');
    const canvas = el('canvas', row);
    canvas.width = canvas.height = 256;
    const name = el('input', el('label', row, t('levels.name')));
    Object.assign(name, { type: 'text', maxLength: 24, required: true });
    const level = number(row, t('levels.from'), 1);
    level.disabled = index === 0;
    const cost = el('p', row, '', 'muted');
    heroes.push({ canvas, key, tool });
    drawSprite(canvas, 'working', frame, { stage: key, mood: null, tool });
    return { name, level, cost };
  });
  const read = () => checkLevels({
    level2: Number(level2.value), step: Number(step.value),
    stages: rows.map((row, i) => ({ level: Number(row.level.value), name: storedStageName(row.name.value, STAGES[i]) })),
  });
  // Aperçu en direct du nombre de tokens nécessaire à chaque grade.
  const preview = () => {
    const next = read();
    rows.forEach((row, i) => (row.cost.textContent = next ? t('levels.startsAt', tokens(Math.ceil(threshold(next.stages[i].level, next)))) : ''));
  };
  const fill = (value) => {
    level2.value = value.level2;
    step.value = value.step;
    rows.forEach((row, i) => {
      row.name.value = stageName(value.stages[i].name, STAGES[i]);
      row.level.value = value.stages[i].level;
    });
    preview();
  };
  fill(current);
  pane.oninput = () => {
    preview();
    onInput();
  };
  return { pane, read, fill };
}

// Onglet des hooks : état de chaque outil, et une confirmation avant toute écriture.
function hooksPane() {
  const pane = el('div', null);
  el('p', pane, t('hooks.intro'), 'muted');
  const list = el('div', pane);
  const message = el('p', pane, '', 'muted');

  async function send(body, done) {
    const result = await post('/api/hooks', body);
    if (!result.hooks) return void (message.textContent = t('common.unreachable'));
    message.textContent = result.ok ? done : (result.error ?? t('common.failed'));
    list.replaceChildren(...result.hooks.map(row));
  }

  function row(entry) {
    const box = el('div', null, '', 'hook');
    const head = el('div', box, '', 'hook-head');
    el('strong', head, entry.label);
    el('span', head, t(`hooks.state.${entry.state}`), `hook-state ${entry.state}`);
    const confirm = el('div', box);
    confirm.hidden = true;
    const ask = (action, label) => {
      const node = button(head, label, '', () => {
        confirm.replaceChildren();
        el('p', confirm, t('hooks.ask', label, entry.label));
        el('p', confirm, entry.path, 'muted');
        el('p', confirm, t('hooks.events', entry.events.join(', ')), 'muted');
        el('p', confirm, t('hooks.backup'), 'muted');
        const yes = button(confirm, t('common.confirm'), 'allow', () => {
          yes.disabled = true;
          send({ tool: entry.tool, action }, action === 'install' ? t(`hooks.note.${entry.tool}`) : t('hooks.removed'));
        });
        yes.type = 'button';
        button(confirm, t('common.cancel'), '', () => (confirm.hidden = true)).type = 'button';
        confirm.hidden = false;
      });
      node.type = 'button';
    };
    if (entry.state === 'absent') ask('install', t('hooks.install'));
    if (entry.state === 'outdated') ask('install', t('hooks.update'));
    if (entry.state === 'installed' || entry.state === 'outdated') ask('remove', t('common.remove'));
    return box;
  }

  return { pane, load: () => send({}, '') };
}

function languagePane() {
  const pane = el('div', null);
  el('p', pane, t('language.hint'), 'muted');
  const select = el('select', el('label', pane, t('config.language')));
  for (const value of ['auto', 'fr', 'en']) el('option', select, t(`language.${value}`)).value = value;
  const error = el('p', pane, '', 'error');
  select.onchange = async () => {
    const { ok } = await post('/api/settings', { language: select.value });
    if (!ok) error.textContent = t('config.notSaved');
  };
  return { pane, load: () => (select.value = language) };
}

// La page ne se recharge pas : elle y perdrait son jeton. Tout ce qui est affiché est réécrit.
function applyLanguage(next) {
  if (!next || next === getLang()) return;
  setLang(next);
  document.documentElement.lang = next;
  relabel();
  requestNodes.clear();
  tiles.clear();
  card = null;
  // Les écrans construits à l'ouverture ne se redessinent pas au fil des messages.
  if (pantheon.opened) pantheon.open();
  chronicle.redraw();
  if (configBox.hidden) return;
  // Une saisie non enregistrée dans les réglages est perdue : le formulaire est reconstruit.
  const tab = configTab;
  closeConfig();
  configTab = tab;
  openConfig();
}

function openConfig() {
  newAgent.close();
  if (!configBox.hidden) return closeConfig();
  chronicle.close();
  team.close();
  close();
  // Même construction que la fiche d'un agent : titre, sections, barre du bas toujours en vue.
  const form = el('form', null, '', 'card');
  const head = el('div', form, '', 'config-head');
  el('h2', head, t('header.configTitle'));
  const tabs = el('div', head, '', 'tabs');
  const body = el('div', form, '', 'body');
  const changed = new Set();
  let current;
  const names = Object.keys(LEVEL_TOOLS);
  const panes = Object.fromEntries(names.map((tool) => [tool, levelPane(tool, levels[tool], () => {
    changed.add(tool);
    check();
  })]));
  const hooks = hooksPane();
  const phone = createPhonePane({ el, button, post });
  const audio = createSoundPane({ el, sound });
  const views = { ...panes, hooks, phone, sound: audio, language: languagePane() };
  const error = el('p', null, '', 'error');
  const actions = el('div', el('div', form, '', 'foot'), '', 'bar');
  button(actions, '‹', 'back', closeConfig).setAttribute('aria-label', t('common.backToGrid'));
  const save = el('button', actions, t('common.save'), 'stop');
  const reset = button(actions, t('levels.reset'), '', async () => {
    const tool = current;
    const { ok } = await post('/api/levels', { tool, levels: null });
    if (!ok) return void (error.textContent = t('config.notSaved'));
    panes[tool].fill(DEFAULT_LEVELS);
    changed.delete(tool);
    check();
  });

  // Un onglet fautif bloque l'enregistrement, même quand on en regarde un autre.
  function check() {
    const wrong = [...changed].filter((tool) => !panes[tool].read());
    save.disabled = wrong.length > 0;
    error.textContent = wrong.length ? t('levels.invalid', wrong.map((tool) => LEVEL_TOOLS[tool]).join(', ')) : '';
  }

  const show = (name) => {
    current = configTab = name;
    body.replaceChildren(views[name].pane, error);
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.dataset.name === name));
    save.hidden = reset.hidden = !panes[name];
    if (!panes[name]) views[name].load();
  };
  for (const [name, label] of [...Object.entries(LEVEL_TOOLS), ['hooks', 'Hooks'], ['phone', t('config.phone')], ['sound', t('config.sound')], ...(remote ? [] : [['language', t('config.language')]])]) {
    const tab = button(tabs, label, '', () => show(name));
    tab.dataset.name = name;
    tab.type = 'button';
  }
  // Sans cela, un bouton placé dans un formulaire l'enverrait.
  for (const node of actions.querySelectorAll('button:not(.stop)')) node.type = 'button';
  form.onsubmit = async (event) => {
    event.preventDefault();
    // Les trois onglets s'enregistrent d'un coup : changer d'onglet ne fait rien perdre.
    for (const tool of changed) {
      const next = panes[tool].read();
      if (!next) return;
      const { ok } = await post('/api/levels', { tool, levels: next });
      if (!ok) return void (error.textContent = t('config.notSaved'));
    }
    configTab = null;
    closeConfig();
  };
  configBox.replaceChildren(form);
  configBox.hidden = false;
  show(configTab ?? names[0]);
}
document.getElementById('config-open').onclick = openConfig;

function close() {
  selected = null;
  render();
}

// L'app Mac appelle ceci quand on clique sur un compagnon du bureau.
window.deskOpen = (id) => {
  const agent = agents.find((a) => a.id === id);
  if (!agent) return;
  selected = id;
  // La tuile doit être sous la fiche : sa page, et la vue complète.
  view = 'all';
  page = Array.from({ length: pageCount(agents) }, (_, i) => i).find((i) => cells(agents, i).some((a) => a?.id === id)) ?? 0;
  team.close();
  closeConfig();
  chronicle.close();
  arm();
  render();
};

// Parcourt les agents dans l'ordre affiché sur la grille.
function selectNext(step) {
  const order = view === 'need'
    ? agents.filter(needsYou)
    : Array.from({ length: pageCount(agents) }, (_, i) => cells(agents, i)).flat().filter(Boolean);
  const index = order.findIndex((a) => a.id === selected);
  if (index < 0) return;
  selected = order[(index + step + order.length) % order.length].id;
  page = view === 'all' ? Array.from({ length: pageCount(agents) }, (_, i) => i).find((i) => cells(agents, i).some((a) => a?.id === selected)) : page;
  render();
}

function render() {
  const pending = new Set(agents.flatMap((a) => a.requests.map((r) => r.id)));
  for (const id of requestNodes.keys()) if (!pending.has(id)) requestNodes.delete(id);
  if (wanted && agents.some((a) => a.id === wanted)) {
    const id = wanted;
    wanted = null;
    return window.deskOpen(id);
  }
  renderTiles();
  renderPanel();
  tavern.render(agents, frame, inTavern, cleared);
  tellTavern(inTavern);
  duel.render(agents);
  world.render(agents);
  shop.render(agents);
  document.getElementById('tavern-open').setAttribute('aria-pressed', String(inTavern));

  const waits = (a) => a.requests.length > 0 || a.status === 'waiting';
  const waiting = agents.filter(waits).length;
  const counts = {
    need: waiting,
    work: agents.filter((a) => !waits(a) && (a.status === 'working' || a.status === 'stopping')).length,
    done: agents.filter((a) => a.unseen).length,
  };
  for (const [kind, count] of Object.entries(counts)) {
    const node = document.getElementById(`count-${kind}`);
    node.textContent = count;
    node.parentElement.classList.toggle('active', count > 0);
  }
  viewButtons.need.textContent = waiting ? `${t('header.need')} (${waiting})` : t('header.need');
  for (const [name, node] of Object.entries(viewButtons)) node.setAttribute('aria-pressed', String(name === view));
  document.title = waiting ? `(${waiting}) Agent Desk RPG` : 'Agent Desk RPG';
  // Dans l'app Mac, le nombre s'affiche à côté de l'icône de la barre des menus.
  window.webkit?.messageHandlers?.desk?.postMessage(waiting);
}

for (const [name, node] of Object.entries(viewButtons)) {
  node.onclick = () => {
    view = name;
    inTavern = false;
    render();
  };
}
document.getElementById('tavern-open').onclick = () => {
  inTavern = !inTavern;
  render();
};
holdSelect.onchange = () => post('/api/settings', { holdSeconds: Number(holdSelect.value) });
addEventListener('keydown', (event) => {
  // La vue d'équipe est par-dessus le reste : ses touches passent avant.
  if (team.opened) {
    if (event.key === 'Escape') team.close();
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') team.next(event.key === 'ArrowRight' ? 1 : -1, agents);
    return;
  }
  if (event.key === 'Escape') {
    if (chronicle.opened) return chronicle.close();
    if (pantheon.opened) return pantheon.close();
    if (newAgent.opened) return newAgent.close();
    return configBox.hidden ? close() : closeConfig();
  }
  // Les flèches servent aussi à écrire et à choisir une option : on les laisse alors au formulaire.
  if (event.target.matches?.('input, textarea, select') || !configBox.hidden || newAgent.opened || chronicle.opened) return;
  // Sans fiche ouverte, les flèches tournent les grilles.
  if (!selected) {
    if (!inTavern && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) turnPage(event.key === 'ArrowRight' ? 1 : -1);
    return;
  }
  if (event.key === 'ArrowRight') selectNext(1);
  if (event.key === 'ArrowLeft') selectNext(-1);
});
// Revenir sur l'onglet, c'est regarder la fiche restée ouverte.
addEventListener('visibilitychange', () => render());

function listen(url, { onOpen, onError } = {}) {
  const events = new EventSource(url);
  events.onopen = () => {
    banner.hidden = true;
    onOpen?.();
  };
  events.onerror = () => {
    banner.hidden = false;
    onError?.(events);
  };
  events.onmessage = (event) => {
    const data = JSON.parse(event.data);
    ({ agents } = data);
    owned = data.owned ?? [];
    cleared = data.cleared ?? [];
    sendWins();
    language = data.language ?? 'auto';
    applyLanguage(data.lang);
    holdSelect.value = String(data.holdSeconds);
    levels = data.levels;
    parties = watchLevels(agents);
    if (partyBell(parties)) sound.play('level');
    // L'app Mac en fait une notification ; dans un navigateur, l'écran suffit.
    const alerts = newAlerts(agents);
    for (const alert of alerts) window.webkit?.messageHandlers?.desk?.postMessage({ alert });
    // Un seul signal, même pour plusieurs agents d'un coup. L'app Mac joue déjà le sien, réglé dans son menu.
    if (alerts.length && !macApp) sound.play('alert');
    render();
    team.render(agents);
  };
  return events;
}

async function connect() {
  const result = await post('/api/session', code ? { code } : {});
  if (result.token) {
    token = result.token;
    return void listen(`/events?token=${encodeURIComponent(token)}`);
  }
  if (!result.remote) return void (banner.hidden = false);
  remote = true;
  document.body.dataset.remote = '';
  bind(banner, () => t('banner.remote'));
  if (!result.paired) {
    const pairing = createPairing({ el, button, post, code: pair, done: () => location.replace(location.pathname) });
    return void document.getElementById('layout').replaceChildren(pairing);
  }
  banner.hidden = true;
  // Le navigateur ne dit pas pourquoi le flux casse : on le demande au desk, sans recharger tant que rien ne répond.
  const onError = (events) => {
    post('/api/session', {}).then((state) => state.paired === false && reloadRemote());
    if (events.readyState === EventSource.CLOSED) guard.lost();
  };
  const guard = createStreamGuard({ open: () => listen('/events', { onOpen: () => guard.alive(), onError }), visible: () => document.visibilityState === 'visible' });
  addEventListener('visibilitychange', () => guard.update());
  guard.update();
}
// Lire « localStorage » suffit à lever une erreur quand le navigateur refuse le stockage.
const macApp = window.webkit?.messageHandlers?.desk;
const storage = (() => {
  // L'app Mac ne garde rien de la page : elle conserve ces réglages elle-même et les rend aux deux fenêtres.
  if (macApp) {
    return {
      getItem: () => window.deskSound ?? null,
      setItem: (key, value) => {
        window.deskSound = value;
        macApp.postMessage({ sound: value });
      },
    };
  }
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
})();
// Sans focus, une autre fenêtre du desk joue peut-être déjà la musique.
const sound = createSound({ Context: window.AudioContext ?? window.webkitAudioContext, storage, visible: () => document.visibilityState === 'visible' && document.hasFocus() });
// Sur un iPhone, un toucher n'autorise le son qu'au relâchement : « pointerdown » seul ne suffit pas.
for (const gesture of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(gesture, sound.unlock, { capture: true });

window.deskSoundSet = (value) => {
  window.deskSound = value;
  sound.reload();
};

// La musique suit ce qu'on regarde : le duel, la carte et ses bâtiments, la salle ; ailleurs, le silence.
function soundtrack() {
  const covered = selected || team.opened || newAgent.opened || !configBox.hidden || (chronicle.opened && !chronicle.fromMap);
  if (!inTavern || covered) return null;
  // Le combat fini, la musique se tait pour laisser l'air de victoire ou de défaite.
  if (duel.opened) return duel.over ? null : 'duel';
  return world.opened || pantheon.opened || shop.fromMap || chronicle.opened ? 'map' : 'tavern';
}
const team = createTeamView({ box: document.getElementById('team'), el, button, visible, ago, appOf, gradeLabel, activityLabel, spriteOptions });
const tavern = createTavern({ box: document.getElementById('tavern'), el, button, spriteOptions, open: (id) => window.deskOpen(id), decide: (id, decision) => post('/api/decide', { id, decision }) });
const duel = createDuel({ box: document.getElementById('tavern'), el, button, spriteOptions, sound, open: (id) => window.deskOpen(id), cleared: () => cleared, victory: (arena, project) => {
  won.set(`${arena}/${project}`, { arena, project });
  sendWins();
} });
const shop = createShop({ box: document.getElementById('tavern'), el, button, post, sound });
const world = createWorld({ box: document.getElementById('tavern'), el, button, post, spriteOptions, sound, open: (id) => window.deskOpen(id), cleared: () => cleared, fight: duel.start, visit: (site) => {
  // Le marchand se quitte comme il se rejoint : par la carte.
  if (site === 'merchant') shop.open(world.open);
  else if (site === 'hall') pantheon.open();
  else chronicle.show(site === 'caravan' ? 'week' : 'day');
}, busy: () => Boolean(selected) || team.opened || chronicle.opened || newAgent.opened || pantheon.opened || !configBox.hidden });
const pantheon = createPantheon({ box: document.getElementById('tavern'), el, button, post, spriteOptions, agents: () => agents, cleared: () => cleared });
const chronicle = createChronicle({ box: document.getElementById('chronicle'), el, button, post, before: () => { team.close(); closeConfig(); close(); } });
document.getElementById('chronicle-open').onclick = chronicle.toggle;
const newAgent = createNewAgent({
  box: document.getElementById('launch'), el, button, post,
  opening: () => { team.close(); chronicle.close(); closeConfig(); close(); },
  launched: (id) => { wanted = id; render(); },
});
connect();

setInterval(() => {
  frame++;
  for (const { canvas, agent } of tiles.values()) {
    if (agent) drawSprite(canvas, agent.status, frame, spriteOptions(agent));
  }
  for (const { canvas, key, tool } of heroes) drawSprite(canvas, 'working', frame, { stage: key, mood: null, tool });
  const shown = card && agents.find((a) => a.id === card.id);
  if (shown) drawSprite(card.canvas, shown.status, frame, spriteOptions(shown));
  for (const { canvas, status, options } of shown ? card.sprites : []) drawSprite(canvas, status, frame, options);
  team.animate(frame);
  tavern.animate(frame);
  duel.animate(frame);
  world.animate(frame);
  // Rappelée à chaque image : ouvrir un lieu ne redessine pas toujours la page, et répéter ne coûte rien.
  sound.music(soundtrack());
  for (const { boss, agent } of tiles.values()) {
    const found = agent && bossFor(agent, Date.now());
    if (found) drawBoss(boss, found.kind, frame);
  }
  const fought = shown && bossFor(shown, Date.now());
  if (fought) drawBoss(card.monster, fought.kind, frame);
  // Une fois par seconde : les robots partis s'effacent sans attendre un nouvel événement du desk.
  if (frame % 8 === 0) {
    team.render(agents);
    // Un boss paraît avec le temps : la grille le montre sans attendre le desk.
    if (agents.some((a) => Boolean(bossFor(a, Date.now())) === tiles.get(a.id)?.boss.hidden)) render();
    // La fête finie, la tuile reprend son allure sans attendre le desk.
    const before = parties.size;
    parties = watchLevels(agents);
    if (parties.size !== before) render();
  }
}, 125); // le rythme de la frappe au clavier
