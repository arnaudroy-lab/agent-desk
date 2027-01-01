// Passage d'une grille à l'autre : +1 pour la suivante, -1 pour la précédente, 0 si le geste ne compte pas.
const DISTANCE = 50;
const QUIET_MS = 300;

export const swipeStep = (dx, dy) => (Math.abs(dx) >= DISTANCE && Math.abs(dx) > Math.abs(dy) ? -Math.sign(dx) : 0);

// Un pavé tactile envoie des dizaines d'événements, inertie comprise : une page par geste.
export function createWheelPager(now = Date.now) {
  let total = 0;
  let last = -Infinity;
  let done = false;
  return (dx, dy) => {
    if (Math.abs(dx) <= Math.abs(dy)) return 0;
    if (now() - last > QUIET_MS) {
      total = 0;
      done = false;
    }
    last = now();
    total += dx;
    if (done || Math.abs(total) < DISTANCE) return 0;
    done = true;
    return Math.sign(total);
  };
}

// Le clic qui suit un glissement ne doit rien ouvrir. Entrée et Espace produisent aussi un clic,
// reconnaissable à son compteur nul : lui doit toujours passer.
export function createClickGuard() {
  let swiped = false;
  return {
    swipe: (step) => (swiped = step !== 0),
    swallows(event) {
      const swallow = swiped && event.detail !== 0;
      swiped = false;
      return swallow;
    },
  };
}
