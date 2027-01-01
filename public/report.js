// La consommation et le bilan de la semaine : les deux onglets chiffrés de la chronique.
import { STARS, TOOL_LABELS, imagePath, posePath } from './sprite.js';

export const amount = (n) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`
  : n >= 1000 ? `${(n / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k` : String(n));
const toolName = (tool) => TOOL_LABELS[tool] ?? 'Claude';
const shortDay = (day, options) => new Date(`${day}T12:00:00`).toLocaleDateString('fr-FR', options);

function bars(el, parent, title, rows) {
  el('h3', parent, title);
  const list = el('ul', parent, '', 'bars');
  const max = Math.max(1, ...rows.map(([, value]) => value));
  for (const [label, value] of rows) {
    const item = el('li', list);
    el('span', item, label);
    const gauge = el('progress', item);
    gauge.max = max;
    gauge.value = value;
    el('b', item, amount(value));
  }
}

export function renderUsage(el, body, usage) {
  if (!usage.total) return void el('p', body, 'Rien de compté sur les 7 derniers jours. Le suivi commence avec cette version.', 'muted');
  el('p', body, `${amount(usage.total)} tokens sur 7 jours`, 'state');
  el('p', body, 'Entrée et sortie, hors cache.', 'muted');
  bars(el, body, 'Par jour', usage.days.map(({ day, tokens }) => [shortDay(day, { weekday: 'short', day: 'numeric' }), tokens]));
  bars(el, body, 'Par projet', usage.projects.slice(0, 8).map(({ name, tokens }) => [name, tokens]));
  bars(el, body, 'Par outil', usage.tools.map(({ name, tokens }) => [toolName(name), tokens]));
}

const SIZE = 720;
const BOSS_NAMES = { golem: ['golem', 'golems'], goblin: ['gobelin', 'gobelins'], dragon: ['dragon', 'dragons'] };

export function weekLines(week) {
  const plural = (count, one, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;
  const bosses = Object.entries(week.bosses).filter(([, count]) => count).map(([kind, count]) => plural(count, ...BOSS_NAMES[kind]));
  return [
    `${plural(week.done, 'quête réussie', 'quêtes réussies')}`,
    `${plural(week.levels, 'niveau gagné', 'niveaux gagnés')}`,
    `${amount(week.tokens)} tokens`,
    bosses.length ? `Vaincus : ${bosses.join(', ')}` : 'Aucun boss cette semaine',
  ];
}

const load = (src) => new Promise((resolve) => {
  const image = new Image();
  image.onload = () => resolve(image);
  // Un héros manquant ne doit pas empêcher le reste du bilan.
  image.onerror = () => resolve(null);
  image.src = src;
});

async function drawWeek(canvas, week) {
  const heroes = await Promise.all(week.heroes.map((hero) => load(TOOL_LABELS[hero.tool] ? posePath(`${hero.tool}/${hero.stage}`, '') : imagePath(hero.stage))));
  const context = canvas.getContext('2d');
  const write = (text, y, font, color) => {
    Object.assign(context, { font, fillStyle: color, textAlign: 'center' });
    context.fillText(text, SIZE / 2, y);
  };
  context.fillStyle = '#17120e';
  context.fillRect(0, 0, SIZE, SIZE);
  context.strokeStyle = '#f0953c';
  context.lineWidth = 6;
  context.strokeRect(18, 18, SIZE - 36, SIZE - 36);
  write('AGENT DESK RPG', 84, '800 38px ui-monospace, Menlo, monospace', '#f0953c');
  write(`Semaine du ${shortDay(week.from, { day: 'numeric', month: 'long' })} au ${shortDay(week.to, { day: 'numeric', month: 'long' })}`, 124, '20px ui-monospace, Menlo, monospace', '#c9a86a');
  const width = SIZE / Math.max(1, week.heroes.length);
  context.imageSmoothingEnabled = false;
  week.heroes.forEach((hero, i) => {
    const size = Math.min(220, width - 24);
    const x = width * i + width / 2;
    if (heroes[i]) context.drawImage(heroes[i], x - size / 2, 400 - size, size, size);
    Object.assign(context, { textAlign: 'center', fillStyle: '#f4e6c8', font: '700 20px ui-monospace, Menlo, monospace' });
    context.fillText(`Niv. ${hero.level} ${'★'.repeat(STARS[hero.stage])}`, x, 434);
    context.fillStyle = '#c9a86a';
    context.font = '16px ui-monospace, Menlo, monospace';
    context.fillText(toolName(hero.tool), x, 458);
  });
  weekLines(week).forEach((line, i) => write(line, 524 + i * 44, '700 26px ui-monospace, Menlo, monospace', '#f4e6c8'));
}

export async function renderWeek(el, button, body, week) {
  const canvas = el('canvas', body, '', 'week');
  canvas.width = canvas.height = SIZE;
  el('p', body, 'Aucun nom de projet ni titre de quête sur cette image.', 'muted');
  const status = el('p', body, '', 'muted');
  button(body, 'Copier l’image', '', () => {
    // La promesse part dans le clic même : Safari refuse une copie demandée après une attente.
    const blob = new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      .then(() => (status.textContent = 'Copiée : colle-la où tu veux.'))
      .catch(() => (status.textContent = 'Copie refusée : fais plutôt une capture d’écran.'));
  });
  await drawWeek(canvas, week);
}
