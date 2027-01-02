// Le panthéon : les héros, leur niveau, leur titre et les lieux conquis.
import { bind, t } from './i18n/index.js';
import { drawSprite } from './sprite.js';
import { visible } from './text.js';
import { ARENAS, stars, TRAITS } from './arenas.js';
import { BOSSES, BOSS_CELL } from './boss.js';
import { drawReward } from './feats.js';
import { projectOf } from './gear.js';

// Un héros par projet : le plus haut niveau parmi ses sessions.
export function heroesOf(agents) {
  const best = new Map();
  for (const agent of agents) {
    const name = projectOf(agent);
    if (!best.has(name) || (agent.pet?.level ?? 1) > (best.get(name).pet?.level ?? 1)) best.set(name, agent);
  }
  return [...best].map(([project, agent]) => ({ project, agent, level: agent.pet?.level ?? 1, title: agent.titleId ? t(`arena.${agent.titleId}.title`) : agent.title ?? null }))
    .sort((a, b) => b.level - a.level);
}

// Une case d'une planche de monstres, dessinée une fois.
const sheets = new Map();
function portrait(canvas, file, cell) {
  canvas.width = canvas.height = BOSS_CELL;
  if (!sheets.has(file)) sheets.set(file, Object.assign(new Image(), { src: file }));
  const sheet = sheets.get(file);
  const draw = () => canvas.getContext('2d').drawImage(sheet, cell * BOSS_CELL, 0, BOSS_CELL, BOSS_CELL, 0, 0, BOSS_CELL, BOSS_CELL);
  if (sheet.complete && sheet.naturalWidth) draw();
  else sheet.addEventListener('load', draw, { once: true });
}

// Les quinze monstres : les trois des projets, puis ceux de chaque arène.
export function bestiary({ slain = {}, arenas = {} } = {}) {
  const projects = Object.entries(BOSSES).map(([kind, boss]) => ({ name: boss.name, file: 'monsters.webp', cell: boss.cell, count: slain[kind] ?? 0, note: t('beast.prowls') }));
  const duels = ARENAS.flatMap((arena) => arena.foes.map((foe) => ({ name: foe.name, file: arena.sheet, cell: foe.cell, count: arenas[arena.id] ?? 0,
    note: foe.trait ? `${TRAITS[foe.trait].name}${t('punct.colon')}${TRAITS[foe.trait].hint}` : arena.name })));
  return [...projects, ...duels];
}

export function createPantheon({ box, el, button, post, spriteOptions, agents, cleared }) {
  const wall = Object.assign(new Image(), { src: 'trophies.webp' });
  const panel = el('div', box, '', 'pantheon');
  panel.hidden = true;
  const head = el('div', panel, '', 'duel-head');
  bind(el('h2', head), () => t('site.hall'));
  const body = el('div', panel, '', 'hall');
  // Sous le panneau, comme chez le marchand.
  const foot = el('div', box, '', 'site-foot');
  foot.hidden = true;
  const show = (on) => {
    panel.hidden = foot.hidden = !on;
    box.classList.toggle('honoring', on);
  };
  bind(button(foot, '✕', 'site-close', () => show(false)), () => t('common.backToMap'), 'aria-label');

  // Ce que le desk compte : le titan, les hauts faits et le bestiaire.
  async function chronicle(spot) {
    const answer = await post('/api/feats', {});
    if (!spot.isConnected) return;
    if (!answer.ok) return void el('p', spot, t('feats.unavailable'), 'muted');
    const { raid, list, beasts } = answer;
    el('h3', spot, t('titan.title'));
    const titan = el('div', spot, '', 'titan');
    drawReward(el('canvas', titan), 0);
    const words = el('span', titan);
    el('strong', words, raid.slain ? t('titan.down') : t('titan.life', raid.hp - raid.dealt, raid.hp));
    const gauge = el('progress', words);
    gauge.max = raid.hp;
    gauge.value = raid.hp - raid.dealt;
    el('small', words, t('titan.rules'));
    el('h3', spot, t('feats.title'));
    const feats = el('ul', spot);
    for (const feat of list) {
      const row = el('li', feats, '', feat.done ? '' : 'muted');
      const words2 = el('span', row);
      el('strong', words2, `${feat.done ? '★' : '☆'} ${t(`feat.${feat.id}.name`)}`);
      el('small', words2, `${t(`feat.${feat.id}.hint`)} · ${feat.progress}/${feat.goal} · ${feat.reward ? t('count.coins', feat.reward) : t('feats.decoration')}`);
    }
    const all = bestiary(beasts);
    el('h3', spot, `${t('beast.title')} · ${all.filter((beast) => beast.count).length}/${all.length}`);
    const book = el('ul', spot, '', 'bestiary');
    for (const beast of all) {
      const row = el('li', book, '', beast.count ? '' : 'muted');
      portrait(el('canvas', row, '', beast.count ? '' : 'unknown'), beast.file, beast.cell);
      const words2 = el('span', row);
      // Jamais vaincu : une ombre sans nom.
      el('strong', words2, beast.count ? `${beast.name} × ${beast.count}` : '???');
      el('small', words2, beast.note);
    }
  }

  return {
    get opened() {
      return !panel.hidden;
    },
    open() {
      body.replaceChildren();
      el('h3', body, t('hall.heroes'));
      const heroes = heroesOf(agents());
      if (!heroes.length) el('p', body, t('common.noSession'), 'muted');
      const roster = el('ul', body);
      for (const { project, agent, level, title } of heroes) {
        const row = el('li', roster);
        const canvas = el('canvas', row);
        canvas.width = canvas.height = 128;
        drawSprite(canvas, 'idle', 0, { ...spriteOptions(agent), mood: null });
        const words = el('span', row);
        el('strong', words, visible(project));
        el('small', words, title ? `${t('level.short', level)} · ${title}` : t('level.short', level));
      }
      el('h3', body, t('hall.places'));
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
      chronicle(el('div', body));
      show(true);
    },
    close: () => show(false),
  };
}
