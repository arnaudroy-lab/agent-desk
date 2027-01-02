// La boutique dans la taverne : les achats s'y voient aussitôt sur les murs.
import { CATALOG, valueOf } from './shop.js';
import { bagOf, drawItem, lootLabel } from './loot.js';
import { bind, getLang, t } from './i18n/index.js';
import { questTitle } from './saga.js';
import { GEAR, SLOT_NAMES, drawGear, projectOf, wearerOf } from './gear.js';
import { visible as readable } from './text.js';
import { FEATS, drawReward } from './feats.js';

// decos.webp : six cases carrées, dans l'ordre du catalogue.
const CELL = 160;
let sheet;
function picture(parent, item, className) {
  const canvas = parent.appendChild(document.createElement('canvas'));
  canvas.className = className;
  canvas.width = canvas.height = CELL;
  sheet ??= Object.assign(new Image(), { src: 'decos.webp' });
  const draw = () => canvas.getContext('2d').drawImage(sheet, CATALOG.indexOf(item) * CELL, 0, CELL, CELL, 0, 0, CELL, CELL);
  if (sheet.complete && sheet.naturalWidth) draw();
  else sheet.addEventListener('load', draw, { once: true });
  return canvas;
}

export const dailyText = (quest) => (quest.done
  ? `✓ ${t(`daily.${quest.id}`)} · +${t('count.coins', quest.reward)}`
  : `${t(`daily.${quest.id}`)} · ${quest.progress}/${quest.goal} · ${t('count.coins', quest.reward)}`);

