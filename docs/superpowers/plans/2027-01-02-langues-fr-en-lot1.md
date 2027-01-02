# FR/EN, lot 1 (socle et page web) : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La page web (ordinateur et téléphone), jeu compris, s'affiche en français ou en anglais selon un réglage du desk.

**Architecture:** Deux catalogues à clés (`public/i18n/fr.js`, `en.js`) et une langue courante unique par processus. Les catalogues du jeu exposent leurs libellés par des accesseurs (`get name()`), ce qui laisse leurs utilisateurs inchangés. Le desk résout la langue et l'envoie dans chaque trame ; la page se réétiquette sans se recharger.

**Tech Stack:** Node.js 22 ou plus, modules ES, `node --test`, aucune dépendance.

**Spec:** `docs/superpowers/specs/2027-01-02-langues-fr-en-design.md`

## Avant de commencer

`git status` doit montrer `public/text.js`, `public/shop-view.js`, `public/style.css`, `test/text.test.js` et `docs/images/rpg-boutique.webp` sans modification. Sinon, **s'arrêter** et demander à Arnaud de les commiter ou de les écarter. Ne pas y toucher soi-même. `npm test` : 408 tests passent avant la première tâche.

## Global Constraints

- Aucune dépendance. Commentaires en français (le pourquoi), identifiants en anglais.
- En français, les textes restent ceux d'aujourd'hui (hors corrections d'accord).
- Langues : `fr`, `en`. Réglage : `auto`, `fr`, `en`. « Automatique » : français si la langue du système commence par `fr`, anglais sinon.
- La langue par défaut de `t` est `fr` : les tests existants restent en français.
- Ne pas traduire ce qui vient de l'utilisateur ou des agents (messages, titres de quêtes, commandes, noms de projets, noms de grades personnalisés).
- Tout nouveau fichier de `public/` entre dans `FILES` (`src/server.js`) et dans `test/server.test.js`.
- Aucun texte traduit ne se garde dans une constante calculée au chargement : utiliser un accesseur ou une fonction. Une copie `{ ...objet }` fige aussi le texte.
- Clés à plat, `zone.nom` (`card.stop`, `arena.yard.name`). Une phrase avec variable, pluriel ou accord est une fonction, jamais une concaténation.
- **Aucun `git commit` sans l'accord explicite d'Arnaud** : préparer, montrer, attendre. Messages Conventional Commits.
- Hors lot 1 : messages d'erreur du serveur, ligne de commande, app Mac, écrans ESP32, README. Les écrans et le serveur restent en français.
- Ne pas lancer ni arrêter l'app d'Arnaud (port 4517).

## Review Focus

1. Barème enregistré en anglais : les grades par défaut restent stockés en français (test, tâche 4).
2. Changement de langue avec un écran ouvert (réglages, fiche, duel, carte, boutique) : aucun texte de l'ancienne langue ne reste, hors journal du duel déjà écrit (vérification, tâche 7).
3. `desk.json` sans `language` ou avec une valeur inconnue : `auto` (test, tâche 2).
4. Commande `defaults` absente, en échec ou illisible : repli sur `LANG`, puis `fr` (test, tâche 2).
5. Clé absente de `en.js` : le français s'affiche, pas la clé (test, tâche 1).

## Fichiers

| Fichier | Rôle |
|---|---|
| `public/i18n/index.js` (nouveau) | langue courante, `t`, accesseurs, réétiquetage, formats |
| `public/i18n/fr.js`, `en.js` (nouveaux) | les textes |
| `src/system-language.js` (nouveau) | langue du Mac |
| `test/i18n.test.js` (nouveau) | clés identiques, garde contre le français resté dans le code |
| `test/language.test.js` (nouveau) | résolution de la langue et trame |

---

### Tâche 1 : socle de traduction

**Files:** créer `public/i18n/{index,fr,en}.js` et `test/i18n.test.js` ; modifier `src/server.js` (`FILES`), `test/server.test.js:144`.

**Interfaces (Produces):**
- `setLang(lang: string): void` (autre que `fr`/`en` → `fr`), `getLang(): 'fr'|'en'`
- `t(key: string, ...args): string` : entrée texte ou fonction ; repli `fr`, puis la clé
- `localized(target: object, keys: Record<prop, key>): object` : accesseurs énumérables qui appellent `t`
- `bind(node, text: () => string, attribute?: string): node` : écrit `textContent` (ou l'attribut) et le retient par `WeakRef`
- `relabel(): void` : réécrit tout ce qui a été lié
- `formatNumber(n, options?)`, `formatDate(time, options?)`, `formatTime(time)` : `fr-FR` ou `en-GB`
- `fr.js` et `en.js` : `export default { 'clé': 'texte' | (…args) => 'texte' }`

- [ ] **Step 1 : écrire les tests**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import fr from '../public/i18n/fr.js';
import en from '../public/i18n/en.js';
import { t, setLang, getLang, localized, bind, relabel } from '../public/i18n/index.js';

test('les deux langues ont les mêmes clés, de même nature', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fr).sort());
  for (const key of Object.keys(fr)) assert.equal(typeof en[key], typeof fr[key], key);
});

