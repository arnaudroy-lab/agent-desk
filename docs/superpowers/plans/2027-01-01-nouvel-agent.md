# Nouvel agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lancer un agent Claude depuis le desk et pouvoir lui écrire à tout moment.

**Architecture:** Le desk démarre `claude -p` avec entrée et sortie en flux JSON et garde seul son entrée. Le suivi, les autorisations et les réponses passent par les hooks et les journaux, comme pour les autres agents. Les dossiers approuvés sont tenus dans un fichier à part.

**Tech Stack:** Node ≥ 22, ESM, `node:test`, aucune dépendance.

**Spec:** [docs/superpowers/specs/2027-01-01-nouvel-agent-design.md](../specs/2027-01-01-nouvel-agent-design.md)

## Global Constraints

- Aucune dépendance ajoutée.
- Commentaires en français (le pourquoi), identifiants en anglais.
- Mode d'autorisation `manual`, toujours. Aucune option pour le relâcher.
- `ANTHROPIC_API_KEY` est retirée de l'environnement du processus.
- Quatre agents lancés à la fois au plus.
- La page envoie un numéro de dossier, jamais un chemin.
- Suite complète : `npm test`. Elle passe à 241 tests avant la tâche 1.
- Essais sur le port 4519 avec `AGENT_DESK_HOME` dans un dossier temporaire. Ne jamais toucher au port 4517, aux processus ni aux réglages de l'utilisateur.
- **Aucun `git commit` sans accord explicite.** Chaque étape « Commit » prépare les fichiers et le message, les montre et attend. Le dépôt est public. Travailler sur une branche `nouvel-agent`.
- Messages au format Conventional Commits, terminés par `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`.

## Review Focus

- `claude` introuvable ou qui s'arrête aussitôt : la fiche dit pourquoi, la place est libérée (tâche 2).
- Écrire à un processus qui vient de finir : envoi refusé, le desk ne tombe pas (tâche 2).
- Dossier approuvé puis supprimé ou remplacé par un lien : lancement refusé (tâche 1).
- Quitter le desk avec des agents en cours : aucun ne survit (tâche 2).
- Glisser sur une tuile change de grille sans ouvrir sa fiche (tâche 4).

---

### Task 1 : Dossiers vus et approuvés

**Files:**
- Create: `src/folders.js`, `test/folders.test.js`

**Interfaces:**
- Produces: `createFolderStore({ path })` → `{ see(cwd): Promise<void>, list(): Promise<Folder[]>, approve(id): Promise<boolean>, resolve(id): Promise<{ ok: true, path, approved } | { ok: false, error }> }` avec `Folder = { id: number, path: string, approved: boolean }`. Sans `path`, la liste reste en mémoire.

- [ ] **Step 1 : Écrire les tests** (dossiers réels sous `mkdtemp`)
  - `see` ignore un chemin relatif, un fichier et un dossier absent ; le même dossier vu deux fois ne donne qu'une entrée.
  - `see` enregistre le chemin réel (`realpath`) d'un lien.
  - `resolve(id)` rend `approved: false`, puis `true` après `approve(id)`.
  - L'approbation survit à un second `createFolderStore` sur le même fichier ; le fichier est en `0o600`.
  - `resolve` refuse (`error: 'dossier introuvable'`) un numéro inconnu, un dossier supprimé, et un dossier remplacé par un lien vers un autre.
  - Au-delà de 50 entrées, les plus anciennes **non approuvées** sortent ; les approuvées restent.
- [ ] **Step 2 :** `node --test test/folders.test.js` → FAIL (module absent).
- [ ] **Step 3 : Implémenter** dans `src/folders.js`. Écriture atomique comme `src/settings.js:36` (dossier `0o700`, `.tmp` puis `rename`) ; écritures enchaînées sur une seule promesse pour que deux `see` simultanés ne se chevauchent pas. `resolve` compare `realpath(entry.path)` au chemin enregistré.
- [ ] **Step 4 :** même commande → PASS.
- [ ] **Step 5 : Commit** `feat: retient les dossiers de projet vus et approuvés`

### Task 2 : Le lanceur

**Files:**
- Create: `src/launcher.js`, `test/launcher.test.js`
- Modify: `src/registry.js` (`syncSessions`, ligne de suppression des agents finis), `test/registry.test.js`

**Interfaces:**
- Consumes: `registry.applyHook(event)`, `registry.annotate(id, data)`.
- Produces: `createLauncher({ registry, spawn, env, newId, limit = 4 })` → `{ launch(cwd, prompt): { ok: true, sessionId } | { ok: false, error }, send(id, text): boolean, end(id): boolean, kill(id): { ok, error? }, owns(id): boolean, killAll(): void }`.
- Sur l'agent : `launched = { running: boolean, error: string | null }`, et `keepUntil: number` une fois fini.

