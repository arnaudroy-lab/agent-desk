# Sons rétro Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Donner au jeu des effets et des musiques 8 bits créés par le code, réglables.

**Architecture:** `public/sound.js` contient les notes (données pures, testables) et un petit moteur Web Audio dont le contexte est injecté. Les vues existantes appellent `sound.play(nom)` ; `app.js` choisit la musique d'après la vue affichée.

**Tech Stack:** Web Audio, `node:test`, aucune dépendance.

**Spec:** `docs/superpowers/specs/2027-01-02-sons-retro-design.md`

## Global Constraints

- Aucun fichier audio, aucune dépendance ; airs originaux.
- Réglages dans `localStorage`, clé `desk-sound` : `{ sfx: true, music: false, volume: 0.5 }` par défaut.
- Aucun `AudioContext` créé avant un premier `pointerdown` ou `keydown`.
- Commentaires en français expliquant le pourquoi ; identifiants en anglais.
- Tout nouveau fichier de `public/` s'ajoute à `FILES` (`src/server.js`) et à la liste servie de `test/server.test.js`.
- Pas de commit sans l'accord d'Arnaud.

## Review Focus

- `localStorage` absent, illisible ou JSON abîmé : les valeurs par défaut, sans erreur.
- Navigateur sans `AudioContext` : l'interface marche, muette.
- Fenêtre cachée ou sans focus (popup fermé, deux fenêtres ouvertes) : la musique se tait, une seule joue.
- Rendu répété de la même vue : la boucle ne repart pas du début et ne se superpose pas.
- Plusieurs alertes ou niveaux au même rendu : un seul signal.

---

### Task 1: Le moteur et les notes

**Files:**
- Create: `public/sound.js`, `test/sound.test.js`
- Modify: `src/server.js`, `test/server.test.js`

**Interfaces:**
- Produces:
  - `SFX: Record<string, Note[]>` avec les clés `hit, parry, hurt, potion, win, lose, buy, sell, door, level, alert` ; `Note = [fréquence Hz (0 = silence), durée s, forme?]`.
  - `TRACKS: Record<'tavern'|'map'|'duel', Note[]>`.
  - `turnSounds({ fx, over }): string[]` — les effets d'un tour de duel.
  - `readPrefs(storage): { sfx, music, volume }`.
  - `createSound({ Context, storage, visible = () => true }): { unlock(), play(name), music(track | null), prefs, set(partial) }`.

- [ ] **Step 1: tests** dans `test/sound.test.js` : chaque entrée de `SFX` et `TRACKS` n'a que des notes de durée > 0 ; `readPrefs` avec stockage vide, `null`, `'{abîmé'` → défauts ; `turnSounds({ fx: { action: 'parry', dealt: 8, taken: 0, healed: 0 } })` contient `parry` ; `over: 'won'` contient `win`, `'lost'` contient `lose`. Avec un faux `Context` qui compte les oscillateurs : rien avant `unlock()` ; `play('hit')` en crée `SFX.hit.length` ; aucun si `sfx: false` ; `music('map')` deux fois ne double pas ; `visible: () => false` n'en crée aucun pour la musique ; sans `Context`, aucun appel ne lève d'erreur.
- [ ] **Step 2:** `node --test test/sound.test.js` → FAIL.
- [ ] **Step 3: code.** Un oscillateur par note avec une enveloppe de gain courte (sans clic) ; la boucle se reprogramme à la fin de l'air et s'arrête net au changement de piste (un `GainNode` propre à la musique, débranché).
- [ ] **Step 4:** ajouter `/sound.js` à `FILES` et au test servi ; `npm test` → PASS.

### Task 2: Les effets et la musique dans les vues

**Files:**
- Modify: `public/app.js`, `public/duel.js`, `public/shop-view.js`, `public/world.js`

**Interfaces:**
- Consumes: `createSound`, `turnSounds`.
- `createDuel`, `createShop`, `createWorld` reçoivent `sound` (défaut `{ play() {} }`).

- [ ] **Step 1:** `app.js` crée le moteur (`Context: window.AudioContext ?? window.webkitAudioContext`, `visible: () => document.visibilityState === 'visible' && document.hasFocus()`), le déverrouille au premier `pointerdown`/`keydown`.
- [ ] **Step 2:** duel : `turnSounds(state)` dans `play` ; boutique : `buy` / `sell` seulement si le desk accepte ; carte : `door` en entrant dans un lieu ou une arène ; `app.js` : un `alert` si `newAlerts` rend au moins une alerte, un `level` si un niveau vient d'être gagné.
- [ ] **Step 3:** musique, après chaque `render()` et au changement de visibilité ou de focus : `duel` si un duel est affiché, sinon `map` si la carte ou un de ses lieux l'est, sinon `tavern` en salle, sinon `null`. Exposer `opened` là où il manque.
- [ ] **Step 4:** `npm test` → PASS.

### Task 3: L'onglet Son et la vérification

**Files:**
- Create: `public/sound-pane.js`
- Modify: `public/app.js` (`openConfig`), `public/style.css`, `src/server.js`, `test/server.test.js`, `README.md`

**Interfaces:**
- Produces: `createSoundPane({ el, sound }): { pane, load() }`, comme `createPhonePane`.

- [ ] **Step 1:** onglet `sound` / « Son » : deux cases (Effets, Musique) et un curseur de volume, appliqués aussitôt (pas de bouton Enregistrer).
- [ ] **Step 2:** README : une section « Son ».
- [ ] **Step 3:** vérifier dans un navigateur : cases, persistance après rechargement, musique qui change avec la vue et se tait fenêtre cachée, aucune erreur en console, largeur 375 px. Dire que le rendu à l'oreille reste à juger par Arnaud.