test('le français est la langue par défaut et le repli', () => {
  assert.equal(getLang(), 'fr');
  setLang('de');
  assert.equal(getLang(), 'fr');
  setLang('en');
  fr['test.only'] = 'seulement';
  assert.equal(t('test.only'), 'seulement');
  assert.equal(t('test.absent'), 'test.absent');
  delete fr['test.only'];
  setLang('fr');
});

test('un libellé lié et un accesseur suivent la langue', () => {
  fr['test.word'] = 'Arrêter';
  en['test.word'] = 'Stop';
  const node = bind({}, () => t('test.word'));
  const item = localized({}, { name: 'test.word' });
  assert.deepEqual([node.textContent, item.name], ['Arrêter', 'Arrêter']);
  setLang('en');
  relabel();
  assert.deepEqual([node.textContent, item.name], ['Stop', 'Stop']);
  setLang('fr');
  delete fr['test.word'];
  delete en['test.word'];
});

// Les fichiers déjà traduits : chaque tâche ajoute les siens.
const CONVERTED = [];
const TOKENS = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;

test('aucun texte français ne reste dans les fichiers traduits', async () => {
  for (const file of CONVERTED) {
    const source = await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8');
    const left = (source.match(TOKENS) ?? []).filter((s) => !s.startsWith('/') && /[À-ÖØ-öø-ÿŒœ’«»]/.test(s));
    assert.deepEqual(left, [], file);
  }
});
```

Ajouter `'/i18n/index.js', '/i18n/fr.js', '/i18n/en.js'` à la liste de `test/server.test.js:144`.

- [ ] **Step 2 :** `npm test` → échec (modules introuvables, 404).
- [ ] **Step 3 :** écrire les trois modules (catalogues vides `{}`) et les trois entrées de `FILES`.
- [ ] **Step 4 :** `npm test` → tout passe.
- [ ] **Step 5 :** proposer le commit `feat: ajoute le socle de traduction`.

---

### Tâche 2 : réglage de langue du desk

**Files:** créer `src/system-language.js`, `test/language.test.js` ; modifier `src/settings.js`, `src/server.js`, `bin/agent-desk.js`.

**Interfaces (Produces):**
- `systemLanguage({ platform?, env?, run? } = {}): Promise<'fr'|'en'>` ; sur `darwin`, première entrée de `defaults read -g AppleLanguages` ; sinon ou en échec, `LC_ALL`, `LC_MESSAGES`, `LANG` ; rien d'exploitable → `'fr'`. `run(cmd, args): Promise<{ stdout }>`.
- `settings.language: 'auto'|'fr'|'en'`, `settings.setLanguage(value): Promise<boolean>` ; `auto` n'est pas écrit dans `desk.json`
- `resolveLanguage(choice, system): 'fr'|'en'` (exporté par `src/settings.js`)
- `startServer({ …, systemLang = 'fr' })` ; trame : `language` (réglage) et `lang` (résolue)
- `POST /api/settings` accepte `{ language }` ou `{ holdSeconds }` ; la route reste absente de `REMOTE_ACTIONS`

- [ ] **Step 1 : écrire les tests** (`test/language.test.js`)

```js
test('la langue du Mac vient d’AppleLanguages, avec repli', async () => {
  const run = (stdout) => async () => ({ stdout });
  const fail = async () => { throw new Error('absent'); };
  assert.equal(await systemLanguage({ platform: 'darwin', env: {}, run: run('(\n    "fr-FR",\n    "en-FR"\n)') }), 'fr');
  assert.equal(await systemLanguage({ platform: 'darwin', env: { LANG: 'fr_FR.UTF-8' }, run: run('(\n    "de-DE"\n)') }), 'en');
  assert.equal(await systemLanguage({ platform: 'darwin', env: { LANG: 'en_US.UTF-8' }, run: fail }), 'en');
  assert.equal(await systemLanguage({ platform: 'linux', env: { LANG: 'fr_CA.UTF-8' }, run: fail }), 'fr');
  assert.equal(await systemLanguage({ platform: 'darwin', env: {}, run: run('') }), 'fr');
});

