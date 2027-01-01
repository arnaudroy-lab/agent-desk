// Le duel d'entraînement : trois monstres au tour par tour, pour patienter. Il ne rapporte rien et
// n'est pas enregistré : le desk récompense le travail des agents, pas le temps passé à jouer.
import { drawSprite } from './sprite.js';
import { drawBoss } from './boss.js';
import { bagOf } from './loot.js';
import { gearBonus } from './gear.js';
import { visible } from './text.js';

export const HERO_HP = 30;
const HEAL = 15;
const REST_BETWEEN = 10;
export const FOES = [
  { kind: 'golem', name: 'Golem', hp: 24, hit: 3 },
  { kind: 'goblin', name: 'Gobelin', hp: 30, hit: 4 },
  { kind: 'dragon', name: 'Dragon', hp: 40, hit: 5 },
];
// Ce que le monstre prépare est annoncé avant de jouer : c'est ce qui donne un sens à la parade.
export const INTENTS = { hit: 'va frapper', heavy: 'prépare un grand coup', rest: 'reprend son souffle' };
const nextIntent = (random) => {
  const roll = random();
  return roll < 0.6 ? 'hit' : roll < 0.85 ? 'heavy' : 'rest';
};

export const newDuel = (potions, random = Math.random, bonus = gearBonus()) => ({
  bonus, hp: HERO_HP, potions, foe: 0, foeHp: FOES[0].hp, intent: nextIntent(random), over: null, log: 'Un golem s’avance.',
});

export const potionsFor = (bag) => Math.min(3, 1 + bag.filter((item) => item.rarity !== 'common').length);

// Le mieux équipé d'abord : sinon l'arme achetée pour un autre héros ne servirait jamais.
const power = (agent) => Object.values(gearBonus(agent.gear)).reduce((sum, value) => sum + value, 0);
export const pickChampion = (agents) => [...agents].sort((a, b) => power(b) - power(a) || (b.pet?.level ?? 0) - (a.pet?.level ?? 0))[0];

export const bonusText = ({ attack, guard, heal }) => [attack && `+${attack} dégât${attack > 1 ? 's' : ''}`, guard && `−${guard} subi`, heal && `+${heal} PV par tour`]
  .filter(Boolean).join(' · ') || 'Sans équipement';

export const needsAttention = (agents) => agents.find((agent) => agent.requests.length || agent.status === 'waiting') ?? null;

export function playTurn(state, action, random = Math.random) {
  if (state.over || (action === 'potion' && !state.potions)) return state;
  const foe = FOES[state.foe];
  const next = { ...state };
  // Ce qui vient de se passer : l'écran en tire ses effets.
  const fx = (next.fx = { action, dealt: 0, taken: 0, healed: 0, killed: false });
  let damage = state.intent === 'rest' ? 0 : foe.hit * (state.intent === 'heavy' ? 3 : 1);
  if (action === 'strike') {
    const dealt = 6 + state.bonus.attack + Math.floor(random() * 3);
    next.foeHp -= dealt;
    fx.dealt = dealt;
    next.log = `Tu frappes : ${dealt}.`;
  } else if (action === 'potion') {
    next.potions--;
    next.hp = Math.min(HERO_HP, next.hp + HEAL);
    fx.healed = next.hp - state.hp;
    next.log = 'Tu bois une potion.';
  } else if (state.intent === 'heavy') {
    damage = 0;
    const dealt = 8 + state.bonus.attack;
    next.foeHp -= dealt;
    fx.dealt = dealt;
    next.log = `Parade et riposte : ${dealt}.`;
  } else {
    damage = Math.ceil(damage / 2);
    next.log = 'Tu te mets en garde.';
  }

  if (next.foeHp <= 0) {
    fx.killed = true;
    if (state.foe === FOES.length - 1) return { ...next, foeHp: 0, over: 'won', log: 'Le dragon est tombé.' };
    const following = FOES[state.foe + 1];
    return { ...next, foe: state.foe + 1, foeHp: following.hp, hp: Math.min(HERO_HP, next.hp + REST_BETWEEN), intent: nextIntent(random), log: `Vaincu ! Voici le ${following.name.toLowerCase()}.` };
  }
  // Le bouclier ne rend jamais invincible : un coup qui porte fait au moins 1.
  if (damage) damage = Math.max(1, damage - state.bonus.guard);
  fx.taken = damage;
  next.hp = Math.max(0, next.hp - damage);
  if (damage) next.log += ` Tu perds ${damage}.`;
  if (!next.hp) return { ...next, over: 'lost', log: 'Ton héros est à terre.' };
  // Le compagnon soigne après le coup : il ne relève pas un héros à terre.
  const healed = Math.min(state.bonus.heal, HERO_HP - next.hp);
  next.hp += healed;
  fx.healed += healed;
  next.intent = nextIntent(random);
  return next;
}

