# Équipement des héros — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** acheter des armes, boucliers et compagnons avec les pièces, les faire porter aux héros, et les voir compter en duel.

**Architecture:** un catalogue pur dans `public/gear.js`, partagé par la page et le desk comme `shop.js`. Le magasin existant (`src/pets.js`) garde les achats et ce que porte chaque projet ; le desk joint `gear` à chaque agent envoyé à la page.

**Tech Stack:** Node ≥ 22 ESM, `node:test`, aucune dépendance ; `codex-imagegen` et `ffmpeg` pour la planche d'images seulement.

**Spec:** `docs/superpowers/specs/2027-01-01-equipement-design.md`

## Global Constraints

- Prix, seuils de boss et effets : le tableau « Règles » de la spec, mot pour mot.
- Commentaires en français, identifiants en anglais.
- Aucun commit ni push sans l'accord explicite de l'utilisateur : chaque tâche s'arrête sur des tests verts, le commit est proposé à la fin.
- Travailler sur une branche `equipement`, pas sur `main`.

## Review Focus

- `pets.json` d'avant cette version (sans `gear` ni `bosses`) : il se charge, les boss déjà présents dans les journaux comptent.
- Un journal effacé (au-delà de 100) ne fait pas baisser le nombre de boss.
- `/api/equip` avec un objet non possédé, un emplacement faux ou un projet vide ou `__proto__` : refusé, rien ne change.
- Un objet déjà porté ailleurs et équipé ici : il quitte l'autre projet.
- Bouclier plus fort que le coup : 1 dégât, jamais 0.

---

### Task 1: La planche des neuf objets

**Files:** Create `public/equip.webp` ; Modify `src/server.js` (liste `FILES`), `test/server.test.js` (liste des chemins servis).

**Interfaces:** Produces `equip.webp`, 1440×160, fond transparent, neuf cases de 160 px dans l'ordre du tableau de la spec.

- [ ] **Step 1:** Générer dans le scratchpad (1 image, 2 reprises au plus), `codex-imagegen … --size 1024x1024` : « Pixel art game item sheet, 3 by 3 grid of evenly spaced items on a perfectly flat solid #FF00FF background, no shadows, no text, same style as a cozy RPG tavern, thick dark outlines. Row 1: short iron sword, war axe, glowing blue rune blade. Row 2: round wooden shield, steel kite shield, ornate golden aegis. Row 3: small brown owl sitting, grey wolf sitting, orange phoenix. Each item centered in its cell with generous padding. »
- [ ] **Step 2:** Avec `ffmpeg` : retirer le fond (`colorkey`), découper les neuf cases, les aligner en une rangée, écrire en WebP avec transparence.
- [ ] **Step 3:** Regarder le résultat : neuf objets entiers, aucune frange rose.
- [ ] **Step 4:** Ajouter `/equip.webp` au test des fichiers servis, le voir échouer, l'ajouter à `FILES`, `npm test` vert.

### Task 2: Catalogue et magasin

**Files:** Create `public/gear.js`, `test/gear.test.js` ; Modify `src/pets.js`, `test/shop.test.js`, `src/server.js` et `test/server.test.js` (servir `/gear.js`).

**Interfaces:** Produces
- `SLOTS = ['weapon', 'shield', 'companion']`
- `GEAR: {id, slot, name, price, bosses, bonus}[]` avec les ids `shortsword, axe, runeblade, woodshield, steelshield, aegis, owl, wolf, phoenix`
- `bossesOf(quests): number` (quêtes `done` dont `lootFor(q).rarity !== 'common'`)
- `gearBonus(gear): {attack, guard, heal}` pour `gear = {weapon?, shield?, companion?}`
- magasin : `buy(id): boolean`, `equip(project, slot, id|null): boolean`, `gearOf(project): gear`, `tavern()` rend en plus `bosses: number` et `gear: {[project]: gear}`

- [ ] **Step 1: tests**

```js
// test/gear.test.js
assert.deepEqual(gearBonus({ weapon: 'axe', shield: 'woodshield', companion: 'phoenix' }), { attack: 2, guard: 1, heal: 3 });
assert.deepEqual(gearBonus(undefined), { attack: 0, guard: 0, heal: 0 });
assert.equal(bossesOf([quest(1), quest(5), quest(20), quest(20, { done: false })]), 2); // minutes

// test/shop.test.js
assert.equal(store.buy('axe'), false, 'trois boss exigés');
assert.equal(store.equip('site', 'weapon', 'shortsword'), false, 'pas possédée');
store.buy('shortsword');
assert.equal(store.equip('site', 'shield', 'shortsword'), false);
assert.equal(store.equip('', 'weapon', 'shortsword'), false);
assert.equal(store.equip('__proto__', 'weapon', 'shortsword'), false);
assert.equal(store.equip('site', 'weapon', 'shortsword'), true);
store.equip('api', 'weapon', 'shortsword');
assert.deepEqual([store.gearOf('site'), store.gearOf('api')], [{}, { weapon: 'shortsword' }]);
assert.equal(store.equip('api', 'weapon', null), true);
```