test('le réglage de langue survit au redémarrage et refuse l’inconnu', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'desk-lang-')), 'desk.json');
  writeFileSync(path, JSON.stringify({ language: 'xx' }));
  const settings = createSettings({ path });
  assert.equal(settings.language, 'auto');
  assert.equal(await settings.setLanguage('de'), false);
  assert.equal(await settings.setLanguage('en'), true);
  assert.equal(createSettings({ path }).language, 'en');
  assert.deepEqual([resolveLanguage('auto', 'en'), resolveLanguage('fr', 'en')], ['en', 'fr']);
});
```

Ajouter dans `test/server.test.js`, sur le modèle du test de l'attente (ligne 179) : `{ language: 'en' }` sans jeton → 401 ; avec jeton → la trame suivante porte `language: 'en'` et `lang: 'en'` ; `holdSeconds` inchangé.

- [ ] **Step 2 :** `npm test` → échec.
- [ ] **Step 3 :** implémenter les interfaces ; `bin/agent-desk.js` passe `systemLang: await systemLanguage()` à `startServer`. La langue du système est lue une fois, au démarrage.
- [ ] **Step 4 :** `npm test` → tout passe.
- [ ] **Step 5 :** proposer le commit `feat: ajoute le réglage de langue du desk`.

---

### Tâche 3 : la page applique la langue

**Files:** modifier `public/app.js`, `public/index.html`, `public/i18n/{fr,en}.js`.

**Interfaces:** consomme `setLang`, `getLang`, `t`, `bind`, `relabel`, la trame `lang`/`language`. Produces : `applyLanguage(lang)` dans `app.js`.

- [ ] **Step 1 :** dans `test/i18n.test.js`, ajouter un test : chaque valeur de `data-i18n`, `data-i18n-title` et `data-i18n-aria-label` de `public/index.html` est une clé de `fr.js`, et `index.html` en contient au moins 15.
- [ ] **Step 2 :** `npm test` → échec.
- [ ] **Step 3 :** marquer les textes de `index.html` (le français reste écrit dans le HTML) ; `app.js` les lie au chargement par `bind`. `<h1>` et `<title>` « Agent Desk RPG » restent.
- [ ] **Step 4 :** au chargement, `setLang` d'après `navigator.language` (seule source avant la première trame, et sur l'écran d'association du téléphone). `applyLanguage`, appelé en tête de `events.onmessage`, ne fait rien si la langue est inchangée ; sinon `setLang`, `document.documentElement.lang`, `relabel()`, vide `requestNodes` et `tiles`, met `card = null`, et rouvre les réglages s'ils étaient ouverts (une saisie non enregistrée y est perdue, c'est accepté).
- [ ] **Step 5 :** ajouter aux réglages un onglet « Langue » : liste `Automatique / Français / English` (les deux derniers ne se traduisent pas), valeur prise de `data.language`, envoi par `post('/api/settings', { language })`. Absent sur le téléphone (`remote`). Les boutons « Enregistrer » et « Valeurs d’origine » y sont masqués, comme pour Hooks.
- [ ] **Step 6 :** `npm test` → tout passe. Proposer le commit `feat: applique la langue dans la page`.

---

### Tâche 4 : catalogues du jeu

**Files:** modifier `public/{arenas,sprite,saga,regions,shop,feats,gear,loot,levels,boss,duel}.js`, `public/app.js`, `public/companions.js`, `public/{shop-view,pantheon,chronicle}.js`, `src/pets.js`, `src/server.js`, `public/i18n/{fr,en}.js`, `test/{i18n,chronicle,duel,saga}.test.js`.

**Interfaces (Produces):**
- Clés : `arena.<id>.name|title`, `foe.<arène>.<case>.name|the`, `trait.<id>.name|hint`, `status.<k>`, `mood.<k>`, `stage.<k>`, `skill.<k>`, `class.<id>`, `trophy.<id>.name|hint`, `region.<id>`, `site.<id>`, `deco.<id>`, `daily.<id>`, `feat.<id>.name|hint|deco`, `gear.<id>`, `slot.<id>`, `item.<sorte>`, `rarity.<r>`, `boss.<sorte>`
- `classIdOf(saga): 'scout'|'smith'|'warrior'|'captain'|'novice'` ; `classOf(saga)` reste le libellé
- `CLASS_SKILLS` indexé par ces identifiants ; `newDuel(…, heroClass = 'novice')`
- `lootLabel(kind, rarity): string` dans `loot.js` (« Épée commune », « Common sword »)
- `questTitle(title)` dans `saga.js` : « Nouvelle quête », écrit dans les journaux, se traduit à l'affichage (fiche, sac, chronique) ; tout autre titre reste tel quel
- `stageName(name, key)` et `storedStageName(shown, key)` dans `levels.js` : le premier traduit un nom égal au défaut français, le second rend au défaut français un nom égal au défaut affiché
- Trame : `titleId` (identifiant d'arène ou `null`) à côté de `title` ; chronique : `trophies` devient une liste d'identifiants

- [ ] **Step 1 : écrire les tests** (`test/i18n.test.js`)

```js
test('les catalogues du jeu suivent la langue', () => {
  setLang('en');
  assert.equal(ARENAS[0].name, 'Training yard');
  assert.equal(STATUSES.working.label, 'Working');
  assert.equal(lootLabel('sword', 'common'), 'Common sword');
  assert.equal(classOf({ forge: 3 }), 'Smith');
  assert.deepEqual([questTitle('Nouvelle quête'), questTitle('Panier')], ['New quest', 'Panier']);
  setLang('fr');
  assert.equal(ARENAS[0].name, 'Cour d’entraînement');
  assert.equal(lootLabel('sword', 'common'), 'Épée commune');
  assert.equal(classIdOf({ forge: 3 }), 'smith');
});

