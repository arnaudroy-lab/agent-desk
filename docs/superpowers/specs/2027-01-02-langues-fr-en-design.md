# Agent Desk RPG en français et en anglais (conception courte)

Statut : approuvée par Arnaud le 2027-01-02. Lot 1 implémenté ; lots 2 à 5 à venir.

## Intention et pourquoi

Avoir une version EN et FR d'Agent Desk RPG. Le dépôt GitHub est public : je suppose que l'anglais
sert à l'ouvrir à d'autres, sans rien changer pour un utilisateur francophone.

## Objectifs

- Une seule base de code ; la langue est un réglage, pas une seconde copie.
- La même langue sur la page, le téléphone, l'app Mac, les deux écrans et la ligne de commande.
- En français, les textes restent ceux d'aujourd'hui (hors corrections d'accord).

## Non-objectifs

- Pas de troisième langue (le format la permet, on ne la prépare pas davantage).
- On ne traduit pas ce qui vient de l'utilisateur ou des agents : messages, titres de quêtes,
  réponses, commandes, noms de projets, noms de grades personnalisés.
- Les commentaires du code restent en français.

## Où vivent les textes visibles

Volumes approximatifs (recherche automatique), environ 600 textes au total.

| Zone | Fichiers | Volume | Particularités |
|---|---|---|---|
| Page web et téléphone | `public/app.js` (le plus gros), `duel.js`, `phone.js`, `report.js`, `shop-view.js`, `new-agent.js`, `pantheon.js`, `world.js`, `tavern.js`, `chronicle.js`, `grid.js`, `team.js`, `index.html`, `manifest.webmanifest`, `companions.html` | ≈ 400 | phrases composées, pluriels, `fr-FR` écrit en dur pour dates et nombres |
| Catalogues du jeu | `arenas.js`, `sprite.js`, `saga.js`, `regions.js`, `shop.js`, `feats.js`, `gear.js`, `loot.js`, `levels.js` | compris ci-dessus | **partagés avec `src/`** (écran 4 pouces, chronique, hauts faits) |
| Serveur | `src/panel.js` surtout, puis `hooks.js`, `launcher.js`, `folders.js`, `phones.js`, `server.js` | ≈ 90 | erreurs renvoyées à la page, textes envoyés à Claude (« Refusé depuis Agent Desk »…) |
| Ligne de commande | `bin/agent-desk.js`, `src/install.js` | ≈ 20 | la confirmation attend la réponse « oui » |
| App Mac | `mac/AgentDesk.swift` | ≈ 45 | menus, alertes, état du desk |
| Écran rond | `firmware/round-screen/round-screen.ino` | ≈ 30 | police sans accents |
| Écran 4 pouces | `firmware/panel-4848/ui.h` + trames de `src/panel.js` | ≈ 30 + serveur | police accentuée ; boutons de largeur fixe |
| Documentation | `README.md` (313 lignes), `docs/images/` | 1 fichier | captures en français |

## Pièges relevés

1. **Du texte sert de clé.** La classe du héros (« Éclaireur »…) sert à choisir son coup en duel
   (`duel.js`) : il faut un identifiant distinct du libellé.
2. **L'app Mac lit un message d'erreur.** Elle reconnaît « déjà pris » dans la sortie du desk
   (`AgentDesk.swift`) : traduit, le test échoue. Le remplacer par un code de sortie.
3. **Des phrases se modifient après coup.** `world.js` retire « , un monstre y rôde » d'un libellé :
   reconstruire le libellé à la place.
4. **Phrases composées.** L'élision (`of()` dans `public/text.js`), « Épée commun » (accord faux
   aujourd'hui), « le golem s'avance », les pluriels : l'ordre des mots change en anglais
   (« Common sword »). Chaque langue doit composer sa propre phrase.
5. **Texte enregistré.** « Nouvelle quête » est écrit dans les journaux. Les noms de grades
   le sont aussi dans les réglages dès qu'on enregistre un barème. Règle : la valeur par défaut
   française est traduite à l'affichage ; un nom tapé par l'utilisateur est gardé tel quel.
6. **La langue de Node n'est pas fiable.** Sur ce Mac, `Intl` répond `en-US` : s'y fier passerait
   un utilisateur français en anglais.

## Approches envisagées

### Format des traductions

1. **Catalogue par clés (recommandé)** : `public/i18n/fr.js` et `en.js`, appelés par `t('card.stop')`.
   Une entrée est une chaîne ou une fonction pour les phrases composées. Module ES sans dépendance,
   lisible par la page et par `src/`. Un test vérifie que les deux fichiers ont les mêmes clés.
   Coût : remplacer chaque texte une fois.
2. **Le français sert de clé** (`t('Arrêter')`, table anglaise à côté). Diff plus petit au début,
   mais corriger une virgule en français casse la traduction, et deux sens d'un même mot se confondent.
3. **Deux copies** des fichiers, ou traduction du DOM après coup. Écartées : les copies divergent,
   et le DOM ne couvre ni le serveur, ni les écrans, ni l'app Mac.

### Choix de la langue

1. **Un réglage du desk (recommandé)**, enregistré avec « Attente » et réglé dans ⚙ :
   `Automatique / Français / English`. « Automatique » suit la langue du système du Mac
   (`AppleLanguages`) : français si elle commence par `fr`, anglais sinon. Le serveur envoie la
   langue retenue avec chaque mise à jour ; tout le monde la suit.
2. **Chaque appareil suit sa langue** (navigateur, macOS). Rien à régler, mais les écrans ESP32
   n'ont pas de langue à eux, et le desk et le téléphone peuvent se contredire.
3. **Une variable au lancement ou à la compilation.** Simple, mais oblige à reconstruire l'app et à
   reflasher les cartes pour changer.

## Conception

- `src/settings.js` : champ `language` (`fr`, `en`, absent = automatique). La trame du flux porte la
  langue résolue. Depuis le téléphone, on la suit ; on ne la change que depuis le Mac.
- `public/i18n/` : `fr.js`, `en.js`, `index.js` (`t`, formats de date et de nombre). Les nouveaux
  fichiers entrent dans `FILES` de `src/server.js` et dans `test/server.test.js`.
- Les catalogues du jeu gardent leurs identifiants ; leurs libellés passent dans les traductions.
  Le serveur envoie des identifiants (trophées, quête du jour, hauts faits), la page les nomme.
- Ligne de commande : même réglage ; la confirmation accepte « oui » et « yes ».
- App Mac : petite table français/anglais dans le Swift ; la langue vient de la page (canal `desk`
  déjà en place), celle du système avant le démarrage du desk.
- Écrans : les deux tables sont dans le firmware, le desk envoie la langue dans une ligne à part
  (ignorée par un programme flashé avant). Un reflash suffit, une fois. Textes anglais vérifiés
  sur la largeur des boutons.
- README : `README.en.md` à côté de `README.md`, avec un lien en tête de chacun.
- Les tests existants restent en français (langue par défaut des fonctions testées).

## Ordre proposé

Chaque lot est livrable seul.

1. Socle (réglage, `t`, test des clés) et page web, catalogues compris.
2. Messages du serveur et ligne de commande.
3. App Mac.
4. Écrans ESP32.
5. README anglais (captures en anglais plus tard, si voulu).

Le lot 1 est de loin le plus gros. Il touche `text.js` et `shop-view.js`, qui ont des changements
non commités : les commiter (ou les abandonner) avant de commencer.

Entre les lots 1 et 4, le mode anglais reste partiel : ne l'annoncer dans le README qu'à la fin.

## Décisions

1. Catalogue par clés et réglage unique du desk.
2. Les textes envoyés à Claude suivent la langue choisie.
3. `README.md` reste en français, en page d'accueil du dépôt ; `README.en.md` à côté.

## Laissé à la réalisation

Noms des clés, découpage des catalogues, traduction des noms du jeu (à relire par Arnaud),
plan détaillé du lot 1.