// Les effets du combat. Le héros agit d'abord, le monstre répond un instant après.
const REPLY_MS = 380;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const move = (node, frames, options) => {
  if (!still()) node.animate(frames, { easing: 'ease-out', ...options });
};
const lunge = (node, way, delay = 0) => move(node, [{ translate: '0' }, { translate: `${way * 38}% -4%`, offset: 0.4 }, { translate: '0' }], { duration: 340, delay });
const flinch = (node, way, delay) => move(node, [
  { translate: '0', filter: 'none' }, { translate: `${way * 9}% 0`, filter: 'brightness(3) saturate(0.2)', offset: 0.2 },
  { translate: `${-way * 5}% 0`, filter: 'brightness(1.6)', offset: 0.5 }, { translate: '0', filter: 'none' },
], { duration: 320, delay });

// Un chiffre ou un éclat qui paraît sur un combattant puis s'efface.
function burst(el, parent, className, content, delay) {
  const node = el('b', parent, content, `fx ${className}`);
  const rise = className.startsWith('spark') || className === 'shield' ? [{ scale: '0.3' }, { scale: '1.25', opacity: 1, offset: 0.4 }, { scale: '1.5', opacity: 0 }]
    : [{ translate: '0 0', scale: '0.6' }, { translate: '0 -60%', scale: '1.3', opacity: 1, offset: 0.25 }, { translate: '0 -220%', scale: '1', opacity: 0 }];
  // Invisible tant que son tour n'est pas venu : la riposte ne s'annonce pas avant le coup.
  const animation = node.animate(rise.map((step, i) => ({ opacity: i ? 1 : 0, ...step })), { duration: className.startsWith('number') ? 900 : 380, delay, fill: 'backwards' });
  animation.onfinish = () => node.remove();
}