test('un grade par défaut reste enregistré en français, un nom choisi reste tel quel', () => {
  setLang('en');
  assert.equal(stageName('Apprenti', 'apprentice'), 'Apprentice');
  assert.equal(storedStageName('Apprentice', 'apprentice'), 'Apprenti');
  assert.equal(stageName('Padawan', 'apprentice'), 'Padawan');
  assert.equal(storedStageName('Padawan', 'apprentice'), 'Padawan');
  setLang('fr');
});
```

Ajouter les dix fichiers de catalogues (sans `duel.js`) à `CONVERTED`. Dans `test/duel.test.js`, remplacer les classes françaises passées à `classed(…)` par les identifiants. Dans `test/chronicle.test.js:24`, attendre `['first-quest']`.

- [ ] **Step 2 :** `npm test` → échec.
- [ ] **Step 3 :** remplacer chaque libellé par un accesseur (`localized`), en gardant les noms de propriétés. Adapter : `shop-view`, `pantheon`, `app` et `chronicle` nomment quête du jour, hauts faits, trophées et titre par identifiant ; `createDuel` lit `name` au dessin au lieu de le copier ; `app.js` (grade, formulaire de barème) et `companions.js` (`setLang(data.lang)`, grade) passent par `stageName`. Traduire les noms du jeu et les lister pour relecture par Arnaud.
- [ ] **Step 4 :** `npm test` → tout passe. Proposer le commit `feat: traduit les catalogues du jeu`.

---

### Tâche 5 : `public/app.js`

**Files:** modifier `public/app.js`, `public/i18n/{fr,en}.js`, `test/i18n.test.js`.

- [ ] **Step 1 :** ajouter `'app.js'` à `CONVERTED` ; `npm test` → échec avec la liste des textes restants.
- [ ] **Step 2 :** traduire tous les textes, y compris ceux sans accent que la garde ne voit pas (`Autoriser`, `Refuser`, `Tous`, `Message`). Textes des constructions uniques : `bind`. `DETAIL`, `HOOK_STATES`, `HOOK_NOTES` deviennent des fonctions ou des accesseurs. `toLocale*('fr-FR')` → `formatNumber`, `formatTime`. « il y a … » et les durées deviennent des entrées fonctions. Les réponses « Oui » / « Non » envoyées à Claude suivent la langue.
- [ ] **Step 3 :** `npm test` → tout passe. Proposer le commit `feat: traduit l'écran principal`.

