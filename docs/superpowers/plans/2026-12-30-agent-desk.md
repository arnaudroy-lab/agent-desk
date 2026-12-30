# Agent Desk : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** une page locale en tuiles qui montre les agents Claude Code, permet d'autoriser, refuser, répondre et arrêter.

**Architecture:** un processus Node reçoit les hooks HTTP de Claude Code, retient les demandes jusqu'au clic et pousse l'état à la page par SSE. `claude agents --json` fournit la liste des sessions.

**Tech Stack:** Node.js ≥ 22, modules ES, `node:test`, HTML/CSS/JS sans bibliothèque.

**Spec:** `docs/superpowers/specs/2026-12-30-agent-desk-design.md` (essai de référence : `spike/server.mjs`, à ne pas copier tel quel).

## Global Constraints

- Aucune dépendance npm.
- Écoute sur `127.0.0.1` seulement, port par défaut `4517`, contrôle de `Host` et `Origin`, POST en `application/json` uniquement.
- Jeton aléatoire à chaque démarrage, jamais écrit sur disque, exigé pour lire l'état et décider.
- Aucune autorisation sans clic. Aucune page ouverte : réponse `{}` immédiate.
- Demande retenue 600 s au plus, puis `{}`.
- État en mémoire seulement : aucun message ni commande écrit sur disque.
- Contenu venant des agents affiché avec `textContent`, jamais en HTML.
- Commentaires en français (le pourquoi), identifiants en anglais.
- Commits au format Conventional Commits. **Ne jamais lancer `git commit` sans l'accord explicite de l'utilisateur** : à chaque étape « Commit », préparer, montrer, attendre.
- Personnages et noms originaux, aucun code ni dessin repris d'agents-deck.

## Review Focus

1. Demande répondue dans Claude et non sur la page : la tuile ne doit pas rester « en attente » (tâche 3).
2. Dernière page fermée avec des demandes en attente : elles sont rendues à Claude tout de suite (tâche 4).
3. Arrêt pendant qu'un sous-agent travaille : l'agent principal doit aussi s'arrêter (tâche 3).
4. Deux demandes simultanées d'une même session : visibles et décidées séparément (tâche 3).
5. Serveur redémarré avec une ancienne page ouverte : message « lien périmé », pas une page figée (tâches 4 et 6).

## Fichiers

```text
bin/agent-desk.js     commandes start | install | uninstall
src/registry.js       sessions connues et leur état
src/pending.js        demandes retenues
src/hooks.js          traduit les événements de hooks et les décisions
src/sessions.js       claude agents --json, arrêt forcé
src/server.js         HTTP, SSE, sécurité
src/install.js        ajout et retrait des hooks dans settings.json
public/               index.html, style.css, app.js, sprite.js
test/                 un fichier *.test.js par module
```

---

### Task 1: Vérifier le comportement serveur éteint

Condition de tout le reste : la spec exige que Claude se comporte comme sans le desk.

