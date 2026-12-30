# Agent Desk : grille et niveaux, plan

**Spec:** `docs/superpowers/specs/2026-12-30-agent-desk-niveaux-design.md`. Mêmes contraintes que le premier plan ; aucun commit sans accord.

1. **`src/usage.js`** : `createUsageReader({ root })` → `read(sessionId): Promise<{ tokens, context }>`. Fichiers trouvés par identifiant sous `root` (jamais par un chemin reçu), lecture incrémentale, une réponse comptée une fois, sous-agents compris.
2. **`src/pets.js`** : `progressFor(tokens)` → `{ level, stage, into, needed }` ; `createPetStore({ path })` → `update(id, tokens)`, `place(ids)`, `save()`.
3. **`src/tracker.js`** : relie 1 et 2 au registre par `registry.annotate(id, { pet, context, slot })`.
4. **Registre et installation** : `mood` et `subagents` par session ; hooks `SubagentStart`, `SubagentStop`, `PreCompact` en plus.
5. **Page** : grille 4×4, pages, vues « Tous » / « Besoin de toi », fiche au clic, personnages 16×16 par allure et activité, chapeau par dossier.
6. **Vérification** : `npm test`, essai navigateur avec de faux agents, relecture.