- [ ] **Step 1 : Écrire les tests** avec un faux `spawn` (objet `EventEmitter` avec `stdin`, `stdout`, `stderr` en `PassThrough`, et `kill`)
  - `launch` appelle `spawn('claude', args, { cwd, env })` avec exactement `['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'manual', '--session-id', id]`.
  - `env` transmis sans `ANTHROPIC_API_KEY` ni `ANTHROPIC_AUTH_TOKEN` (le second est un ajout au spec, même raison).
  - La première ligne écrite est `{"type":"user","message":{"role":"user","content":"…"}}\n` ; un message de plusieurs lignes tient sur une seule ligne JSON.
  - L'agent existe dans le registre dès `launch`, au travail, avec `launched.running === true`.
  - Message vide ou de plus de 4000 caractères : `ok: false`, `spawn` non appelé.
  - Cinquième lancement : `{ ok: false, error: 'quatre agents au plus' }`.
  - Événement `error` (ENOENT) : `launched.error` contient `claude introuvable`, `running === false`, une place se libère.
  - Sortie avec un code non nul : `launched.error` contient les 5 dernières lignes de stderr ; l'agent passe à `ended`.
  - Après la sortie, `send` rend `false` ; une erreur `EPIPE` sur `stdin` ne lève rien.
  - `end` ferme `stdin` sans `kill` ; `send` rend ensuite `false`.
  - `killAll` envoie `SIGTERM` à chaque processus encore en cours.
  - Registre : un agent avec `keepUntil` dans le futur n'est pas supprimé par `syncSessions([])` après `endedTtlMs` ; il l'est ensuite.
- [ ] **Step 2 :** `node --test test/launcher.test.js test/registry.test.js` → les nouveaux tests échouent.
- [ ] **Step 3 : Implémenter.**
  - `launch` : `registry.applyHook({ hook_event_name: 'SessionStart', session_id, cwd })`, puis `annotate`.
  - Lire `stdout` ligne à ligne pour vider le tube ; garder le texte d'un `result` dont `is_error` est vrai comme erreur.
  - À la sortie : `applyHook` d'un `SessionEnd`, `annotate` avec `keepUntil = now + 10 min`. Les 10 minutes laissent le temps de lire l'erreur et de copier la commande de reprise.
- [ ] **Step 4 :** `npm test` → PASS.
- [ ] **Step 5 : Commit** `feat: lance Claude sans terminal et garde son entrée`

### Task 3 : Serveur, hooks et démarrage

**Files:**
- Modify: `src/hooks.js` (`createHookHandler`, branche `reply`), `src/server.js` (`startServer`, `actions`, `FILES`), `bin/agent-desk.js` (`start`)
- Test: `test/hooks.test.js`, `test/server.test.js`

**Interfaces:**
- Consumes: `createFolderStore`, `createLauncher`.
- Produces: `createHookHandler({ …, isLaunched = () => false })` ; `startServer({ …, launcher, folders, canLaunch })` où `canLaunch(): Promise<boolean>`.
- Routes (jeton obligatoire, comme les autres) :
  - `/api/folders` `{}` → `{ ok: true, ready, folders }`
  - `/api/launch` `{ folderId, prompt, approve? }` → `{ ok, sessionId?, error?, needsApproval?, path? }`
  - `/api/end` `{ sessionId }` → `{ ok }`

- [ ] **Step 1 : Écrire les tests**
  - `hooks` : avec `holdSeconds: () => 60` et `isLaunched` vrai, un `Stop` est répondu aussitôt, sans demande `reply`. Une autorisation reste retenue.
  - `/api/launch` : `ready` faux → `error: 'hooks Claude non installés'`, rien lancé.
  - Dossier non approuvé sans `approve` → `{ ok: false, needsApproval: true, path }`, rien lancé. Avec `approve: true` → lancé, et le dossier reste approuvé.
  - Un champ `path` ou `cwd` envoyé par la page est ignoré.
  - `/api/message` vers un agent lancé appelle `launcher.send`, même au repos et après « Arrêter » ; vers un autre agent, comportement inchangé.
  - `/api/force-stop` d'un agent lancé appelle `launcher.kill`, pas `forceStop`.
  - Sans jeton : 401 sur les trois routes.
- [ ] **Step 2 :** `node --test test/hooks.test.js test/server.test.js` → les nouveaux tests échouent.
- [ ] **Step 3 : Implémenter.**
  - `server.js` : une seule fonction d'arrêt forcé (lanceur s'il `owns`, sinon `forceStop`), utilisée par la route et par `controls`. Ajouter `/new-agent.js` à `FILES`.
  - `agent-desk.js` : `folders.json` dans `HOME` ; `canLaunch` = état `claude` de `hooks.list()` égal à `installed` ; `registry.onChange` appelle `folders.see` une fois par `cwd` nouveau.
  - `agent-desk.js` : `process.on('exit', launcher.killAll)` et `SIGINT`, `SIGTERM`, `SIGHUP` → `process.exit(0)`, sans quoi `exit` n'est pas émis.
- [ ] **Step 4 :** `npm test` → PASS.
- [ ] **Step 5 : Commit** `feat: ouvre les routes de lancement d'un agent`

### Task 4 : La page

