// La boutique dans la taverne : les achats s'y voient aussitôt sur les murs.
import { CATALOG } from './shop.js';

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
  const list = el('ul', shop, '', 'wares');
  el('p', shop, 'Chaque objet de butin rapporte : 1 pièce, 3 s’il est rare, 10 s’il est légendaire.', 'muted');
  button(shop, '✕', 'shop-close', () => show(false)).setAttribute('aria-label', 'Revenir à la taverne');

  function decorate() {
    const room = box.querySelector('.room');
    room.querySelectorAll('.deco').forEach((node) => node.remove());
    for (const item of CATALOG.filter((entry) => state.owned.includes(entry.id))) {
      const node = el('span', room, item.icon, 'deco');
      node.title = item.name;
      node.style.left = `${item.x}%`;
      node.style.top = `${item.y}%`;
    }
  }

  function update() {
    purse.textContent = `🪙 ${state.coins} pièce${state.coins > 1 ? 's' : ''}`;
    daily.textContent = `Quête du jour : ${dailyText(state.quest)}`;
    list.replaceChildren(...CATALOG.map((item) => {
      const row = el('li', null);
      el('span', row, `${item.icon} ${item.name}`);
      const owned = state.owned.includes(item.id);
      const buy = button(row, owned ? '✓ Acheté' : `${item.price} 🪙`, '', async () => {
        const answer = await post('/api/buy', { item: item.id });
        if (answer.coins === undefined) return;
        state = answer;
        update();
      });
      buy.disabled = owned || state.coins < item.price;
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
