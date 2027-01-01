# Vente du butin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Faire du butin une décision : un objet se vend à la boutique (pièces) ou se garde (potion en duel).

**Architecture:** Le magasin (`src/pets.js`) retient les objets vendus par session et une date-pivot `sellFrom` (la première lecture après la mise à jour). Tout objet terminé avant elle est « déjà encaissé » : il garde ses pièces et reste au sac. Après elle, un objet ne rapporte qu'une fois vendu. Le serveur décore chaque agent d'un champ `loot` (`{ sold, since }`) comme il le fait pour `gear`, et `bagOf` s'en sert pour retirer les objets vendus.

**Tech Stack:** Node (modules ES, `node:test`), front en JS sans build.

**Spec:** `docs/superpowers/specs/2027-01-02-vente-butin-design.md`

## Global Constraints

- Commentaires en français, expliquant le pourquoi ; identifiants en anglais (CLAUDE.md).
- Valeurs : commun 1, rare 3, légendaire 10 pièces (`VALUE` de `public/shop.js`, inchangé).
- Potions en duel : `min(3, 1 + objets non communs du sac)` (`potionsFor`, inchangé) : un objet vendu n'y compte plus.
- Les pièces déjà gagnées ne bougent pas : `entry.coins` et `tavern.spent` restent tels quels.
- Le serveur calcule lui-même la valeur d'une vente ; la page n'envoie que l'identité de l'objet.
- Ne jamais lancer `git commit` sans l'accord d'Arnaud : les étapes « Préparer le commit » s'arrêtent à montrer la commande. Le dépôt contient déjà beaucoup de changements non commités : ajouter les fichiers par chemin.
- Aucun secret dans le code ni la doc.

## Review Focus

- Vendre deux fois le même objet : la seconde vente est refusée et ne rapporte rien.
- Vendre un objet encaissé (avant `sellFrom`), une quête abandonnée ou en cours : refusé.
- Une session inconnue, ou une `started` qui ne correspond à aucune quête : refusé sans erreur.
- Relancer le desk après une vente : pièces et sac restent identiques.
- Un desk déjà utilisé avant la mise à jour : le solde de pièces ne change pas à la première lecture.
- Un objet rare vendu retire bien sa potion au duel suivant.

---

## File Structure

- `public/loot.js` : identité d'un objet, retrait des vendus, drapeau `sellable`.
- `public/shop.js` : `valueOf(item)`.
- `src/pets.js` : `sellFrom`, `sold`, `sales`, `sell`, `sellCommons`, `lootOf`, pièces d'avant.
- `src/server.js` + `bin/agent-desk.js` : route `/api/sell`, décoration `loot`.
- `public/app.js`, `public/shop-view.js`, `public/style.css` : valeur dans le sac, onglet « Butin ».
- `README.md` : sections Butin et Boutique.

### Task 1: Le sac sait ce qui est vendu et ce qui se vend

**Files:**
- Modify: `public/loot.js`, `public/shop.js`
- Test: `test/loot.test.js`

**Interfaces:**
- Produces: `lootFor(quest)` renvoie en plus `id: quest.startedAt`. `bagOf(agent)` ne renvoie plus les objets dont `id` est dans `agent.loot?.sold` et ajoute `sellable: boolean` (`item.at >= agent.loot.since` ; faux sans `agent.loot`). `valueOf(item: { rarity }): number` dans `public/shop.js`.

- [ ] **Step 1: Write the failing tests** dans `test/loot.test.js` (`quest(...)` existe, `startedAt: 0` par défaut : passer des `startedAt` distincts) :
  - `'un objet vendu quitte le sac'` : `agent = { quests: [quest({ startedAt: 1 }), quest({ startedAt: 2 })], loot: { sold: [1], since: 0 } }` ; `bagOf(agent).map((i) => i.id)` égale `[2]`.
  - `'seuls les objets postérieurs à la mise en place se vendent'` : `endedAt` 60_000 avec `since: 100_000` → `sellable === false` ; avec `since: 0` → `true` ; sans `loot` → `false`.
  - dans `test/shop.test.js`, `'la valeur d'un objet suit sa rareté'` : `valueOf({ rarity: 'common' }) === 1`, rare 3, légendaire 10.
