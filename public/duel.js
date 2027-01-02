// Le duel d'entraînement : trois monstres au tour par tour, pour patienter. Il ne rapporte rien et
// n'est pas enregistré : le desk récompense le travail des agents, pas le temps passé à jouer.
import { turnSounds } from './sound.js';
import { drawSprite } from './sprite.js';
import { drawFoe } from './boss.js';
import { ARENAS, arenaById, isOpen, stars, TRAITS } from './arenas.js';
import { bagOf } from './loot.js';
import { classIdOf, classOf } from './saga.js';
import { bind, getLang, localized, t } from './i18n/index.js';
import { gearBonus, projectOf } from './gear.js';
import { visible } from './text.js';

export const HERO_HP = 30;
const HEAL = 15;
const REST_BETWEEN = 10;
// Les monstres de la cour, le premier lieu.
export const FOES = ARENAS[0].foes;
const capital = (text) => text[0].toUpperCase() + text.slice(1);
// Ce que le monstre prépare est annoncé avant de jouer : c'est ce qui donne un sens à la parade.
const nextIntent = (random) => {
  const roll = random();
  return roll < 0.6 ? 'hit' : roll < 0.85 ? 'heavy' : 'rest';
};

// Le niveau gagné par l'agent compte au combat, avec un plafond : l'équipement doit rester utile.
export const levelBonus = (level = 1) => ({ hp: HERO_HP + Math.min(30, 2 * (level - 1)) + Math.min(20, Math.max(0, level - 16)), attack: Math.min(2, Math.floor(level / 8)) });

// Les techniques gagnées en montant, chacune une fois par combat.
export const SKILLS = [['power', 5], ['breath', 10], ['riposte', 20]]
  .map(([id, level]) => localized({ id, level }, { name: `art.${id}` }));
export const skillsFor = (level = 1) => SKILLS.filter((skill) => level >= skill.level);
// La riposte ne répond qu'à un grand coup annoncé.
const usable = (state, id) => skillsFor(state.level).some((skill) => skill.id === id) && !state.used.includes(id) && (id !== 'riposte' || state.intent === 'heavy');

// La classe, d'après ce que l'agent a le plus fait, donne sa technique, une fois par combat.
export const CLASS_SKILLS = Object.fromEntries(Object.entries({ scout: 'scout', smith: 'anvil', warrior: 'slash', captain: 'rally' })
  .map(([classId, id]) => [classId, localized({ id }, { name: `art.${id}` })]));
const isClassSkill = (id) => Object.values(CLASS_SKILLS).some((skill) => skill.id === id);

export const newDuel = (potions, random = Math.random, bonus = gearBonus(), foes = FOES, level = 1, heroClass = 'novice') => ({
  heroClass, bonus, foes, hp: levelBonus(level).hp, maxHp: levelBonus(level).hp, strength: levelBonus(level).attack, level, potions, used: [], foe: 0, foeHp: foes[0].hp, intent: nextIntent(random), over: null, log: t('duel.advances', capital(foes[0].the)),
});

export const potionsFor = (bag) => Math.min(3, 1 + bag.filter((item) => item.rarity !== 'common').length);

// Le mieux équipé d'abord : sinon l'arme achetée pour un autre héros ne servirait jamais.
const power = (agent) => Object.values(gearBonus(agent.gear)).reduce((sum, value) => sum + value, 0);

export const bonusText = ({ attack, guard, heal }) => [attack && t('bonus.attack', attack), guard && t('bonus.guard', guard), heal && t('bonus.heal', heal)]
  .filter(Boolean).join(' · ') || t('bonus.none');

// Ce que le héros apporte au combat, niveau et équipement réunis.
const heroText = (level, gear) => `${t('level.short', level)} · ${bonusText({ ...gear, attack: gear.attack + levelBonus(level).attack })}`;

// Dans l'écran de choix, le dernier héros joué vient en tête.
export const alive = (agents) => agents.filter((agent) => agent.status !== 'ended');