---

### Tâche 6 : petits modules

**Files:** modifier `public/{grid,team,tavern,alerts,new-agent,phone,sound-pane,companions}.js`, `public/i18n/{fr,en}.js`, `test/i18n.test.js`.

- [ ] **Step 1 :** ajouter ces huit fichiers à `CONVERTED`, plus le test :

```js
test('les bulles, les alertes et le nouvel agent parlent anglais', () => {
  setLang('en');
  assert.equal(bubbleText({ requests: [], status: 'waiting' }), 'Waiting for you.');
  assert.equal(bubbleText({ requests: [{ kind: 'permission', toolName: 'Bash', toolInput: { command: 'npm test' } }] }), 'Allow npm test?');
  setLang('fr');
});
```

- [ ] **Step 2 :** `npm test` → échec.
- [ ] **Step 3 :** traduire. `FIELDS` (`phone.js`) devient une fonction ; la date d'association passe par `formatDate` ; `team.render` met `getLang()` dans sa signature.
- [ ] **Step 4 :** `npm test` → tout passe (les assertions françaises de `test/grid.test.js` restent inchangées). Proposer le commit `feat: traduit la grille, la taverne et les réglages`.

---

### Tâche 7 : écrans de jeu et vérification

**Files:** modifier `public/{duel,world,pantheon,shop-view,chronicle,report}.js`, `public/i18n/{fr,en}.js`, `test/i18n.test.js`.

- [ ] **Step 1 :** ajouter ces six fichiers à `CONVERTED`, plus le test :

```js
test('le duel et le bilan parlent anglais', () => {
  setLang('en');
  assert.equal(bonusText({ attack: 3, guard: 1, heal: 0 }), '+3 damage · −1 taken');
  assert.equal(bonusText({ attack: 0, guard: 0, heal: 0 }), 'No gear');
  assert.match(newDuel(1, () => 0).log, /steps forward\.$/);
  assert.match(weekLines({ done: 1, levels: 2, tokens: 10, bosses: {} }).join(' '), /No boss this week/);
  setLang('fr');
});
```

- [ ] **Step 2 :** `npm test` → échec.
- [ ] **Step 3 :** traduire. `world.js:292` ne retire plus « , un monstre y rôde » d'un libellé : `hunt` reconstruit le libellé entier. `TABS`, `TIERS`, `BOSS_NAMES`, `INTENTS` deviennent fonctions ou accesseurs. `duel.list`, `world.update` et le sac de la boutique mettent `getLang()` dans leur signature.
- [ ] **Step 4 :** `npm test` → tout passe. Puis `git grep -nE "fr-FR" public` → seulement `public/i18n/index.js`.
- [ ] **Step 5 : vérifier à l'écran**, sur un desk d'essai séparé (dossiers vides, port 4599) :

```bash
AGENT_DESK_PORT=4599 AGENT_DESK_HOME="$(mktemp -d)" CLAUDE_CONFIG_DIR="$(mktemp -d)" node bin/agent-desk.js start
```

Ouvrir le lien affiché, créer des agents d'essai par `POST /hook`. En anglais puis en français : grille, fiche avec demande d'autorisation et question, réglages (chaque onglet), taverne, boutique (trois pages), carte, duel, panthéon, chronique (trois onglets), vue équipe, largeur de téléphone (375 px). Changer de langue fiche ouverte puis duel en cours. Aucun mot de l'autre langue, aucun bouton tronqué. Arrêter ce desk d'essai seulement.

- [ ] **Step 6 :** proposer le commit `feat: traduit les écrans de jeu`, et donner à Arnaud la liste des noms anglais du jeu.