**Files:** Modify: `docs/superpowers/specs/2026-12-30-agent-desk-design.md` (section « Ce que l'essai a montré »)

- [ ] **Step 1:** Vérifier qu'aucun processus n'écoute : `lsof -iTCP:4517 -sTCP:LISTEN` ne rend rien.
- [ ] **Step 2:** Demander à l'utilisateur d'ouvrir une session Desktop neuve sur `spike/test-folder` et d'envoyer « Lance `touch e.txt`. »
- [ ] **Step 3:** Attendu : le dialogue habituel de Claude apparaît, la commande fonctionne, aucun blocage. Noter aussi tout message d'erreur de hook affiché.
- [ ] **Step 4:** Reporter le résultat dans la spec. Si Claude bloque ou affiche une erreur à chaque outil, **s'arrêter** et revoir avec l'utilisateur (repli prévu : hooks de type `command` qui sortent en 0 si le serveur est absent).

### Task 2: Registre des sessions

**Files:** Create: `package.json`, `.gitignore`, `src/registry.js`, `test/registry.test.js`

**Interfaces — Produces:**
- `createRegistry({ now = Date.now, endedTtlMs = 60000 } = {})` → `{ applyHook(event), syncSessions(list), requestStop(id), clearStop(id), get(id), list(), onChange(fn) }`
- `Agent = { id, name, cwd, pid: number|null, status: 'working'|'idle'|'waiting'|'ended', stopRequested: boolean, activity: string, updatedAt: number }`
- Entrée de `syncSessions` : `{ sessionId, pid, cwd, name, status: 'busy'|'idle'|'waiting' }`

- [ ] **Step 1: Préparer le projet.** `package.json` avec `"type": "module"`, `"scripts": { "test": "node --test" }`, `"bin": { "agent-desk": "bin/agent-desk.js" }`, `"engines": { "node": ">=22" }`. `.gitignore` : `node_modules/`, `spike/events.jsonl`. Proposer `git init` à l'utilisateur.
- [ ] **Step 2: Tests**

```js
test('un hook crée la session et décrit son activité', () => {
  const r = createRegistry();
  r.applyHook({ hook_event_name: 'PreToolUse', session_id: 's1', cwd: '/x/blog', tool_name: 'Bash', tool_input: { command: 'npm test' } });
  assert.equal(r.get('s1').status, 'working');
  assert.equal(r.get('s1').name, 'blog');
  assert.match(r.get('s1').activity, /npm test/);
});
test('Stop met la session au repos et annule la demande d’arrêt', () => { /* status 'idle', stopRequested false */ });
test('syncSessions traduit busy, idle, waiting et donne le nom et le pid', () => { /* 'working', 'idle', 'waiting' */ });
test('une session disparue passe à ended puis est retirée après endedTtlMs', () => { /* horloge injectée via now */ });
```

- [ ] **Step 3:** `npm test` → échec (module absent).
- [ ] **Step 4:** Écrire `src/registry.js`. `activity` = nom de l'outil + commande ou chemin, tronqué à 120 caractères (l'affichage complet vient de la demande).
- [ ] **Step 5:** `npm test` → tout passe.
- [ ] **Step 6:** Commit `feat: registre des sessions`.

### Task 3: Demandes retenues et hooks

**Files:** Create: `src/pending.js`, `src/hooks.js`, `test/pending.test.js`, `test/hooks.test.js`

**Interfaces — Consumes:** le registre de la tâche 2.
**Produces:**
- `createPending({ timeoutMs = 600000 } = {})` → `{ hold({ sessionId, kind, event, respond }): number, settle(id, output): boolean, abandon(id), releaseWhere(predicate), get(id), list(), onChange(fn) }` ; `kind: 'permission'|'question'` ; `releaseWhere` répond `{}`.
- `createHookHandler({ registry, pending, hasViewers })` → `{ handle(event, respond): { abort() }, decide(id, decision): boolean, stop(sessionId): void }`
- `decision = {type:'allow'} | {type:'deny'} | {type:'pass'} | {type:'answer', answers: Record<string,string>}`
- `buildSnapshot(registry, pending)` → `{ agents: Array<Agent & { status: Agent['status']|'permission'|'question'|'stopping', requests: Array<{ id, kind, toolName, toolInput }> }> }`, sessions avec demandes en tête.

- [ ] **Step 1: Tests** — sorties exactes attendues :

```js
const allow = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } };
const deny  = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'Refusé depuis Agent Desk' } } };
const answer = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow',
  updatedInput: { questions, answers: { 'Quel framework ?': 'React' } } } };
const stopAtTool = { continue: false, stopReason: 'Arrêté depuis Agent Desk',
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Arrêt demandé' } };
```

Cas à couvrir, un test chacun :
- allow, deny, answer produisent les sorties ci-dessus ; `pass` produit `{}`.
- sans page ouverte (`hasViewers` faux) : `{}` immédiat, rien retenu.
- `PermissionRequest` sur `AskUserQuestion` : `{}` (seul le `PreToolUse` est retenu).
- délai écoulé : `{}` ; `abort()` retire la demande sans répondre.
- `decide` sur un identifiant inconnu ou déjà traité : `false`.
- `answer` sur une demande de permission, ou `allow` sur une question : `false`, rien n'est envoyé.
- `stop` sans demande en attente : le `PreToolUse` suivant reçoit `stopAtTool`.
- `stop` avec une permission en attente : réponse immédiate `decision: { behavior: 'deny', message: 'Arrêt demandé', interrupt: true }`.
- `stop` avec une question en attente : réponse immédiate `stopAtTool`.
- **Sous-agent** : un `PreToolUse` avec `agent_id` reçoit `stopAtTool` mais le drapeau reste levé pour le principal.
- **Répondu dans Claude** : `PostToolUse` de même `tool_name` et même `tool_input` libère la demande ; `Stop`, `UserPromptSubmit` et `SessionEnd` libèrent toutes celles de la session.
- **Deux demandes d'une session** : `buildSnapshot` en liste deux, décider l'une laisse l'autre.