Plus : `equip` et `bosses` survivent à `save()` et à un rechargement ; un fichier sans `gear` se charge ; les boss restent comptés après l'effacement des journaux.

- [ ] **Step 2:** Les voir échouer.
- [ ] **Step 3:** Écrire le code. `entry.bosses` se tient à jour dans `keepQuests` comme `entry.coins` ; `tavern.gear` se range dans `@tavern`.
- [ ] **Step 4:** `npm test` vert.

### Task 3: Le desk

**Files:** Modify `src/server.js`, `src/remote.js`, `bin/agent-desk.js`, `test/server.test.js`, `test/remote.test.js`.

**Interfaces:** Consumes le magasin de la tâche 2. Produces
- `startServer({ …, equip, gearOf })`
- `POST /api/equip {project, slot, item}` → `{ok, ...tavern()}`, puis diffusion aux écrans
- chaque agent du flux porte `gear` (`gearOf` du nom de dossier de son `cwd`, le même nom que `quest.project`)

- [ ] **Step 1:** Tests : la route exige le jeton, renvoie la taverne, l'agent du flux porte `gear` après l'appel ; `equip` ajouté à `ACTIONS` et `ALLOWED` du test distant.
- [ ] **Step 2:** Les voir échouer.
- [ ] **Step 3:** Écrire le code et le branchement dans `bin/agent-desk.js`.
- [ ] **Step 4:** `npm test` vert.

### Task 4: Armurerie, fiche et dessin

**Files:** Modify `public/shop-view.js`, `public/app.js`, `public/tavern.js`, `public/gear.js`, `public/style.css`, `README.md`.

**Interfaces:** Consumes `GEAR`, `SLOTS`, `agent.gear`, `/api/equip`. Produces `drawGear(canvas, id)` dans `public/gear.js`.

- [ ] **Step 1:** Boutique : onglets « Décorations » et « Armurerie » ; un objet verrouillé affiche « 🔒 3 boss » et son bouton est désactivé.
- [ ] **Step 2:** Fiche : section « Équipement », une ligne par emplacement, un bouton par objet possédé (appuyer sur l'objet porté le retire) ; sans objet : « Achète à l'armurerie de la taverne. »
- [ ] **Step 3:** Taverne et fiche : arme à droite du héros, bouclier à gauche, compagnon à ses pieds, sans cacher le nom, le sac ni les robots.
- [ ] **Step 4:** README, section « La partie RPG » : l'armurerie et son tableau.
- [ ] **Step 5:** Vérifier dans le navigateur avec un desk de démonstration, en 375 px et en grand : acheter, équiper, retirer, voir l'objet. `npm test` vert.

### Task 5: Le duel

**Files:** Modify `public/duel.js`, `test/duel.test.js`.

**Interfaces:** Consumes `gearBonus`. Produces `newDuel(potions, random, bonus = {attack: 0, guard: 0, heal: 0})`.

- [ ] **Step 1: tests**

```js
const armed = (intent, bonus, extra = {}) => ({ ...newDuel(1, fixed(0), bonus), intent, ...extra });
assert.equal(playTurn(armed('hit', { attack: 3, guard: 0, heal: 0 }), 'strike', fixed(0)).foeHp, FOES[0].hp - 9);
assert.equal(playTurn(armed('heavy', { attack: 2, guard: 0, heal: 0 }), 'parry', fixed(0)).foeHp, FOES[0].hp - 10);
assert.equal(playTurn(armed('hit', { attack: 0, guard: 9, heal: 0 }), 'strike', fixed(0)).hp, HERO_HP - 1);
assert.equal(playTurn(armed('rest', { attack: 0, guard: 0, heal: 2 }, { hp: 10 }), 'strike', fixed(0)).hp, 12);
```

- [ ] **Step 2:** Les voir échouer.
- [ ] **Step 3:** Écrire le code ; le champion prend `gearBonus(chosen.gear)` au début du duel ; le soin du compagnon s'ajoute à `fx.healed`, jamais au-delà de `HERO_HP`.
- [ ] **Step 4:** `npm test` vert, puis un duel dans le navigateur.
