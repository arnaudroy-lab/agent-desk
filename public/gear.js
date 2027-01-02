// L'équipement des héros : le catalogue, ce qu'il apporte en duel et ce qui le débloque.
import { lootFor } from './loot.js';
import { bind, localized } from './i18n/index.js';

export const SLOTS = ['weapon', 'shield', 'companion'];
export const SLOT_NAMES = localized({}, Object.fromEntries(SLOTS.map((slot) => [slot, `slot.${slot}`])));

// L'ordre est celui des cases de equip.webp.
export const GEAR = [
  { id: 'shortsword', slot: 'weapon', price: 20, bosses: 0, bonus: 1 },
  { id: 'axe', slot: 'weapon', price: 60, bosses: 3, bonus: 2 },
  { id: 'runeblade', slot: 'weapon', price: 150, bosses: 10, bonus: 3 },
  { id: 'woodshield', slot: 'shield', price: 15, bosses: 0, bonus: 1 },
  { id: 'steelshield', slot: 'shield', price: 50, bosses: 3, bonus: 2 },
  { id: 'aegis', slot: 'shield', price: 120, bosses: 10, bonus: 3 },
  { id: 'owl', slot: 'companion', price: 30, bosses: 0, bonus: 1 },
  { id: 'wolf', slot: 'companion', price: 90, bosses: 3, bonus: 2 },
  { id: 'phoenix', slot: 'companion', price: 250, bosses: 10, bonus: 3 },
].map((item) => localized(item, { name: `gear.${item.id}` }));

export const gearById = (id) => GEAR.find((item) => item.id === id);

// L'équipement suit le dossier du projet, pas la session : c'est lui qui désigne le héros.
export const projectOf = (agent) => agent.cwd.split('/').filter(Boolean).pop() ?? agent.name;
export const wearerOf = (gear = {}, id) => Object.keys(gear).find((project) => Object.values(gear[project]).includes(id)) ?? null;

// Un boss vaincu, c'est une quête réussie dont le butin est au moins rare.
export const bossesOf = (quests) => quests.filter((quest) => quest.done && (lootFor(quest)?.rarity ?? 'common') !== 'common').length;

export function gearBonus(gear = {}) {
  const of = (slot) => gearById(gear[slot])?.bonus ?? 0;
  return { attack: of('weapon'), guard: of('shield'), heal: of('companion') };
}

const CELL = 160;
let sheet;
export function drawGear(canvas, id) {
  sheet ??= Object.assign(new Image(), { src: 'equip.webp' });
  const index = GEAR.findIndex((item) => item.id === id);
  const draw = () => {
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(sheet, index * CELL, 0, CELL, CELL, 0, 0, canvas.width, canvas.height);
  };
  if (sheet.complete && sheet.naturalWidth) draw();
  else sheet.addEventListener('load', draw, { once: true });
}

// Ce que porte un héros, posé autour de son dessin. Redessiné seulement quand cela change.
export function createGearLayer(parent) {
  const layers = SLOTS.map((slot) => {
    const canvas = parent.appendChild(document.createElement('canvas'));
    canvas.className = `gear ${slot}`;
    canvas.width = canvas.height = CELL;
    canvas.hidden = true;
    return { slot, canvas, worn: null };
  });
  return (gear = {}) => {
    for (const layer of layers) {
      const item = gearById(gear[layer.slot]);
      if ((item?.id ?? null) === layer.worn) continue;
      layer.worn = item?.id ?? null;
      layer.canvas.hidden = !item;
      if (!item) continue;
      bind(layer.canvas, () => item.name, 'title');
      drawGear(layer.canvas, item.id);
    }
  };
}
