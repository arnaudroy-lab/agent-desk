// La boutique dans la taverne : les achats s'y voient aussitôt sur les murs.
import { CATALOG } from './shop.js';
import { GEAR, SLOT_NAMES, drawGear } from './gear.js';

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

export const dailyText = (quest) => (quest.done ? `✓ ${quest.title} · +${quest.reward} pièces` : `${quest.title} · ${quest.progress}/${quest.goal} · ${quest.reward} pièces`);

export function createShop({ box, el, button, post }) {
  let state = null;
  let showing = false;
  let visible = false;

  button(box, '🪙 Boutique', 'shop-open', () => show(true));
  const shop = el('div', box, '', 'shop');
  shop.hidden = true;
  const purse = el('p', shop, '', 'purse');
  const daily = el('p', shop, '', 'daily');
  let armory = false;
  const tabs = el('div', shop, '', 'tabs');
  const tab = (label, value) => button(tabs, label, '', () => {
    armory = value;
    if (state) update();
  });
  const pages = [[tab('Décorations', false), false], [tab('Armurerie', true), true]];
  const list = el('ul', shop, '', 'wares');
  el('p', shop, 'Chaque objet de butin rapporte : 1 pièce, 3 s’il est rare, 10 s’il est légendaire.', 'muted');
  button(shop, '✕', 'shop-close', () => show(false)).setAttribute('aria-label', 'Revenir à la taverne');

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
  }

  function update() {
    purse.textContent = `🪙 ${state.coins} pièce${state.coins > 1 ? 's' : ''}`;
    daily.textContent = `Quête du jour : ${dailyText(state.quest)}`;
    for (const [node, value] of pages) node.setAttribute('aria-pressed', String(armory === value));
    list.replaceChildren(...(armory ? GEAR : CATALOG).map((item) => {
      const row = el('li', null);
      if (armory) {
        const canvas = el('canvas', row, '', 'ware');
        canvas.width = canvas.height = CELL;
        drawGear(canvas, item.id);
      } else picture(row, item, 'ware');
      const label = el('span', row, item.name);
      if (armory) el('small', label, `${SLOT_NAMES[item.slot]} · +${item.bonus} en duel`);
      const owned = state.owned.includes(item.id);
      const locked = !owned && (state.bosses ?? 0) < (item.bosses ?? 0);
      const buy = button(row, owned ? '✓ Acheté' : locked ? `🔒 ${item.bosses} boss` : `${item.price} 🪙`, 'buy', async () => {
        const answer = await post('/api/buy', { item: item.id });
        if (answer.coins === undefined) return;
        state = answer;
        update();
      });
      buy.disabled = owned || locked || state.coins < item.price;
      buy.classList.toggle('owned', owned);
      return row;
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
    shop.hidden = !on;
    box.classList.toggle('shopping', on);
    if (on) load();
  }

  return {
    render() {
      // Relu à chaque entrée dans la salle : le desk n'annonce pas les pièces gagnées.
      if (!box.hidden && !visible) load();
      visible = !box.hidden;
    },
    get opened() {
      return showing;
    },
  };
}