**Files:**
- Create: `public/new-agent.js`, `public/swipe.js`, `test/new-agent.test.js`, `test/swipe.test.js`
- Modify: `public/grid.js`, `test/grid.test.js`, `public/index.html`, `public/app.js` (`renderTiles`, `updateTile`, `requestView`, `buildCard`, `renderPanel`), `public/style.css`

**Interfaces:**
- Consumes: les routes de la tâche 3, `agent.launched`.
- Produces: `newAgentSlot(slots): number` (première case vide, `-1` sinon) ; `resumeCommand(cwd, id): string` ; `createNewAgent({ box, el, button, post, opened })` → `{ tile, open(), close() }` ; `gridPages(agents): number` dans `public/grid.js` (`pageCount`, plus une page si toutes les cases sont prises) ; `swipeStep(dx, dy): -1 | 0 | 1` dans `public/swipe.js`.

- [ ] **Step 1 : Écrire les tests** des fonctions pures
  - `newAgentSlot([a, null, null]) === 1`, `newAgentSlot(Array(16).fill(a)) === -1`.
  - `gridPages` : aucun agent → 1 ; 15 agents → 1 ; 16 → 2 ; 17 → 2 ; 32 → 3.
  - `swipeStep(-80, 10) === 1`, `swipeStep(80, 10) === -1`, `swipeStep(-30, 0) === 0` (moins de 50 points), `swipeStep(-80, 90) === 0` (geste vertical).
  - `resumeCommand('/x/mon blog', 'abc') === "cd '/x/mon blog' && claude --resume abc"` ; une apostrophe dans le chemin devient `'\''`.
- [ ] **Step 2 :** `node --test test/new-agent.test.js test/swipe.test.js test/grid.test.js` → les nouveaux tests échouent.
- [ ] **Step 3 : Implémenter.**
  - Grille, vue « Tous » seulement : la première case vide devient « + Nouvel agent » ; le nombre de pages vient de `gridPages`. Ajouter `/swipe.js` à `FILES` de `src/server.js`.
  - Plusieurs grilles : glisser au doigt ou à la souris (`pointerdown` / `pointerup`), au pavé tactile (`wheel` horizontal, une page par geste), flèches ‹ › sur les côtés, ← → au clavier quand aucune fiche n'est ouverte. La grille entre du côté du geste. Des points remplacent les numéros de page comme indicateur. Le clic qui suit un glissement est annulé.
  - Formulaire dans la page (pas de `confirm()`) : liste des dossiers, premier message, « Lancer » désactivé pendant l'envoi. Sur `needsApproval` : chemin complet, la phrase « Les réglages de ce projet, hooks compris, s'exécuteront sans autre question. », boutons « Approuver et lancer » et « Annuler ». Sur `ready: false` : « Installe d'abord les hooks Claude dans Réglages ⚙. »
  - Les chemins passent par `visible()`.
  - Tuile d'un agent lancé : marque « ⌂ lancé ici ».
  - Fiche d'un agent lancé : champ actif tant que `running` (« Écris-lui à tout moment »), pas de « Répondre dans Claude », boutons « Terminer » et « Arrêt forcé » tant que `running`, puis « Reprendre dans un terminal » (copie `resumeCommand`) ; `launched.error` affiché.
  - Fiche : sous une demande, « Sans réponse, elle sera refusée au bout de 10 minutes. »
- [ ] **Step 4 :** `npm test` → PASS.
- [ ] **Step 5 : Commit** `feat: ajoute « Nouvel agent » dans la grille et la fiche`

### Task 5 : Essai réel et documentation

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2027-01-01-nouvel-agent-design.md` (résultats)

- [ ] **Step 1 :** Demander l'accord pour l'essai (quelques messages courts à Claude sur l'abonnement). Dossier temporaire, desk sur 4519, hooks d'essai passés par `--settings` dans un `spawn` enveloppé, sans toucher à `~/.claude/settings.json`.
- [ ] **Step 2 :** Vérifier dans un navigateur, et noter le résultat de chacun :
  - avec 16 agents de démonstration : la deuxième grille s'atteint par glissement et par flèche, le bouton y est ;
  - lancement, autorisation acceptée depuis la fiche, réponse affichée ;
  - message envoyé au repos, puis **pendant** un tour ;
  - question à choix (`AskUserQuestion`) répondue depuis la fiche ;
  - « Terminer », puis la commande de reprise ;
  - `claude agents --json` liste-t-il ces sessions ? Le noter : « Arrêt forcé » ne doit pas en dépendre.
- [ ] **Step 3 :** Tout écart devient un test qui échoue avant sa correction. Si une question ou un message en cours de tour ne marche pas, s'arrêter et le dire.
- [ ] **Step 4 :** README : une section « Nouvel agent » (lancer, écrire, approbation des dossiers, refus sans réponse, arrêt du desk, reprise).
- [ ] **Step 5 :** `npm test` → PASS. Reconstruire l'app Mac (`sh mac/build.sh`) et demander à l'utilisateur de la relancer.
- [ ] **Step 6 : Commit** `docs: explique le lancement d'un agent depuis le desk`
