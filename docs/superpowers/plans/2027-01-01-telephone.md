# Suivre le desk depuis le téléphone — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** voir les agents et répondre à leurs demandes depuis le téléphone, par un tunnel Cloudflare protégé par Access.

**Architecture:** le desk reste sur `127.0.0.1`. Une requête venue de Cloudflare passe par une porte unique (`src/remote.js`) : jeton Access vérifié, puis téléphone associé, puis route autorisée. Le reste du serveur ne change pas pour le Mac.

**Tech Stack:** Node >= 22 ESM, `node:test`, `node:crypto`, aucune dépendance.

**Spec:** `docs/superpowers/specs/2027-01-01-telephone-design.md`

## Global Constraints

- Aucune dépendance ajoutée ; le desk écoute toujours sur `127.0.0.1` seulement.
- Accès téléphone éteint par défaut ; réglages dans `~/.agent-desk/`, fichiers en 0600.
- Code d'association : 8 caractères, 5 minutes, un seul usage, annulé après 5 essais faux.
- 3 téléphones au plus ; jeton expiré après 30 jours sans usage.
- Cookie `HttpOnly; Secure; SameSite=Strict` ; le desk ne garde que l'empreinte SHA-256.
- Commentaires en français (le pourquoi), identifiants en anglais.
- **Aucun commit sans accord explicite** de l'utilisateur : les étapes « Commit » préparent et attendent.
- Ne jamais toucher à la configuration de Cloudflare, ni au port 4517 de l'utilisateur pendant les essais.

## Review Focus

- Tunnel réglé avec `Host: 127.0.0.1:4517` : la requête reste distante et `/hook` reste refusé (Task 4).
- Clés Cloudflare injoignables ou réponse illisible : refus, sans faire tomber le desk (Task 2).
- Session Access expirée pendant que la page est ouverte : la page recharge au lieu de rester figée (Task 6).
- Accès téléphone éteint alors qu'un téléphone est connecté : son flux est coupé (Task 5).
- Téléphone en veille : le flux se ferme et les demandes ne restent pas retenues (Task 6).

## File Structure

| Fichier | Rôle |
|---|---|
| `spike/sse-probe.mjs` (nouveau) | essai du flux à travers le tunnel, sans données |
| `src/access.js` (nouveau) | vérifier le jeton Access |
| `src/phones.js` (nouveau) | codes d'association et téléphones associés |
| `src/remote.js` (nouveau) | décider ce qu'une requête distante peut faire |
| `src/settings.js`, `src/server.js`, `bin/agent-desk.js` | réglage, branchement |
| `public/phone.js` (nouveau), `public/app.js`, `public/index.html`, `public/style.css` | association, page distante, réglages |

---

### Task 1: Essai du flux à travers le tunnel

**Files:** Create `spike/sse-probe.mjs`

**Interfaces:** Produces: la réponse « le flux passe / ne passe pas », utilisée par la Task 6.

- [ ] **Step 1:** Écrire un serveur sur `127.0.0.1:4599` : `/` rend une page qui affiche les messages de `EventSource('/events')` avec leur heure d'arrivée ; `/events` envoie un compteur chaque seconde en `text/event-stream`. Aucune autre donnée.
- [ ] **Step 2:** Vérifier en local : `curl -N -m 3 http://127.0.0.1:4599/events` affiche trois lignes `data:`.
- [ ] **Step 3 (utilisateur):** créer l'application Access, puis pointer le nom d'hôte du tunnel vers `http://127.0.0.1:4599`, et ouvrir l'adresse sur le téléphone en 4G.
  Expected: Access demande une connexion, puis le compteur avance chaque seconde. Des arrivées par paquets = mise en tampon.
- [ ] **Step 4:** Noter le résultat dans la section « À vérifier » de la conception. Arrêter le serveur d'essai.

Les Tasks 2 à 5 n'attendent pas ce résultat.

### Task 2: Vérifier le jeton Access

**Files:** Create `src/access.js`, `test/access.test.js`

**Interfaces:** Produces: `createAccessVerifier({ team, aud, email, fetchKeys, now }) → { verify(token): Promise<boolean> }`. `fetchKeys(url)` rend `{ keys: [jwk] }` ; par défaut `fetch` de `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`, délai 5 s.

- [ ] **Step 1: Tests qui échouent.** Une paire `generateKeyPairSync('rsa', { modulusLength: 2048 })` et un `sign(claims, header)` local au test.

