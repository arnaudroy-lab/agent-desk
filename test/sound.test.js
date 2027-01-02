import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SFX, TRACKS, turnSounds, readPrefs, createSound } from '../public/sound.js';
import { createLevelWatch, createPartyBell } from '../public/celebrate.js';

const store = (value) => {
  let kept = value;
  return { getItem: () => kept, setItem: (key, next) => (kept = next) };
};
// Un faux Web Audio : il compte les notes et retient la dernière boucle programmée.
function fake(prefs, more = {}) {
  const made = [];
  const node = () => ({ connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 0 } });
  class Context {
    currentTime = 0;
    destination = {};
    state = 'running';
    resume() {}
    createGain() { return node(); }
    createOscillator() {
      const osc = { frequency: {}, connect() {}, start() {}, stop() {} };
      made.push(osc);
      return osc;
    }
  }
  const timers = new Map();
  let next = 0;
  // Seules les boucles sont comptées : la mise en veille (5 s) a ses propres tests.
  const sound = createSound({ Context, storage: store(prefs), later: (fn, ms) => (ms === 5000 ? 0 : (timers.set(++next, fn), next)), cancel: (id) => timers.delete(id), ...more });
  return { sound, made, timers };
}
const notes = (list) => list.filter(([hz]) => hz > 0).length;

test('chaque effet et chaque musique a des notes jouables', () => {
  assert.deepEqual(Object.keys(SFX).sort(), ['alert', 'buy', 'door', 'hit', 'hurt', 'level', 'lose', 'parry', 'potion', 'sell', 'win']);
  assert.deepEqual(Object.keys(TRACKS).sort(), ['duel', 'map', 'tavern']);
  for (const list of [...Object.values(SFX), ...Object.values(TRACKS)]) {
    assert.ok(notes(list) > 0);
    for (const [hz, seconds] of list) assert.ok(hz >= 0 && seconds > 0);
  }
});

test('des réglages absents ou abîmés donnent ceux d’origine', () => {
  const origin = { sfx: true, music: false, volume: 0.5 };
  for (const value of [null, '{abîmé', 'null', '"x"', '{"volume":"fort","sfx":1}']) assert.deepEqual(readPrefs(store(value)), origin);
  assert.deepEqual(readPrefs(undefined), origin);
  assert.deepEqual(readPrefs(store('{"music":true,"volume":9}')), { sfx: true, music: true, volume: 1 });
});

test('un tour de duel dit ses effets', () => {
  const fx = { action: 'parry', dealt: 8, taken: 0, healed: 0 };
  assert.deepEqual(turnSounds({ fx }), ['parry', 'hit']);
  assert.deepEqual(turnSounds({ fx: { action: 'potion', dealt: 0, taken: 5, healed: 12 } }), ['potion', 'hurt']);
  assert.deepEqual(turnSounds({ fx: { ...fx, action: 'strike' }, over: 'won' }), ['hit', 'win']);
  assert.deepEqual(turnSounds({ fx: { action: 'strike', dealt: 0, taken: 9, healed: 0 }, over: 'lost' }), ['hurt', 'lose']);
});

test('rien ne sonne avant un premier geste, ni effets coupés', () => {
  const quiet = fake(null);
  quiet.sound.play('hit');
  assert.equal(quiet.made.length, 0);
  quiet.sound.unlock();
  quiet.sound.play('hit');
  assert.equal(quiet.made.length, notes(SFX.hit));
  const off = fake('{"sfx":false}');
  off.sound.unlock();
  off.sound.play('hit');
  assert.equal(off.made.length, 0);
});

test('la musique ne se double pas, se tait cachée et change avec la vue', () => {
  let seen = true;
  const { sound, made, timers } = fake('{"music":true}', { visible: () => seen });
  sound.music('map');
  assert.equal(made.length, 0); // pas encore de geste
  sound.unlock();
  assert.equal(made.length, notes(TRACKS.map));
  sound.music('map');
  assert.equal(made.length, notes(TRACKS.map));
  sound.music('duel');
  assert.equal(made.length, notes(TRACKS.map) + notes(TRACKS.duel));
  assert.equal(timers.size, 1); // une seule boucle à la fois
  seen = false;
  sound.music('duel');
  assert.equal(timers.size, 0);
});

test('couper la musique arrête la boucle, la rallumer la reprend, et le choix est gardé', () => {
  const { sound, timers } = fake('{"music":true}');
  sound.unlock();
  sound.music('tavern');
  sound.set({ music: false });
  assert.equal(timers.size, 0);
  sound.set({ music: true });
  assert.equal(timers.size, 1);
  assert.deepEqual(sound.prefs, { sfx: true, music: true, volume: 0.5 });
});

