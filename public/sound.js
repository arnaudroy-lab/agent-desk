// Les sons « puce 8 bits » : des notes écrites ici et jouées par le navigateur, sans aucun fichier audio.

// Hauteurs des notes : la lettre et l'octave, « x » pour un dièse.
const STEPS = { C: -9, Cx: -8, D: -7, Dx: -6, E: -5, F: -4, Fx: -3, G: -2, Gx: -1, A: 0, Ax: 1, B: 2 };
const hz = (name) => (name === '-' ? 0 : Math.round(440 * 2 ** ((STEPS[name.slice(0, -1)] + 12 * (name.at(-1) - 4)) / 12)));
// « C4 E4 - G4 » : des notes d'une même durée, « - » pour un silence.
const tune = (line, seconds, shape = 'square') => line.split(' ').map((name) => [hz(name), seconds, shape]);

export const SFX = {
  hit: tune('A3 E3', 0.05),
  parry: tune('E5 B5', 0.05, 'triangle'),
  hurt: tune('E3 C3 A2', 0.07, 'sawtooth'),
  potion: tune('C5 E5 G5 C6', 0.07, 'triangle'),
  win: [...tune('C5 E5 G5', 0.11), ...tune('C6', 0.4)],
  lose: [...tune('G4 E4 C4', 0.18, 'triangle'), ...tune('A3', 0.5, 'triangle')],
  buy: tune('B5 E6', 0.08),
  sell: tune('E6 B5', 0.08),
  door: tune('C4 G4 C5', 0.06, 'triangle'),
  level: [...tune('G4 C5 E5 G5', 0.09), ...tune('E5 G5', 0.16)],
  alert: tune('A5 - A5 - E6', 0.09),
};

// Trois airs originaux, joués en boucle.
export const TRACKS = {
  // La taverne : posée, en do majeur.
  tavern: tune('E4 G4 C5 G4 A4 G4 E4 - F4 A4 D5 A4 G4 E4 C4 - E4 G4 C5 E5 D5 C5 A4 - B4 G4 A4 B4 C5 - - -', 0.24, 'triangle'),
  // La carte : une marche, en sol majeur.
  map: tune('G4 - D4 G4 B4 - A4 G4 E4 - G4 C5 B4 A4 D4 - G4 - B4 D5 E5 D5 B4 - C5 B4 A4 Fx4 G4 - - -', 0.2, 'triangle'),
  // Le duel : vive, en la mineur.
  duel: tune('A4 A4 E5 A4 G4 A4 C5 E5 F4 F4 C5 F4 E4 Gx4 B4 D5 A4 C5 E5 A5 G5 E5 C5 A4 F5 D5 B4 Gx4 A4 - A4 -', 0.14),
};

// Les effets d'un tour : d'abord le geste du héros, puis ce qu'il a coûté, puis l'issue.
export function turnSounds({ fx, over }) {
  const sounds = [];
  if (fx.action === 'parry' || fx.action === 'riposte' || fx.action === 'anvil') sounds.push('parry');
  if (fx.action === 'potion' || fx.action === 'breath' || fx.action === 'rally') sounds.push('potion');
  if (fx.dealt) sounds.push('hit');
  if (fx.taken) sounds.push('hurt');
  if (over) sounds.push(over === 'won' ? 'win' : 'lose');
  return sounds;
}

const KEY = 'desk-sound';
const ORIGIN = { sfx: true, music: false, volume: 0.5 };

export function readPrefs(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage?.getItem(KEY) ?? 'null');
  } catch {
    // Illisible : on repart des réglages d'origine.
  }
  return {
    sfx: typeof saved?.sfx === 'boolean' ? saved.sfx : ORIGIN.sfx,
    music: typeof saved?.music === 'boolean' ? saved.music : ORIGIN.music,
    volume: Number.isFinite(saved?.volume) ? Math.min(1, Math.max(0, saved.volume)) : ORIGIN.volume,
  };
}

// Les ondes carrées percent : tout reste bas, la musique plus encore que les effets.
const SFX_LEVEL = 0.2;
const MUSIC_LEVEL = 0.08;

// Un moteur laissé en marche empêche le Mac de se mettre en veille : on l'endort après les dernières notes.
const DOZE_MS = 5000;
// Un son réclamé depuis plus longtemps que cela n'a plus de sens : il est oublié plutôt qu'empilé.
const FRESH_MS = 500;