export function heroChoices(agents, last) {
  const sorted = alive(agents).sort((a, b) => power(b) - power(a) || (b.pet?.level ?? 0) - (a.pet?.level ?? 0));
  return sorted.sort((a, b) => (b.id === last) - (a.id === last));
}

export const needsAttention = (agents) => agents.find((agent) => agent.requests.length || agent.status === 'waiting') ?? null;

export function playTurn(state, action, random = Math.random) {
  if (state.over || (action === 'potion' && !state.potions)) return state;
  const skill = SKILLS.some((entry) => entry.id === action);
  if (skill && !usable(state, action)) return state;
  if (isClassSkill(action) && (CLASS_SKILLS[state.heroClass]?.id !== action || state.used.includes(action))) return state;
  const foe = state.foes[state.foe];
  const next = { ...state };
  // Ce qui vient de se passer : l'écran en tire ses effets.
  const fx = (next.fx = { action, dealt: 0, taken: 0, healed: 0, killed: false });
  let damage = state.intent === 'rest' ? 0 : foe.hit * (state.intent === 'heavy' ? 3 : 1);
  if (skill || isClassSkill(action)) next.used = [...state.used, action];
  const base = () => 6 + state.strength + state.bonus.attack + Math.floor(random() * 3);
  if (action === 'scout' || action === 'slash' || action === 'rally') {
    // Des coups « préparés » : ni la carapace ni l'esquive ne les arrêtent.
    const dealt = action === 'scout' ? base() + 3 : action === 'slash' ? Math.round(base() * 1.5) : base() + 6;
    next.foeHp -= dealt;
    fx.dealt = dealt;
    if (action === 'rally') {
      next.hp = Math.min(state.maxHp, next.hp + 8);
      fx.healed = next.hp - state.hp;
    }
    next.log = t('duel.art', CLASS_SKILLS[state.heroClass].name, dealt);
  } else if (action === 'anvil') {
    damage = 0;
    next.log = t('duel.anvil');
  } else if (action === 'strike' || action === 'power') {
    let dealt = (6 + state.strength + state.bonus.attack + Math.floor(random() * 3)) * (action === 'power' ? 2 : 1);
    // La carapace et l'esquive ne gênent que la frappe simple.
    if (action === 'strike' && foe.trait === 'shell') dealt = Math.ceil(dealt / 2);
    if (action === 'strike' && foe.trait === 'dodge' && random() < 1 / 3) dealt = 0;
    next.foeHp -= dealt;
    fx.dealt = dealt;
    next.log = action === 'power' ? t('duel.art', t('art.power'), dealt) : dealt ? t('duel.strikes', dealt) : t('duel.dodges', capital(foe.the));
  } else if (action === 'breath') {
    next.hp = Math.min(state.maxHp, next.hp + Math.round(state.maxHp / 2));
    fx.healed = next.hp - state.hp;
    next.log = t('duel.breath');
  } else if (action === 'riposte') {
    next.foeHp -= damage;
    fx.dealt = damage;
    next.log = t('duel.riposte', damage);
    damage = 0;
  } else if (action === 'potion') {
    next.potions--;
    next.hp = Math.min(state.maxHp, next.hp + HEAL);
    fx.healed = next.hp - state.hp;
    next.log = t('duel.drink');
  } else if (state.intent === 'heavy') {
    damage = 0;
    const dealt = (8 + state.strength + state.bonus.attack) * (foe.trait === 'parry' ? 2 : 1);
    next.foeHp -= dealt;
    fx.dealt = dealt;
    next.log = t('duel.parried', dealt);
  } else {
    damage = Math.ceil(damage / 2);
    next.log = t('duel.guard');
  }

  if (next.foeHp <= 0) {
    fx.killed = true;
    if (state.foe === state.foes.length - 1) return { ...next, foeHp: 0, over: 'won', log: t('duel.victory', foe.the) };
    const following = state.foes[state.foe + 1];
    return { ...next, foe: state.foe + 1, foeHp: following.hp, hp: Math.min(state.maxHp, next.hp + REST_BETWEEN), intent: nextIntent(random), log: t('duel.next', following.the) };
  }
  // Il se referme, sauf sous un coup qui porte vraiment.
  const countered = action === 'power' || action === 'riposte' || (action === 'parry' && state.intent === 'heavy');
  if (foe.trait === 'regen' && !countered) {
    const regained = Math.min(foe.hp, next.foeHp + 4) - next.foeHp;
    next.foeHp += regained;
    if (regained) next.log += ` ${t('duel.regain', regained)}`;
  }
  // Le bouclier ne rend jamais invincible : un coup qui porte fait au moins 1.
  if (damage) damage = Math.max(1, damage - state.bonus.guard);
  fx.taken = damage;
  next.hp = Math.max(0, next.hp - damage);
  if (damage) next.log += ` ${t('duel.lose', damage)}`;
  if (!next.hp) return { ...next, over: 'lost', log: t('duel.down') };
  // Le compagnon soigne après le coup : il ne relève pas un héros à terre.
  const healed = Math.min(state.bonus.heal, state.maxHp - next.hp);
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

export function createDuel({ box, el, button, spriteOptions, open, victory, cleared = () => [], sound = { playAll() {} } }) {
  let state = null;
  let arenaNow = ARENAS[0]; // le lieu du duel en cours
  let target = ARENAS[0]; // le lieu visé pendant le choix du héros
  let champion = null; // { id, name, options } : gardé si sa session se ferme en plein duel
  let choosing = false;
  let last = null;
  let heroes = [];
  let listed = '';
  let agents = [];
  let frame = 0;
  let playing = false;

  const arena = el('div', box, '', 'duel');
  arena.hidden = true;
  const head = el('div', arena, '', 'duel-head');
  const title = el('h2', head);
  // Sous l'arène, au même endroit que dans les autres bâtiments de la carte.
  const exit = el('div', box, '', 'site-foot');
  exit.hidden = true;
  bind(button(exit, '✕', 'site-close', () => show(false)), () => t('common.backToTavern'), 'aria-label');
  const picker = el('div', arena, '', 'picker');
  bind(el('p', picker), () => t('duel.pick'));
  const roster = el('ul', picker);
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
  const trait = el('small', foe.canvas.parentNode, '', 'trait');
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
    if (state.over === 'won') victory(arenaNow.id, champion.project);
    // Le vaincu est recopié avant le dessin : il tombe pendant que le suivant arrive.
    if (state.fx.killed) keepFallen();
    update();
    play(state);
    sound.playAll(turnSounds(state));
  });
  const strike = bind(choice('strike', ''), () => t('duel.strike'));
  const parry = bind(choice('parry', ''), () => t('duel.parry'));
  const potion = choice('potion', '');
  const skills = SKILLS.map((skill) => ({ skill, id: skill.id, level: skill.level, node: choice(skill.id, skill.name) }));
  // Une seule des quatre paraît : celle de la classe du héros choisi.
  const arts = Object.values(CLASS_SKILLS).map((art) => ({ art, id: art.id, node: choice(art.id, art.name) }));
  const again = button(actions, '', 'again', () => {
    state = null;
    pick(arenaNow);
  });
  bind(again, () => t('duel.again'));
  // Posée par-dessus le combat : impossible de jouer tant qu'un agent attend.
  const pause = el('div', arena, '', 'pause');
  const calling = el('p', pause);
  let caller = null;
  bind(button(pause, '', '', () => caller && open(caller)), () => t('common.view'));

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

  function play({ fx, over, foes, foe: index }) {
    const heroSide = hero.canvas.parentNode;
    const foeSide = foe.canvas.parentNode;
    if (fx.dealt) {
      clash(0, fx.action === 'strike' ? 1 : 1.3);
      lunge(hero.canvas, 1);
      burst(el, foeSide, 'spark', '✦', 140);
      burst(el, foeSide, 'number', `-${fx.dealt}`, 150);
      if (!fx.killed) flinch(foe.canvas, 1, 140);
    }
    if (fx.action === 'parry' || fx.action === 'riposte' || fx.action === 'anvil') burst(el, heroSide, 'shield', '🛡', fx.dealt ? 0 : REPLY_MS);
    if (fx.healed) {
      move(hero.canvas, [{ filter: 'none' }, { filter: 'drop-shadow(0 0 14px #5dff8f) brightness(1.5)', offset: 0.5 }, { filter: 'none' }], { duration: 600 });
      // Le soin du compagnon vient après la riposte du monstre.
      burst(el, heroSide, 'number heal', `+${fx.healed}`, fx.action === 'potion' ? 60 : REPLY_MS + 400);
    }
    if (fx.taken) {
      const heavy = fx.taken > foes[index].hit;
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
    arena.hidden = exit.hidden = !on;
    box.classList.toggle('dueling', on);
    if (on) update();
  }

  // Un duel quitté en route reprend où il en était ; un autre lieu repart du choix du héros.
  function start(id) {
    const wanted = arenaById(id);
    if (!wanted || !alive(agents).length) return;
    if (state && !state.over && wanted === arenaNow) {
      choosing = false;
      return show(true);
    }
    pick(wanted);
  }

  // Le duel en route n'est effacé qu'une fois un héros choisi : regarder un lieu ne coûte rien.
  function pick(wanted) {
    target = wanted;
    choosing = true;
    listed = '';
    show(true);
  }

  function fight(id) {
    // Relu au clic : son butin a pu grandir pendant le choix.
    const agent = agents.find((other) => other.id === id);
    if (!agent || needsAttention(agents) || !isOpen(target.id, cleared(), agent.pet?.level ?? 1)) return;
    arenaNow = target;
    champion = { id: agent.id, project: projectOf(agent), name: visible(agent.name), options: spriteOptions(agent) };
    last = agent.id;
    choosing = false;
    state = newDuel(potionsFor(bagOf(agent)), Math.random, gearBonus(agent.gear), arenaNow.foes, agent.pet?.level ?? 1, classIdOf(agent.saga));
    // La partie précédente laisse le héros couché ou le monstre effacé : on repart debout.
    for (const canvas of [hero.canvas, foe.canvas]) canvas.getAnimations().forEach((animation) => animation.cancel());
    update();
  }

  // Reconstruit seulement quand la liste change : un clic en cours n'est pas perdu.
  function list() {
    const choices = heroChoices(agents, last);
    const next = JSON.stringify([getLang(), target.id, cleared(), choices.map((agent) => [agent.id, agent.name, agent.pet?.level, agent.gear, agent.title, classOf(agent.saga)])]);
    if (next === listed) return;
    listed = next;
    heroes = [];
    roster.replaceChildren(...choices.map((agent, index) => {
      const row = el('li', null);
      const choice = button(row, '', index ? '' : 'favorite', () => fight(agent.id));
      const canvas = el('canvas', choice);
      canvas.width = canvas.height = 128;
      const words = el('span', choice);
      el('strong', words, visible(agent.name));
      if (agent.titleId) el('small', words, t(`arena.${agent.titleId}.title`), 'honor');
      const level = agent.pet?.level ?? 1;
      choice.disabled = !isOpen(target.id, cleared(), level);
      const art = CLASS_SKILLS[classIdOf(agent.saga)];
      const known = [...skillsFor(level).map((skill) => skill.name), ...(art ? [`${classOf(agent.saga)}${t('punct.colon')}${art.name}`] : [])].join(', ');
      el('small', words, choice.disabled ? `${t('level.short', level)} · ${t('duel.required', target.unlock)}` : `${heroText(level, gearBonus(agent.gear))} · ${levelBonus(level).hp} ${t('unit.hp')}${known ? ` · ${known}` : ''}`);
      heroes.push({ canvas, agent });
      return row;
    }));
  }

  function draw() {
    if (choosing) {
      for (const { canvas, agent } of heroes) drawSprite(canvas, 'working', frame, { ...spriteOptions(agent), mood: null });
      return;
    }
    drawSprite(hero.canvas, 'working', state.over ? 0 : frame, { ...champion.options, mood: null });
    drawFoe(foe.canvas, arenaNow.sheet, state.foes[state.foe].cell, frame);
  }

  function update() {
    const place = choosing ? target : arenaNow;
    arena.style.backgroundImage = `url(${place.background})`;
    title.textContent = `${place.name} · ${stars(place)}`;
    picker.hidden = !choosing;
    for (const node of [field, swords, foot]) node.hidden = choosing;
    const waiting = needsAttention(agents);
    caller = waiting?.id ?? null;
    pause.hidden = !waiting;
    calling.textContent = waiting ? t('duel.paused', visible(waiting.name)) : '';
    if (choosing) {
      list();
      return draw();
    }
    const chosen = agents.find((agent) => agent.id === champion.id);
    if (chosen) champion.options = spriteOptions(chosen);
    const enemy = state.foes[state.foe];
    hero.name.textContent = chosen ? visible(chosen.name) : t('duel.gone', champion.name);
    hero.life.max = state.maxHp;
    hero.life.value = state.hp;
    hero.count.textContent = `${state.hp} / ${state.maxHp}`;
    // Relu à chaque affichage : un duel repris suit l'équipement changé entre-temps.
    if (chosen) state.bonus = gearBonus(chosen.gear);
    worn.textContent = heroText(state.level, state.bonus);
    foe.name.textContent = `${enemy.name} · ${t('duel.rank', state.foe + 1, state.foes.length)}`;
    const quirk = TRAITS[enemy.trait];
    trait.textContent = quirk ? `${quirk.name}${t('punct.colon')}${quirk.hint}` : '';
    foe.life.max = enemy.hp;
    foe.life.value = state.foeHp;
    foe.count.textContent = `${state.foeHp} / ${enemy.hp}`;
    // L'épée du vaincu tombe à la fin.
    swords.dataset.over = state.over ?? '';
    // Un halo rouge prévient avant le grand coup.
    foe.canvas.classList.toggle('charging', !state.over && state.intent === 'heavy');
    intent.textContent = state.over ? t(state.over === 'won' ? 'duel.won' : 'duel.lost') : t(`intent.${state.intent}`, capital(enemy.the));
    log.textContent = state.log;
    for (const node of [strike, parry, potion]) node.hidden = Boolean(state.over);
    potion.textContent = t('duel.potion', state.potions);
    potion.disabled = !state.potions;
    for (const { skill, id, level, node } of skills) {
      const { name } = skill;
      node.hidden = Boolean(state.over) || state.level < level;
      node.textContent = state.used.includes(id) ? `${name} ✓` : name;
      node.disabled = !usable(state, id);
    }
    for (const { id, art, node } of arts) {
      // Lu à chaque affichage : le nom suit la langue.
      const { name } = art;
      node.hidden = Boolean(state.over) || CLASS_SKILLS[state.heroClass]?.id !== id;
      node.textContent = state.used.includes(id) ? `${name} ✓` : name;
      node.disabled = state.used.includes(id);
    }
    again.hidden = !state.over;
    draw();
  }

  return {
    start,
    get opened() {
      return !arena.hidden;
    },
    get over() {
      return Boolean(state?.over);
    },
    render(present) {
      agents = present;
      if (playing) update();
    },
    animate(tick) {
      frame = tick;
      if (playing && !box.hidden) draw();
    },
  };
}