test('sans Web Audio, rien ne casse', () => {
  const sound = createSound({ Context: undefined, storage: undefined });
  sound.unlock();
  sound.play('hit');
  sound.music('map');
  sound.set({ volume: 1 });
});

test('un moteur suspendu ou interrompu est relancé au geste suivant', () => {
  let resumed = 0;
  class Context {
    state = 'interrupted'; // l'état d'un iPhone après un appel
    resume() { resumed++; }
  }
  const sound = createSound({ Context, storage: undefined });
  sound.unlock();
  sound.unlock();
  assert.equal(resumed, 2);
});

test('chaque niveau gagné sonne une fois, même pendant la fête du précédent', () => {
  let time = 0;
  const watch = createLevelWatch({ now: () => time });
  const bell = createPartyBell();
  const at = (level) => bell(watch([{ id: 'a', pet: { level, tokens: level * 10, stage: 'x' } }]));
  assert.deepEqual([at(1), at(2), at(2), at(3)], [false, true, false, true]);
});

// Un moteur dont on suit l'état : « autorise » imite le geste qu'attend le navigateur.
function gated(prefs) {
  const made = [];
  const node = () => ({ connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 0 } });
  const rig = { made, allowed: false, context: null, waiting: [], timers: new Map(), time: 0 };
  class Context {
    currentTime = 0;
    destination = {};
    state = 'suspended';
    constructor() { rig.context = this; }
    resume() {
      return new Promise((done) => {
        rig.waiting.push(() => { this.state = 'running'; done(); });
        if (rig.allowed) rig.allow();
      });
    }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    createGain() { return node(); }
    createOscillator() {
      const osc = { frequency: {}, connect() {}, start() {}, stop() {} };
      made.push(osc);
      return osc;
    }
  }
  rig.allow = () => { rig.allowed = true; for (const go of rig.waiting.splice(0)) go(); };
  let next = 0;
  rig.sound = createSound({ Context, storage: store(prefs), now: () => rig.time, later: (fn, ms) => (rig.timers.set(++next, [fn, ms]), next), cancel: (id) => rig.timers.delete(id) });
  rig.doze = () => { for (const [id, [fn, ms]] of rig.timers) if (ms === 5000) { rig.timers.delete(id); fn(); } };
  return rig;
}
const settle = () => new Promise((done) => setImmediate(done));

test('un moteur refusé n’empile rien : ce qui a attendu est oublié', async () => {
  const rig = gated('{"music":true}');
  rig.sound.unlock();
  rig.sound.music('tavern');
  for (let i = 0; i < 4; i++) {
    rig.sound.play('alert');
    rig.time += 1500;
    await settle();
  }
  assert.equal(rig.made.length, 0);
  rig.allow();
  await settle();
  // Seule la musique en cours démarre, une fois.
  assert.equal(rig.made.length, notes(TRACKS.tavern));
});

test('le son demandé par le geste lui-même n’est pas perdu', async () => {
  const rig = gated(null);
  rig.sound.unlock();
  rig.sound.play('door');
  rig.allow();
  await settle();
  assert.equal(rig.made.length, notes(SFX.door));
});

test('sans musique, le moteur s’endort après les notes puis se réveille pour la suivante', async () => {
  const rig = gated(null);
  rig.allowed = true;
  rig.sound.unlock();
  await settle();
  rig.sound.play('alert');
  rig.doze();
  assert.equal(rig.context.state, 'suspended');
  rig.sound.play('alert');
  await settle();
  assert.equal(rig.context.state, 'running');
  assert.equal(rig.made.length, 2 * notes(SFX.alert));
});

test('une boucle empêche la veille, et la musique revient après un endormissement', async () => {
  const rig = gated(null);
  rig.allowed = true;
  rig.sound.unlock();
  await settle();
  rig.doze();
  assert.equal(rig.context.state, 'suspended');
  rig.sound.set({ music: true });
  rig.sound.music('map');
  await settle();
  assert.equal(rig.made.length, notes(TRACKS.map));
  rig.doze();
  assert.equal(rig.context.state, 'running');
});

test('des réglages changés ailleurs sont relus', () => {
  let kept = '{"music":true}';
  const { sound, timers } = fake(null, { storage: { getItem: () => kept, setItem() {} } });
  sound.unlock();
  sound.music('map');
  kept = '{"music":false,"sfx":false}';
  sound.reload();
  assert.deepEqual(sound.prefs, { sfx: false, music: false, volume: 0.5 });
  assert.equal([...timers].length <= 1, true);
});