export function createSound({ Context, storage, visible = () => true, now = Date.now, later = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id) }) {
  const prefs = readPrefs(storage);
  let context = null;
  let wanted = null; // la musique que demande la vue
  let loop = null; // { track, out, timer } de celle qui joue
  let nap = null; // le minuteur de la mise en veille
  let dozing = false; // endormi par nous : on peut le réveiller sans geste

  const running = () => context.state === 'running';
  function doze() {
    cancel(nap);
    nap = later(() => {
      if (loop || !running()) return;
      dozing = true;
      context.suspend?.();
    }, DOZE_MS);
  }
  // Tout de suite si le moteur tourne, sinon dès son réveil, à condition que ce soit encore d'actualité.
  function awake(then) {
    if (running()) return then();
    const asked = now();
    context.resume()?.then(() => {
      if (running() && now() - asked < FRESH_MS) then();
    }, () => {});
  }
  const sing = (names) => awake(() => {
    let at = context.currentTime;
    const out = output(SFX_LEVEL);
    for (const name of names) at += schedule(SFX[name], out, at);
    doze();
  });

  function schedule(list, out, start) {
    let at = start;
    for (const [frequency, seconds, shape] of list) {
      if (frequency) {
        const osc = context.createOscillator();
        const envelope = context.createGain();
        osc.type = shape;
        osc.frequency.value = frequency;
        // Attaque et chute courtes : une note coupée net claque.
        envelope.gain.setValueAtTime(0, at);
        envelope.gain.linearRampToValueAtTime(1, at + 0.01);
        envelope.gain.linearRampToValueAtTime(0, at + seconds);
        osc.connect(envelope);
        envelope.connect(out);
        osc.start(at);
        osc.stop(at + seconds);
      }
      at += seconds;
    }
    return at - start;
  }

  function output(level) {
    const node = context.createGain();
    node.gain.value = level * prefs.volume;
    node.connect(context.destination);
    return node;
  }

  function stop() {
    if (!loop) return;
    cancel(loop.timer);
    // Débranchée : les notes déjà programmées ne s'entendent plus.
    loop.out.disconnect();
    loop = null;
    doze();
  }

  function refresh() {
    const track = context && prefs.music && visible() ? wanted : null;
    if (loop && loop.track === track) return;
    stop();
    if (!track) return;
    if (!running()) {
      // Refusé par le navigateur : le prochain geste relancera. Redemander à chaque image ne ferait qu'empiler.
      if (dozing) {
        dozing = false;
        context.resume()?.then(refresh, () => {});
      }
      return;
    }
    cancel(nap);
    const current = (loop = { track, out: output(MUSIC_LEVEL) });
    const again = () => {
      // Une fenêtre cachée entre deux tours se tait au tour suivant.
      if (!visible() || !running()) return stop();
      const length = schedule(TRACKS[track], current.out, context.currentTime + 0.05);
      current.timer = later(again, length * 1000);
    };
    again();
  }

  return {
    // Les navigateurs refusent tout son avant un geste : le moteur naît à ce moment-là.
    unlock() {
      if (!Context) return;
      context ??= new Context();
      dozing = false;
      const ready = () => {
        refresh();
        if (!loop) doze();
      };
      if (running()) ready();
      else context.resume()?.then(ready, () => {});
    },
    play(name) {
      if (!context || !prefs.sfx || !SFX[name]) return;
      sing([name]);
    },
    // Les effets d'un même tour s'enchaînent, au lieu de se couvrir.
    playAll(names) {
      if (!context || !prefs.sfx || !names.length) return;
      sing(names);
    },
    music(track) {
      wanted = track;
      refresh();
    },
    // Les réglages ont changé hors de cette page (l'autre fenêtre de l'app Mac).
    reload() {
      Object.assign(prefs, readPrefs(storage));
      stop();
      refresh();
    },
    get prefs() {
      return { ...prefs };
    },
    set(partial) {
      Object.assign(prefs, partial);
      try {
        storage?.setItem(KEY, JSON.stringify(prefs));
      } catch {
        // Stockage refusé (navigation privée) : le choix vaut pour cette page.
      }
      // Le volume se fixe à la naissance de la boucle : on la relance.
      stop();
      refresh();
    },
  };
}