- [ ] **Step 2: Run** `node --test test/loot.test.js test/shop.test.js` ; attendu : FAIL (`valueOf` absent, `id` indéfini).
- [ ] **Step 3: Implement** `valueOf` (réutilisé par `coinsOf`) dans `public/shop.js` ; `id` dans `lootFor` ; filtre et `sellable` dans `bagOf` (`public/loot.js`). Commentaire : la vente se lit dans la décoration du serveur, le journal des quêtes restant intact.
- [ ] **Step 4: Run** les deux fichiers ; attendu : PASS.
- [ ] **Step 5: Préparer le commit** (à montrer, ne pas exécuter) : `git add -- public/loot.js public/shop.js test/loot.test.js test/shop.test.js && git commit -m "feat: retire du sac les objets vendus" -- <mêmes chemins>`

### Task 2: Le magasin vend et se souvient

**Files:**
- Modify: `src/pets.js`
- Test: `test/shop.test.js`

**Interfaces:**
- Consumes: `lootFor`, `valueOf` (Task 1).
- Produces sur le magasin : `sell(id: string, started: number): boolean`, `sellCommons(): number` (nombre d'objets vendus), `lootOf(id: string): { sold: number[], since: number }`. `tavern().coins` inclut les ventes.

- [ ] **Step 1: Write the failing tests** dans `test/shop.test.js` (helpers `temp`, `quest(startedAt, minutes, more)`, `createPetStore({ path, now })` ; `now` fixe pour maîtriser `sellFrom`) :
  - `'un objet d'avant la mise en place est déjà encaissé'` : magasin avec `now: () => 1e9` ; `keepQuests('s', [quest(0, 20)])` (terminée avant 1e9) ; `coins === 10`, `sell('s', 0) === false`.
  - `'un objet d'après se vend une seule fois'` : quête `quest(2e9, 20)` (20 minutes : légendaire, 10 pièces) ; avant vente `coins` inchangé ; `sell('s', 2e9) === true`, `coins` +10 ; `sell('s', 2e9) === false` ; `lootOf('s').sold` égale `[2e9]`.
  - `'refus : session inconnue, quête abandonnée, quête en cours'` : trois `sell` → `false`, `coins` inchangé.
  - `'tout vendre les communs laisse rares et légendaires'` : trois quêtes d'après (1 min, 5 min, 20 min) ; `sellCommons() === 1`, `coins` +1 ; les deux autres restent hors de `lootOf(..).sold`.
  - `'vente et pivot se gardent après redémarrage'` : `save()`, rouvrir avec un `now` plus tardif ; `lootOf` et `coins` identiques, `since` inchangé.
  - `'les pièces d'un desk ancien ne bougent pas'` : écrire à la main un `pets.json` sans `sellFrom` avec une session `{ quests: [quest(0, 20)] }` ; `coins === 10` avant et après `keepQuests` d'une même quête.
- [ ] **Step 2: Run** `node --test test/shop.test.js` ; attendu : FAIL.
- [ ] **Step 3: Implement** dans `src/pets.js` :
  - `tavern` reçoit `sold: {}` et `sales: 0` par défaut ; `sellFrom` posé à `now()` s'il manque (et `dirty = true`), une fois `dirty` déclaré.
  - `legacy(quests)` : les quêtes terminées avant `tavern.sellFrom` ; l'utiliser à la place de `coinsOf(x)` aux quatre endroits qui alimentent `entry.coins` (`tavern()`, `keepQuests`, le nettoyage des vieux journaux). Commentaire : ce qui est postérieur ne paie qu'à la vente.
  - `sell`, `sellCommons` partagent une fonction interne qui vérifie : quête trouvée dans `pets.get(id)?.quests`, `lootFor` non nul, `item.at >= sellFrom`, pas déjà vendue ; puis enregistre `startedAt` dans `tavern.sold[id]` (accès par `Object.hasOwn`), ajoute `valueOf(item)` à `tavern.sales`, `dirty = true`.
  - `tavern().coins = earned + sales + bonus - spent`.
- [ ] **Step 4: Run** `node --test test/shop.test.js test/pets.test.js` ; attendu : PASS (les tests existants de pièces restent verts : leurs quêtes datent d'avant `now`).
- [ ] **Step 5: Préparer le commit** : `feat: vend le butin et garde la liste des objets vendus` (`src/pets.js`, `test/shop.test.js`).

### Task 3: Le serveur expose la vente

**Files:**
- Modify: `src/server.js`, `bin/agent-desk.js`
- Test: `test/server.test.js`

**Interfaces:**
- Consumes: `store.sell`, `store.sellCommons`, `store.lootOf` (Task 2).
- Produces : `POST /api/sell` avec `{ id, started }` ou `{ commons: true }`, réponse `{ ok, ...tavern() }` ; chaque agent du flux porte `loot: { sold, since }`.

- [ ] **Step 1: Write the failing tests** dans `test/server.test.js`, sur le modèle de `/api/buy` (l. 215-226) :
  - `'/api/sell vend un objet ou tous les communs'` : `sell: (id, started) => …`, `sellCommons: () => 2`, `tavern: () => ({ coins: 3 })` ; `ask('/api/sell', { id: 's', started: 5 })` renvoie `{ ok: true, coins: 3 }` et `sell` a reçu `('s', 5)` ; avec `{ commons: true }` ok vrai ; un `sell` qui renvoie `false` donne `ok: false` ; sans jeton → 401.
  - `'les agents portent leur butin vendu'` : `lootOf: (id) => ({ sold: [1], since: 9 })` ; le flux d'un agent contient `loot: { sold: [1], since: 9 }` (voir le test `gearOf`, l. 320).
  - `started` non numérique (`"x"`) : `ok: false`, `sell` jamais appelé.
- [ ] **Step 2: Run** `node --test test/server.test.js` ; attendu : FAIL.
- [ ] **Step 3: Implement** la route `/api/sell` à côté de `/api/buy` (`src/server.js`, qui relaie `broadcast()` en cas de succès) et la décoration `loot` dans `snapshot`, sur l'identifiant de session de l'agent ; passer `sell`, `sellCommons` et `lootOf` depuis `bin/agent-desk.js` (l. 59-60).
- [ ] **Step 4: Run** `node --test test/server.test.js` ; attendu : PASS.
- [ ] **Step 5: Préparer le commit** : `feat: ajoute la route de vente du butin` (`src/server.js`, `bin/agent-desk.js`, `test/server.test.js`).

### Task 4: Le sac montre la valeur, la boutique vend

**Files:**
- Modify: `public/app.js` (`renderBag`), `public/shop-view.js`, `public/style.css`, `README.md`

**Interfaces:**
- Consumes: `bagOf` avec `id` et `sellable`, `valueOf`, `POST /api/sell`.

- [ ] **Step 1: Sac de la fiche** : au toucher d'un objet, la phrase ajoute `· vaut N 🪙 à la boutique` s'il est `sellable`, sinon `· déjà encaissé`. La signature de reconstruction garde `item.at` ; la vente fait sortir l'objet du sac, donc elle change déjà. Commentaire : une vente rare retire aussi une potion.
- [ ] **Step 2: Onglet « Butin »** dans `public/shop-view.js`, à côté de Décorations et Armurerie (l'état `armory` devient un choix parmi trois pages) : une ligne par objet `sellable` de tous les `agents` reçus, avec son dessin (`drawItem`), son nom, la rareté, le héros, `N 🪙` et un bouton **Vendre** (`post('/api/sell', { id: agent.id, started: item.id })`, puis `state = answer; update()` comme l'achat). En tête, un bouton **Tout vendre (communs)** (`{ commons: true }`), désactivé s'il n'y en a aucun. Sans objet à vendre : « Rien à vendre : une quête réussie dépose un objet. » Les rares et légendaires portent l'avertissement « Gardé : une potion de plus en duel. » `render(present)` reconstruit l'onglet quand le contenu du butin change (comme la liste des héros, sans boucle).
- [ ] **Step 3: Texte de la boutique** : remplacer la phrase de pied (l. 45) par « Vends un objet de butin : 1 pièce, 3 s’il est rare, 10 s’il est légendaire. Un objet rare gardé donne une potion en duel. » Styles minimaux dans `public/style.css`, sur les classes de `.wares`.
- [ ] **Step 4: README** : corriger le paragraphe « Boutique et quête du jour » (plus de gain automatique : on vend depuis l'onglet Butin, l'objet quitte le sac) et ajouter à « Butin » qu'un objet rare ou légendaire gardé compte pour les potions du duel.
- [ ] **Step 5: Vérifier** : `node --test` (tout doit passer), puis lancer le desk (skill `run`), ouvrir la boutique, vendre un objet rare et constater : pièces +3, sac −1, potions du duel suivant −1. Dire honnêtement ce qui n'a pas pu être vérifié à l'écran.
- [ ] **Step 6: Préparer le commit** : `feat: vend le butin depuis la boutique` (`public/app.js`, `public/shop-view.js`, `public/style.css`, `README.md`).
