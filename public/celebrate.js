// Les montées de niveau : repérées par la page en comparant deux envois du desk, puis fêtées quelques secondes.
export const PARTY_MS = 8000;
// L'évolution, au début de la fête : l'ancien et le nouveau héros alternent.
const EVOLVE_MS = 2400;
const BLINK_MS = 300;

export function createLevelWatch({ now = Date.now } = {}) {
  const seen = new Map(); // id → dernier niveau connu
  const parties = new Map();
  return (agents) => {
    for (const { id, pet } of agents) {
      if (!pet) continue;
      const before = seen.get(id);
      // Des tokens en plus : sinon c'est un barème modifié dans les réglages.
      if (before && pet.level > before.level && pet.tokens > before.tokens) {
        parties.set(id, { level: pet.level, stage: pet.stage, from: pet.stage === before.stage ? null : before.stage, at: now() });
      }
      seen.set(id, { level: pet.level, tokens: pet.tokens, stage: pet.stage });
    }
    for (const [id, party] of parties) if (now() - party.at >= PARTY_MS) parties.delete(id);
    return parties;
  };
}

// La même Map revient à chaque appel : on reconnaît une fête neuve à son objet, créé une fois par niveau gagné.
export function createPartyBell() {
  const rung = new WeakSet();
  return (parties) => {
    const fresh = [...parties.values()].filter((party) => !rung.has(party));
    for (const party of fresh) rung.add(party);
    return fresh.length > 0;
  };
}

export function partyStage(party, stage, now = Date.now()) {
  if (!party?.from) return stage;
  const elapsed = now - party.at;
  return elapsed < EVOLVE_MS && Math.floor(elapsed / BLINK_MS) % 2 === 0 ? party.from : stage;
}