export function createDuel({ box, el, button, spriteOptions, open }) {
  let state = null;
  let champion = null;
  let agents = [];
  let frame = 0;
  let playing = false;

  const launch = button(box, '⚔ Duel', 'duel-open', () => start());
  const arena = el('div', box, '', 'duel');
  arena.hidden = true;
  const head = el('div', arena, '', 'duel-head');
  el('h2', head, 'Duel d’entraînement');
  button(head, '✕', 'duel-close', () => show(false)).setAttribute('aria-label', 'Revenir à la taverne');
  const field = el('div', arena, '', 'field');
  const side = (className) => {
    const node = el('div', field, '', className);
    const name = el('strong', node);
    const life = el('progress', node);
    const count = el('span', node);
    const canvas = el('canvas', node);
    canvas.width = canvas.height = 320;
    return { name, life, count, canvas };
  };
  const hero = side('fighter');
  const worn = el('small', hero.canvas.parentNode, '', 'worn');
  const foe = side('monster');
  // Les deux épées croisent le fer entre les combattants.
  const swords = el('div', arena, '', 'swords');
  const blade = (name) => {
    const image = el('img', swords, '', name);
    image.src = `sword-${name}.webp`;
    image.alt = '';
    return image;
  };
  const blades = [blade('hero'), blade('foe')];
  const foot = el('div', arena, '', 'foot');
  const intent = el('p', foot, '', 'intent');
  const log = el('p', foot, '', 'muted');
  log.setAttribute('aria-live', 'polite');
  const actions = el('div', foot, '', 'moves');
  const choice = (action, label) => button(actions, label, action, () => {
    if (needsAttention(agents)) return;
    const before = state;
    state = playTurn(state, action);
    if (state === before) return;
    // Le vaincu est recopié avant le dessin : il tombe pendant que le suivant arrive.
    if (state.fx.killed) keepFallen();
    update();
    play(state);
  });
  const strike = choice('strike', 'Frapper');
  const parry = choice('parry', 'Parer');
  const potion = choice('potion', 'Potion');
  const again = button(actions, 'Rejouer', 'again', () => {
    state = null;
    start();
  });
  // Posée par-dessus le combat : impossible de jouer tant qu'un agent attend.
  const pause = el('div', arena, '', 'pause');
  const calling = el('p', pause);
  let caller = null;
  button(pause, 'Voir', '', () => caller && open(caller));

  function keepFallen() {
    const ghost = el('canvas', foe.canvas.parentNode, '', 'fallen');
    ghost.width = ghost.height = 320;
    ghost.getContext('2d').drawImage(foe.canvas, 0, 0);
    const fall = ghost.animate([{ opacity: 1 }, { rotate: '0deg', opacity: 1, offset: 0.25 }, { rotate: '80deg', translate: '20% 25%', opacity: 0 }], { duration: 800, fill: 'forwards' });
    fall.onfinish = () => ghost.remove();
  }

  // Les lames s'écartent, se heurtent et jettent des étincelles. « force » : la parade sonne plus fort.
  function clash(delay, force = 1) {
    const [left, right] = blades;
    for (const [image, way] of [[left, 1], [right, -1]]) {
      move(image, [{ rotate: `${way * 30}deg` }, { rotate: `${way * -12}deg`, offset: 0.35 }, { rotate: `${way * 52}deg`, scale: String(force), offset: 0.65 }, { rotate: `${way * 30}deg` }], { duration: 340, delay });
    }
    burst(el, swords, 'spark clash', force > 1 ? '✸' : '✦', delay + 200);
  }

  function play({ fx, over }) {
    const heroSide = hero.canvas.parentNode;
    const foeSide = foe.canvas.parentNode;
    if (fx.dealt) {
      clash(0, fx.action === 'parry' ? 1.3 : 1);
      lunge(hero.canvas, 1);
      burst(el, foeSide, 'spark', '✦', 140);
      burst(el, foeSide, 'number', `-${fx.dealt}`, 150);
      if (!fx.killed) flinch(foe.canvas, 1, 140);
    }
    if (fx.action === 'parry') burst(el, heroSide, 'shield', '🛡', fx.dealt ? 0 : REPLY_MS);
    if (fx.healed) {
      move(hero.canvas, [{ filter: 'none' }, { filter: 'drop-shadow(0 0 14px #5dff8f) brightness(1.5)', offset: 0.5 }, { filter: 'none' }], { duration: 600 });
      // Le soin du compagnon vient après la riposte du monstre.
      burst(el, heroSide, 'number heal', `+${fx.healed}`, fx.action === 'potion' ? 60 : REPLY_MS + 400);
    }
    if (fx.taken) {
      const heavy = fx.taken > FOES[state.foe].hit;
      lunge(foe.canvas, -1, REPLY_MS);
      clash(REPLY_MS, fx.action === 'parry' || heavy ? 1.3 : 1);
      flinch(hero.canvas, -1, REPLY_MS + 130);
      burst(el, heroSide, 'number hurt', `-${fx.taken}`, REPLY_MS + 140);
      // Le grand coup fait trembler toute l'arène.
      if (heavy) move(arena, [{ translate: '0' }, { translate: '-6px 3px' }, { translate: '6px -3px' }, { translate: '-4px -2px' }, { translate: '0' }], { duration: 320, delay: REPLY_MS + 130 });
    }
    // Le suivant tombe du haut de l'arène, une fois l'autre à terre.
    if (fx.killed && !over) move(foe.canvas, [{ translate: '0 -60%', opacity: 0 }, { translate: '0 6%', opacity: 1, offset: 0.8 }, { translate: '0', opacity: 1 }], { duration: 450, delay: 500, fill: 'backwards' });
    if (fx.killed && over) move(foe.canvas, [{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: 'forwards' });
    if (over === 'won') move(hero.canvas, [{ translate: '0' }, { translate: '0 -14%' }, { translate: '0' }], { duration: 420, delay: 600, iterations: 3 });
    if (over === 'lost') move(hero.canvas, [{ rotate: '0deg', filter: 'none' }, { rotate: '-85deg', translate: '-10% 25%', filter: 'grayscale(1)' }], { duration: 500, delay: REPLY_MS + 300, fill: 'forwards' });
  }

  function show(on) {
    playing = on;
    arena.hidden = !on;
    box.classList.toggle('dueling', on);
    if (on) update();
  }

  // Le héros le plus expérimenté entre dans l'arène. Un duel quitté en route reprend où il en était.
  function start() {
    if (!state) {
      champion = pickChampion(agents)?.id;
      const chosen = agents.find((agent) => agent.id === champion);
      if (!chosen) return;
      state = newDuel(potionsFor(bagOf(chosen)), Math.random, gearBonus(chosen.gear));
      // La partie précédente laisse le héros couché ou le monstre effacé : on repart debout.
      for (const canvas of [hero.canvas, foe.canvas]) canvas.getAnimations().forEach((animation) => animation.cancel());
    }
    show(true);
  }

  function draw() {
    const chosen = agents.find((agent) => agent.id === champion) ?? agents[0];
    if (chosen) drawSprite(hero.canvas, 'working', state.over ? 0 : frame, { ...spriteOptions(chosen), mood: null });
    drawBoss(foe.canvas, FOES[state.foe].kind, frame);
  }

  function update() {
    const chosen = agents.find((agent) => agent.id === champion) ?? agents[0];
    const enemy = FOES[state.foe];
    hero.name.textContent = chosen ? visible(chosen.name) : 'Héros';
    hero.life.max = HERO_HP;
    hero.life.value = state.hp;
    hero.count.textContent = `${state.hp} / ${HERO_HP}`;
    // Relu à chaque affichage : un duel repris suit l'équipement changé entre-temps.
    state.bonus = gearBonus(chosen?.gear);
    worn.textContent = bonusText(state.bonus);
    foe.name.textContent = `${enemy.name} · ${state.foe + 1} sur ${FOES.length}`;
    foe.life.max = enemy.hp;
    foe.life.value = state.foeHp;
    foe.count.textContent = `${state.foeHp} / ${enemy.hp}`;
    // L'épée du vaincu tombe à la fin.
    swords.dataset.over = state.over ?? '';
    // Un halo rouge prévient avant le grand coup.
    foe.canvas.classList.toggle('charging', !state.over && state.intent === 'heavy');
    intent.textContent = state.over ? (state.over === 'won' ? 'Victoire !' : 'Défaite.') : `Le ${enemy.name.toLowerCase()} ${INTENTS[state.intent]}.`;
    log.textContent = state.log;
    for (const node of [strike, parry, potion]) node.hidden = Boolean(state.over);
    potion.textContent = `Potion (${state.potions})`;
    potion.disabled = !state.potions;
    again.hidden = !state.over;
    const waiting = needsAttention(agents);
    caller = waiting?.id ?? null;
    pause.hidden = !waiting;
    calling.textContent = waiting ? `En pause : ${visible(waiting.name)} a besoin de toi.` : '';
    draw();
  }

  return {
    render(list) {
      agents = list;
      launch.hidden = !agents.length;
      if (playing) update();
    },
    animate(tick) {
      frame = tick;
      if (playing && !box.hidden) draw();
    },
  };
}