- [ ] **Step 2:** `npm test` → échec.
- [ ] **Step 3:** Écrire les deux modules.
- [ ] **Step 4:** `npm test` → tout passe.
- [ ] **Step 5:** Commit `feat: demandes en attente et traitement des hooks`.

### Task 4: Serveur HTTP et sécurité

**Files:** Create: `src/server.js`, `test/server.test.js`

**Interfaces — Consumes:** `createRegistry`, `createPending`, `createHookHandler`, `buildSnapshot`.
**Produces:** `startServer({ port = 4517, token, registry, pending, forceStop })` → `Promise<{ url: string, close() }>`. Le serveur crée le gestionnaire de hooks ; `hasViewers` = au moins un client SSE authentifié.

| Route | Accès | Corps / réponse |
|---|---|---|
| `GET /`, `/app.js`, `/sprite.js`, `/style.css` | libre (aucun secret dedans) | fichiers de `public/`, liste blanche |
| `POST /hook` | sans `Origin` | événement → sortie de hook |
| `GET /events?token=` | jeton | SSE, `data:` = instantané à chaque changement |
| `POST /api/decide` | en-tête `x-desk-token` | `{ id, decision }` → `{ ok }` |
| `POST /api/stop` | en-tête `x-desk-token` | `{ sessionId }` → `{ ok }` |
| `POST /api/force-stop` | en-tête `x-desk-token` | `{ sessionId }` → `{ ok, error? }` |

- [ ] **Step 1: Tests** (serveur réel sur `port: 0`) : mauvais `Host` → 403 ; `/hook` avec un en-tête `Origin` → 403 ; `Content-Type` non JSON → 403 ; `/events` et `/api/*` sans jeton ou avec un ancien jeton → 401 ; chemin `/../package.json` → 404 ; corps de plus de 1 Mo → 413 ; JSON illisible → 400 ; parcours complet (client SSE ouvert, `PermissionRequest` retenu, `decide` allow, le hook reçoit la sortie) ; **fermeture du dernier client SSE → les demandes retenues reçoivent `{}`**.
- [ ] **Step 2:** `npm test` → échec.
- [ ] **Step 3:** Écrire `src/server.js` avec `node:http`. Comparer le jeton avec `crypto.timingSafeEqual`. Envoyer un commentaire SSE toutes les 15 s.
- [ ] **Step 4:** `npm test` → tout passe.
- [ ] **Step 5:** Commit `feat: serveur local et API protégée`.

### Task 5: Liste des sessions et arrêt forcé

**Files:** Create: `src/sessions.js`, `test/sessions.test.js`

**Interfaces — Produces:** `listSessions(run = execFile)` → `Promise<Session[]|null>` ; `startPolling(registry, { intervalMs = 3000, list = listSessions })` → `stop()` ; `forceStop(sessionId, { list = listSessions, kill = process.kill })` → `Promise<{ ok: boolean, error?: string }>`.