```js
test('un jeton valide passe, chaque défaut le refuse', async () => {
  assert.equal(await verifier.verify(sign(good)), true);
  for (const bad of [
    sign({ ...good, exp: nowSeconds - 1 }),
    sign({ ...good, aud: ['autre'] }),
    sign({ ...good, iss: 'https://autre.cloudflareaccess.com' }),
    sign({ ...good, email: 'intrus@exemple.fr' }),
    sign({ ...good, email: undefined }),
    sign(good, { alg: 'none' }),
    sign(good, { alg: 'HS256' }),
    sign(good, {}, otherKey),
    'pas.un.jeton', '', undefined,
  ]) assert.equal(await verifier.verify(bad), false);
});
test('une clé inconnue recharge les clés, au plus une fois par minute', …);  // 2 verify → 1 seul fetchKeys ; +61 s → 2
test('clés injoignables ou illisibles : refus sans erreur', …);            // fetchKeys rejette, puis rend {}
```

- [ ] **Step 2:** `node --test test/access.test.js` → FAIL (module absent).
- [ ] **Step 3:** Implémenter avec `createPublicKey({ key, format: 'jwk' })` et `verify('RSA-SHA256', …)` ; `alg` doit valoir `RS256` ; e-mail comparé en minuscules ; `aud` accepté en chaîne ou tableau.
- [ ] **Step 4:** Même commande → PASS.
- [ ] **Step 5: Commit** (sur accord) `feat: vérifie le jeton Cloudflare Access`

### Task 3: Associer et retirer des téléphones

**Files:** Create `src/phones.js`, `test/phones.test.js`

