# Codex et Cursor : plan

Conception : [../specs/2026-12-31-codex-cursor-design.md](../specs/2026-12-31-codex-cursor-design.md)

1. `src/adapters.js` + `test/adapters.test.js` : événements et réponses des deux outils.
2. `src/registry.js`, `src/pets.js`, `src/tracker.js`, `src/hooks.js`, `src/server.js`,
   `bin/agent-desk-hook.js` : outil de chaque agent, tokens, retrait après 30 min, relais.
3. `src/install-tools.js`, `bin/agent-desk.js` : `install|uninstall codex|cursor`.
4. `public/` : nom de l'outil, personnage par outil s'il est fourni.
5. Essai de bout en bout sur un port d'essai, README.