- [ ] **Step 1: Tests** : sortie de `claude agents --json` analysée ; commande en échec ou JSON illisible → `null`, et le registre **n'est pas vidé** ; une seule interrogation à la fois ; `forceStop` relit la liste, envoie `SIGTERM` au pid de la session ; session inconnue → `{ ok: false }` sans aucun signal.
- [ ] **Step 2:** `npm test` → échec.
- [ ] **Step 3:** Écrire le module (délai d'exécution 10 s).
- [ ] **Step 4:** `npm test` → tout passe.
- [ ] **Step 5:** Commit `feat: découverte des sessions et arrêt forcé`.

### Task 6: Page en tuiles

**Files:** Create: `public/index.html`, `public/style.css`, `public/app.js`, `public/sprite.js`, `test/sprite.test.js`

**Interfaces — Consumes:** routes de la tâche 4, instantané de la tâche 3.
**Produces:** `spriteFrame(status, frame)` → `string[]` (12 lignes de 12 caractères, `.` = vide) ; `drawSprite(canvas, status, frame)`.

Couleurs : travaille vert, permission orange, question bleu, attend dans Claude jaune, au repos gris, arrêt demandé rouge, terminé gris foncé. Chaque état a aussi un libellé écrit : la couleur seule ne suffit pas.

- [ ] **Step 1: Test** : chaque état rend 12×12 ; au moins deux images différentes pour `working`, `permission`, `question`.
- [ ] **Step 2:** `npm test` → échec.
- [ ] **Step 3:** Dessiner un personnage original dans `sprite.js`.
- [ ] **Step 4:** Écrire la page. Jeton lu dans `location.hash` (`#token=`), gardé en `sessionStorage`, retiré de l'adresse. Tuiles : personnage, nom, dossier, activité, demandes avec commande ou fichier **en entier**, boutons Autoriser, Refuser, Répondre dans Claude, Arrêter ; arrêt forcé avec confirmation. Questions : toutes les questions, choix unique ou multiple (réponses jointes par `, `), champ libre, bouton Envoyer. Les saisies en cours survivent aux mises à jour. Sur 401 ou flux coupé : bandeau « Lien périmé ou desk arrêté : rouvre le lien affiché au démarrage ».
- [ ] **Step 5:** `npm test`, puis vérifier dans le navigateur avec des hooks simulés par `curl` : chaque état, les trois boutons, une commande contenant `<script>` affichée telle quelle, redémarrage du serveur → bandeau.
- [ ] **Step 6:** Commit `feat: page en tuiles`.

### Task 7: Installation et commandes

**Files:** Create: `src/install.js`, `bin/agent-desk.js`, `test/install.test.js`

**Interfaces — Consumes:** `startServer`, `startPolling`, `forceStop`.
**Produces:** `addHooks(settings, url)` / `removeHooks(settings, url)` → nouvel objet ; `applyToFile(path, transform, { confirm })` → `Promise<'written'|'cancelled'|'unchanged'>`.

Hooks ajoutés, type `http`, URL `http://127.0.0.1:4517/hook` : `UserPromptSubmit`, `PreToolUse` (`*`, `timeout: 600`), `PermissionRequest` (`*`, `timeout: 600`), `PostToolUse` (`*`), `Stop`, `SessionEnd`.

- [ ] **Step 1: Tests** (dans un dossier temporaire, jamais sur le vrai `~/.claude`) : les hooks existants d'autres outils restent identiques ; installer deux fois ne duplique rien ; `removeHooks` ne retire que notre URL ; fichier absent → créé ; **JSON invalide → erreur, fichier intact** ; refus à la confirmation → fichier intact ; écriture → sauvegarde `settings.json.agent-desk-backup-<horodatage>`.
- [ ] **Step 2:** `npm test` → échec.
- [ ] **Step 3:** Écrire `install.js` (écriture par fichier temporaire puis renommage) et la commande : `start` affiche `http://127.0.0.1:4517/#token=…` ; `install` / `uninstall` affichent les changements et demandent `oui`. Port occupé → message clair, code de sortie 1.
- [ ] **Step 4:** `npm test` → tout passe.
- [ ] **Step 5:** Commit `feat: installation des hooks et commande agent-desk`.

### Task 8: Essai réel et mode d'emploi

**Files:** Create: `README.md` ; Modify: la spec (résultats).

- [ ] **Step 1:** L'utilisateur lance lui-même `node bin/agent-desk.js start` (le jeton reste hors de portée des agents) puis `node bin/agent-desk.js install`.
- [ ] **Step 2:** Essayer avec lui, dans **Desktop, terminal et VS Code** : autoriser, refuser, question simple, question à choix multiple, réponse libre, arrêt doux, arrêt forcé. Noter si le dialogue de Claude reste utilisable pendant l'attente. Pour le terminal, `claude auth login` d'abord (connexion expirée).
- [ ] **Step 3:** Vérifier la coexistence avec une session lancée par agents-deck.
- [ ] **Step 4:** Retirer l'arrêt forcé pour toute origine où il se montre peu fiable ; corriger le format des choix multiples s'il est refusé.
- [ ] **Step 5:** Écrire le `README.md` : installation, lancement, désinstallation, limites (arrêt entre deux outils, protection du jeton). Proposer à l'utilisateur la suppression de `spike/`, sans le faire sans son accord.
- [ ] **Step 6:** Commit `docs: mode d'emploi et résultats des essais`.