**Interfaces:** Produces: `createPhoneStore({ path, now, random }) →`
`createCode(): string` · `pair(code): Promise<{ ok: true, id, token } | { ok: false, error }>` · `check(token): string | null` (id, et repousse l'expiration) · `list(): { id, pairedAt, seenAt }[]` · `remove(id): Promise<boolean>` · `onRemove(fn(id))`.

- [ ] **Step 1: Tests qui échouent.** `un code sert une fois` ; `un code expire après 5 minutes` ; `cinq essais faux annulent le code` (le bon code échoue ensuite) ; `trois téléphones au plus` (4e : `'trois téléphones au plus'`) ; `le fichier ne contient ni jeton ni code, en 0600` ; `un jeton inutilisé 30 jours expire` ; `retirer prévient et coupe` ; `un fichier abîmé ne bloque pas le démarrage`.
- [ ] **Step 2:** `node --test test/phones.test.js` → FAIL.
- [ ] **Step 3:** Implémenter. Code : 8 caractères de `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, saisie insensible à la casse et aux espaces. Jeton : `randomBytes(32)` en base64url, empreinte SHA-256 enregistrée.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** (sur accord) `feat: associe des téléphones au desk`

### Task 4: La porte des requêtes distantes

**Files:** Create `src/remote.js`, `test/remote.test.js` ; Modify `src/settings.js`, `src/server.js`, `test/server.test.js`

**Interfaces:**
- Consumes: Tasks 2 et 3.
- Produces: `settings.phone` (`{ enabled, host, team, aud, email }` ou `null`), `settings.setPhone(value): Promise<boolean>` ; `createRemote({ phone: () => settings.phone, phones, verifier: (config) => createAccessVerifier(config) }) → { isRemote(headers): boolean, admit(req): Promise<{ status: 403 } | { deviceId: string | null }> }` ; `REMOTE_ACTIONS: Set<string>` ; `startServer({ …, remote, phones })`.

`REMOTE_ACTIONS` : `/api/decide`, `/api/message`, `/api/stop`, `/api/force-stop`, `/api/end`, `/api/seen`, `/api/chronicle`, `/api/usage`, `/api/week`, `/api/world`, `/api/tavern`.

- [ ] **Step 1: Tests qui échouent** (dans `test/server.test.js`, avec un `remote` au vérificateur factice qui accepte `'jwt-ok'`) :

```js
const far = { host: 'desk.exemple.fr', 'cf-ray': 'x', 'cf-access-jwt-assertion': 'jwt-ok', origin: 'https://desk.exemple.fr' };
```

  - `éteint : tout est refusé à distance, page comprise` (403 sur `/` et `/api/session`).
  - `sans jeton Access : 403` ; `Host différent : 403` ; `POST sans Origin ou avec un autre : 403`.
  - `des en-têtes Cloudflare avec Host local restent distants` → `/hook` 403, `/api/launch` 403.
  - `/hook est toujours refusé à distance`.
  - `le jeton du Mac ne sert à rien à distance` (401 avec `x-desk-token`).
  - `association : cookie posé, jeton du Mac jamais rendu` : `/api/session {code}` → `set-cookie` avec `HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000`, corps `{ ok: true, remote: true, paired: true }`.
  - `/api/session {}` rend `{ remote: true, paired: false }` sans cookie.
  - `chaque route hors liste est refusée` : boucle sur toutes les routes d'`actions`, attendu 403 hors `REMOTE_ACTIONS`.
  - `le Mac n'est pas touché` : les tests existants passent sans changement.
- [ ] **Step 2:** `npm test` → les nouveaux échouent.
- [ ] **Step 3:** Implémenter. Distant = `Host` égal à `phone.host` **ou** présence de `cf-ray`, `cf-connecting-ip` ou `cf-access-jwt-assertion`, même option éteinte. Dans `route`, le cas distant est traité avant les contrôles locaux ; les actions y sont servies seulement si elles sont dans `REMOTE_ACTIONS`. Aucun autre chemin ne mène à `actions`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** (sur accord) `feat: ouvre au téléphone une porte limitée`

### Task 5: Flux distant, coupures et réglage depuis le Mac

**Files:** Modify `src/server.js`, `bin/agent-desk.js`, `test/server.test.js`

**Interfaces:**
- Consumes: Task 4.
- Produces: routes Mac seulement `/api/phone` (`{}` → `{ ok, phone, devices }` ; `{ phone }` → enregistre), `/api/phone/code` → `{ ok, code }`, `/api/phone/remove` `{ id }`.

- [ ] **Step 1: Tests qui échouent.** `le téléphone associé reçoit le flux par son cookie` ; `retirer un téléphone coupe son flux` ; `éteindre l'accès coupe les flux distants` ; `sans flux local ni distant, les demandes sont rendues` ; `/api/phone refuse un réglage mal formé` (`host` sans `/` ni `:`, `team` en `[a-z0-9-]+`, `aud` en 64 caractères hexadécimaux, `email` avec `@`).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implémenter ; chaque flux distant est rangé avec son `deviceId`. Dans `bin/agent-desk.js`, créer `createPhoneStore({ path: join(HOME, 'phones.json') })` et `createRemote`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** (sur accord) `feat: gère les téléphones depuis le desk`

### Task 6: La page

**Files:** Create `public/phone.js`, `test/phone.test.js` ; Modify `public/app.js`, `public/index.html`, `public/style.css`, `src/server.js` (liste `FILES`)

**Interfaces:**
- Consumes: Tasks 1, 4 et 5.
- Produces: `createPhonePane({ el, button, post }) → node` (réglage sur le Mac) ; `createPairing({ el, post, done }) → node` (saisie du code) ; `createStreamGuard({ open, close, visible }) → { update() }`.

- [ ] **Step 1: Tests qui échouent** (`test/phone.test.js`, DOM factice comme `test/new-agent.test.js`) : `le code saisi part à /api/session` ; `un code refusé affiche son message` ; `le flux se ferme en arrière-plan et se rouvre au retour` (`createStreamGuard`) ; `le volet affiche le code et la liste des téléphones, Retirer appelle /api/phone/remove`.
- [ ] **Step 2:** `node --test test/phone.test.js` → FAIL.
- [ ] **Step 3:** Implémenter. Dans `app.js`, sans code dans l'adresse, `connect()` appelle `/api/session {}` : `remote` et non associé → écran de saisie ; associé → `body.dataset.remote`, flux sans `token`, « Nouvel agent », réglages, attente, « Aller au projet » et achats masqués. Une réponse redirigée ou illisible à distance recharge la page (session Access expirée), au plus une fois par minute. Si la Task 1 a montré une mise en tampon : à distance, remplacer le flux par `/api/state` (ajouté à `REMOTE_ACTIONS`) toutes les 3 s, la page comptant comme spectateur pendant 10 s après chaque appel ; test dédié.
- [ ] **Step 4:** `npm test` → PASS. Vérifier dans le navigateur, à 390 points de large, avec le faux Claude : saisie du code, fiche, autorisation.
- [ ] **Step 5: Commit** (sur accord) `feat: ajoute l'accès téléphone à la page`

### Task 7: Documentation et essai réel

**Files:** Modify `README.md`, la conception

- [ ] **Step 1:** README : section « Depuis le téléphone » avec les réglages Cloudflare dans l'ordre (Access puis tunnel), les protections, les risques acceptés, et comment retirer un téléphone.
- [ ] **Step 2 (utilisateur):** repointer le tunnel sur `http://127.0.0.1:4517` avec « Protect with Access », relancer le desk, remplir les réglages, associer.
  Expected: une autorisation acceptée depuis le téléphone en 4G ; une navigation privée sans connexion Access ne voit rien ; après « Retirer », le téléphone revient à l'écran de saisie.
- [ ] **Step 3:** Noter les résultats dans la conception. **Commit** (sur accord) `docs: explique l'accès depuis le téléphone`
