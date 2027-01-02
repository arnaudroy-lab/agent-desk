// La consommation et le bilan de la semaine : les deux onglets chiffrés de la chronique.
import { STARS, TOOL_LABELS, imagePath, posePath } from './sprite.js';
import { formatDate, formatNumber, t } from './i18n/index.js';

export const amount = (n) => (n >= 1_000_000 ? `${formatNumber(n / 1_000_000, { maximumFractionDigits: 1 })} M`
  : n >= 1000 ? `${formatNumber(n / 1000, { maximumFractionDigits: 1 })} k` : String(n));
const toolName = (tool) => TOOL_LABELS[tool] ?? 'Claude';
const shortDay = (day, options) => formatDate(`${day}T12:00:00`, options);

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
  if (!usage.total) return void el('p', body, t('usage.empty'), 'muted');
  el('p', body, t('usage.total', amount(usage.total)), 'state');
  el('p', body, t('usage.scope'), 'muted');
  bars(el, body, t('usage.byDay'), usage.days.map(({ day, tokens }) => [shortDay(day, { weekday: 'short', day: 'numeric' }), tokens]));
  bars(el, body, t('usage.byProject'), usage.projects.slice(0, 8).map(({ name, tokens }) => [name, tokens]));
  bars(el, body, t('usage.byTool'), usage.tools.map(({ name, tokens }) => [toolName(name), tokens]));
}

const SIZE = 720;

export function weekLines(week) {
  const bosses = Object.entries(week.bosses).filter(([, count]) => count).map(([kind, count]) => t(`week.boss.${kind}`, count));
  return [
    t('week.done', week.done),
    t('week.levels', week.levels),
    `${amount(week.tokens)} tokens`,
    bosses.length ? t('week.slain', bosses.join(', ')) : t('week.noBoss'),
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
  write(t('week.range', shortDay(week.from, { day: 'numeric', month: 'long' }), shortDay(week.to, { day: 'numeric', month: 'long' })), 124, '20px ui-monospace, Menlo, monospace', '#c9a86a');
  const width = SIZE / Math.max(1, week.heroes.length);
  context.imageSmoothingEnabled = false;
  week.heroes.forEach((hero, i) => {
    const size = Math.min(220, width - 24);
    const x = width * i + width / 2;
    if (heroes[i]) context.drawImage(heroes[i], x - size / 2, 400 - size, size, size);
    Object.assign(context, { textAlign: 'center', fillStyle: '#f4e6c8', font: '700 20px ui-monospace, Menlo, monospace' });
    context.fillText(`${t('level.short', hero.level)} ${'★'.repeat(STARS[hero.stage])}`, x, 434);
    context.fillStyle = '#c9a86a';
    context.font = '16px ui-monospace, Menlo, monospace';
    context.fillText(toolName(hero.tool), x, 458);
  });
  weekLines(week).forEach((line, i) => write(line, 524 + i * 44, '700 26px ui-monospace, Menlo, monospace', '#f4e6c8'));
}

export async function renderWeek(el, button, body, week) {
  const canvas = el('canvas', body, '', 'week');
  canvas.width = canvas.height = SIZE;
  el('p', body, t('week.private'), 'muted');
  const status = el('p', body, '', 'muted');
  button(body, t('week.copy'), '', () => {
    // La promesse part dans le clic même : Safari refuse une copie demandée après une attente.
    const blob = new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      .then(() => (status.textContent = t('week.copied')))
      .catch(() => (status.textContent = t('week.copyRefused')));
  });
  await drawWeek(canvas, week);
}
