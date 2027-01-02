// Les compagnons posés sur le bureau. La même page sert à deux choses dans l'app Mac :
// avec un code, une vue cachée suit le desk ; sans code, chaque fenêtre dessine un seul personnage.
import { stageName } from './levels.js';
import { setLang } from './i18n/index.js';
import { drawSprite, STATUSES } from './sprite.js';
import { companionCards } from './grid.js';
import { createLevelWatch, partyStage } from './celebrate.js';
import { STAGES, STAGE_LABELS } from './sprite.js';
import { visible } from './text.js';

const native = window.webkit?.messageHandlers?.companions;
const code = new URLSearchParams(location.hash.slice(1)).get('code');
if (code) history.replaceState(null, '', location.pathname);

async function follow() {
  let agents = null;
  let hidden = new Set();
  let levels = {};
  const watch = createLevelWatch();
  // Le nom du grade est celui réglé dans le desk.
  const gradeName = (a) => {
    const name = levels[a.tool ?? 'claude']?.stages[STAGES.indexOf(a.pet?.stage)]?.name;
    return name ? stageName(name, a.pet.stage) : STAGE_LABELS[a.pet?.stage] ?? '';
  };
  let expiry = 0;
  const report = () => {
    clearTimeout(expiry);
    if (!agents) return;
    const parties = watch(agents);
    native?.postMessage(companionCards(agents, hidden, parties, gradeName));
    // La fête finie, la bulle doit partir même si le desk n'a rien de neuf.
    if (parties.size) expiry = setTimeout(report, 1000);
  };
  // Le Mac garde le choix des masqués : il le donne au chargement, puis à chaque changement.
  window.hideCompanions = (keys) => {
    hidden = new Set(keys);
    report();
  };
  native?.postMessage({ ready: true });
  const res = await fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
  if (!res.ok) return;
  const { token } = await res.json();
  const events = new EventSource(`/events?token=${encodeURIComponent(token)}`);
  events.onmessage = (event) => {
    const data = JSON.parse(event.data);
    ({ agents, levels } = data);
    setLang(data.lang);
    report();
  };
}

function show() {
  const root = document.getElementById('companion');
  const bubble = root.appendChild(document.createElement('div'));
  bubble.className = 'bubble';
  const figure = root.appendChild(document.createElement('div'));
  figure.className = 'figure';
  const aura = figure.appendChild(document.createElement('div'));
  aura.className = 'aura';
  const canvas = aura.appendChild(document.createElement('canvas'));
  canvas.width = canvas.height = 256;
  const team = figure.appendChild(document.createElement('div'));
  team.className = 'team';
  let robots = [];
  const name = root.appendChild(document.createElement('span'));
  name.className = 'name';
  let card = null;
  let frame = 0;
  const draw = () => {
    if (!card) return;
    drawSprite(canvas, card.status, frame, { stage: partyStage(card.party, card.stage), mood: card.mood, tool: card.tool, sparks: Boolean(card.party) });
    for (const robot of robots) drawSprite(robot.canvas, 'working', frame, { stage: robot.stage, mood: null, tool: 'subagent' });
  };

  window.showCompanion = (next) => {
    card = next;
    root.style.setProperty('--status', STATUSES[card.status].color);
    // Une demande garde sa couleur : la fête ne doit pas la cacher.
    root.classList.toggle('party', Boolean(card.party) && !['permission', 'question', 'waiting'].includes(card.status));
    aura.classList.toggle('party', Boolean(card.party));
    bubble.textContent = visible(card.said);
    bubble.hidden = !card.said;
    name.textContent = visible(card.more ? `${card.name} +${card.more}` : card.name);
    robots = card.robots.map((stage) => {
      const small = document.createElement('canvas');
      small.width = small.height = 128;
      return { canvas: small, stage };
    });
    const rest = document.createElement('small');
    rest.textContent = `+${card.extra}`;
    team.replaceChildren(...robots.map((robot) => robot.canvas), ...(card.extra ? [rest] : []));
    team.hidden = !robots.length;
    draw();
    // La fenêtre épouse son personnage : rien d'autre ne gêne les clics sur le bureau.
    native?.postMessage({ size: [root.offsetWidth, root.offsetHeight] });
  };

  // Le menu de WebKit (recharger…) n'a pas de sens ici : le Mac affiche le sien.
  addEventListener('contextmenu', (event) => {
    event.preventDefault();
    native?.postMessage({ menu: true });
  });

  // Le même geste déplace la fenêtre ou ouvre la fiche : c'est la distance parcourue qui décide.
  let press = null;
  addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    press = { x: event.screenX, y: event.screenY, moved: false };
    // Pour recevoir la suite du geste même quand le curseur sort de la petite fenêtre.
    event.target.setPointerCapture(event.pointerId);
  });
  addEventListener('pointermove', (event) => {
    if (!press) return;
    const dx = event.screenX - press.x;
    const dy = event.screenY - press.y;
    if (!press.moved && Math.hypot(dx, dy) < 4) return;
    press = { x: event.screenX, y: event.screenY, moved: true };
    native?.postMessage({ move: [dx, dy] });
  });
  addEventListener('pointerup', () => {
    if (press && !press.moved && card) native?.postMessage({ open: card.id });
    press = null;
  });

  setInterval(() => {
    frame++;
    draw();
  }, 125);
  native?.postMessage({ ready: true });
}

if (code) follow();
else show();