export function createShop({ box, el, button, post, sound = { play() {} } }) {
  let state = null;
  let showing = false;
  let leave = null; // où revenir en fermant, quand on n'est pas entré par la taverne
  let visible = false;
  let agents = [];
  let giving = null; // l'objet pour lequel on choisit un héros
  let listed = '';
  let drawnIn = getLang();

  bind(button(box, '', 'shop-open', () => show(true)), () => `🪙 ${t('shop.title')}`);
  const shop = el('div', box, '', 'shop');
  shop.hidden = true;
  const purse = el('p', shop, '', 'purse');
  const daily = el('p', shop, '', 'daily');
  // Trois pages : les décorations, l'armurerie et le butin à vendre.
  let page = 'decor';
  let sellListed = '';
  const tabs = el('div', shop, '', 'tabs');
  const tab = (value) => bind(button(tabs, '', '', () => {
    page = value;
    giving = null;
    if (state) update();
  }), () => t(`shop.${value}`));
  const pages = ['decor', 'armory', 'loot'].map((value) => [tab(value), value]);
  const list = el('ul', shop, '', 'wares');
  bind(el('p', shop, '', 'muted'), () => t('shop.rates'));
  // Sous la boutique, comme sous la carte.
  const foot = el('div', box, '', 'shop-foot');
  foot.hidden = true;
  bind(button(foot, '✕', 'shop-close', () => {
    const back = leave;
    show(false);
    back?.();
  }), () => t('common.backToTavern'), 'aria-label');

  function decorate() {
    const room = box.querySelector('.room');
    room.querySelectorAll('.deco').forEach((node) => node.remove());
    for (const item of CATALOG.filter((entry) => state.owned.includes(entry.id))) {
      const node = picture(room, item, 'deco');
      node.title = item.name;
      node.style.width = `${item.size}%`;
      node.style.left = `${item.x}%`;
      node.style.top = `${item.y}%`;
    }
    // Les décorations gagnées par les hauts faits : elles ne s'achètent pas.
    for (const { id, deco } of FEATS.filter((feat) => feat.deco && state.feats?.includes(feat.id))) {
      const node = room.appendChild(document.createElement('canvas'));
      node.className = 'deco';
      drawReward(node, deco.cell);
      node.title = t(`feat.${id}.deco`);
      node.style.width = `${deco.size}%`;
      node.style.left = `${deco.x}%`;
      node.style.top = `${deco.y}%`;
    }
  }

  // Ce qui se vend : les objets d'après la mise en place, de tous les héros présents.
  const sellables = () => agents.flatMap((agent) => bagOf(agent).filter((item) => item.sellable).map((item) => ({ agent, item })));

  const lootKey = (items) => JSON.stringify(items.map(({ agent, item }) => [agent.id, item.id, item.rarity]));

  function showLoot() {
    const items = sellables();
    sellListed = lootKey(items);
    const sellAll = el('li', null);
    el('span', sellAll, t('shop.commons'));
    // Compté par le serveur : il connaît aussi les communs des sessions fermées, que la salle ne montre pas.
    const commons = state.commons ?? 0;
    const all = button(sellAll, t('shop.sellAll', commons), 'buy', async () => {
      const answer = await post('/api/sell', { commons: true });
      if (answer.coins === undefined) return;
      if (answer.ok) sound.play('sell');
      state = answer;
      update();
    });
    all.disabled = !commons;
    // La forge : un héros qui a trois communs peut en faire un rare.
    const forges = [...new Map(items.map(({ agent }) => [agent.id, agent])).values()]
      .filter((agent) => items.filter((entry) => entry.agent === agent && entry.item.rarity === 'common').length >= 3)
      .map((agent) => {
        const row = el('li', null, '', 'forge');
        el('span', row, t('shop.forge', readable(agent.name)));
        button(row, t('shop.craft'), 'buy', async () => {
          const answer = await post('/api/forge', { id: agent.id });
          if (answer.coins === undefined) return;
          if (answer.ok) sound.play('buy');
          state = answer;
          update();
        });
        return row;
      });
    const rows = items.map(({ agent, item }) => {
      const row = el('li', null);
      const canvas = el('canvas', row, '', 'ware');
      canvas.width = canvas.height = CELL;
      drawItem(canvas, item.kind);
      const label = el('span', row, lootLabel(item.kind, item.rarity));
      // Un objet rare gardé sert en duel : c'est le choix, dit sur la ligne même.
      el('small', label, `${readable(agent.name)} · ${readable(questTitle(item.title))}${item.rarity === 'common' ? '' : ` · ${t('shop.kept')}`}`);
      button(row, t('shop.sell', valueOf(item)), 'buy', async () => {
        const answer = await post('/api/sell', { id: agent.id, started: item.id });
        if (answer.coins === undefined) return;
        if (answer.ok) sound.play('sell');
        state = answer;
        update();
      });
      return row;
    });
    list.replaceChildren(sellAll, ...forges, ...(rows.length ? rows : [el('li', null, t('shop.nothing'))]));
  }

  function update() {
    const armory = page === 'armory';
    drawnIn = getLang();
    purse.textContent = `🪙 ${t('count.coins', state.coins)}`;
    daily.textContent = `${t('daily.title')}${t('punct.colon')}${dailyText(state.quest)}`;
    for (const [node, value] of pages) node.setAttribute('aria-pressed', String(page === value));
    if (page === 'loot') {
      showLoot();
      decorate();
      return;
    }
    // Un héros par projet, parmi les sessions en cours.
    const heroes = [...new Set(agents.filter((agent) => agent.status !== 'ended').map(projectOf))];
    listed = JSON.stringify(heroes);
    list.replaceChildren(...(armory ? GEAR : CATALOG).flatMap((item) => {
      const row = el('li', null);
      if (armory) {
        const canvas = el('canvas', row, '', 'ware');
        canvas.width = canvas.height = CELL;
        drawGear(canvas, item.id);
      } else picture(row, item, 'ware');
      const label = el('span', row, item.name);
      const owned = state.owned.includes(item.id);
      const wearer = armory ? wearerOf(state.gear, item.id) : null;
      if (armory) {
        const where = !owned ? '' : ` · ${wearer ? t('shop.wornBy', readable(wearer)) : t('shop.stored')}`;
        el('small', label, `${SLOT_NAMES[item.slot]} · ${t('shop.inDuel', item.bonus)}${where}`);
      }
      // Acheté : l'objet se donne d'ici, sans passer par la fiche d'un agent.
      if (armory && owned) {
        const give = button(row, t(wearer ? 'shop.change' : 'shop.give'), 'buy', () => {
          giving = giving === item.id ? null : item.id;
          update();
        });
        give.setAttribute('aria-expanded', String(giving === item.id));
        if (giving !== item.id) return [row];
        const chooser = el('li', null, '', 'givers');
        el('span', chooser, t(heroes.length ? 'shop.whom' : 'common.noSession'));
        const hand = (label_, project, chosen) => button(chooser, label_, 'buy', async () => {
          const answer = await post('/api/equip', { project, slot: item.slot, item: chosen });
          if (answer.coins === undefined) return;
          state = answer;
          giving = null;
          update();
        });
        for (const project of heroes) if (project !== wearer) hand(readable(project), project, item.id);
        if (wearer) hand(t('shop.takeBack'), wearer, null);
        return [row, chooser];
      }
      const locked = !owned && (state.bosses ?? 0) < (item.bosses ?? 0);
      const buy = button(row, owned ? t('shop.owned') : locked ? t('shop.locked', item.bosses) : `${item.price} 🪙`, 'buy', async () => {
        const answer = await post('/api/buy', { item: item.id });
        if (answer.coins === undefined) return;
        if (answer.ok) sound.play('buy');
        state = answer;
        if (armory && answer.ok) giving = item.id;
        update();
      });
      buy.disabled = owned || locked || state.coins < item.price;
      buy.classList.toggle('owned', owned);
      return [row];
    }));
    decorate();
  }

  async function load() {
    const answer = await post('/api/tavern', {});
    if (!answer.ok) return;
    state = answer;
    update();
  }

  function show(on) {
    showing = on;
    leave = null;
    shop.hidden = foot.hidden = !on;
    box.classList.toggle('shopping', on);
    if (on) load();
  }

  return {
    render(present = []) {
      agents = present;
      // La langue a changé : les listes et les décorations sont réécrites.
      if (state && drawnIn !== getLang()) update();
      // La liste des héros ouverte suit les sessions, sans se reconstruire à chaque message.
      // Le butin vendu ou gagné se met à jour sans recharger la page.
      if (showing && page === 'loot' && state && sellListed !== lootKey(sellables())) update();
      if (showing && giving && state && listed !== JSON.stringify([...new Set(agents.filter((agent) => agent.status !== 'ended').map(projectOf))])) update();
      // Relu à chaque entrée dans la salle : le desk n'annonce pas les pièces gagnées.
      if (!box.hidden && !visible) load();
      visible = !box.hidden;
    },
    open(back) {
      show(true);
      leave = back ?? null;
    },
    // Ouverte par le marchand de la carte : la musique reste celle de la carte.
    get fromMap() {
      return showing && leave !== null;
    },
    get opened() {
      return showing;
    },
  };
}
