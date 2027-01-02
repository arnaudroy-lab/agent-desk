<p align="center">
  <img src="docs/images/banniere-rpg.webp" width="640" alt="Agent Desk RPG : suivre ses agents devient un jeu. Les grades du héros, la fiche d’une demande d’autorisation sur un ordinateur portable, les personnages de Claude, Codex et Cursor et les robots des sous-agents">
</p>

# Agent Desk RPG

Poste de contrôle local pour les agents Claude Code, Codex et Cursor : une tuile par agent, avec réponses aux questions, autorisations et arrêt. Node.js 22 ou plus, sans dépendance.

**Suivre ses agents devient un jeu.** Chaque agent est un héros qui évolue à mesure qu'il travaille : il gagne des niveaux et change d'allure, de Curieux à Maître Tech en passant par Développeur, DevOps ou Architecte IT. Claude, Codex et Cursor ont chacun leur personnage, et les sous-agents forment une équipe de petits robots qui sortent de l'œuf puis grandissent. Une montée de niveau se fête : étincelles, halo doré, et un héros qui clignote entre ses deux allures quand il change de grade. Le détail est dans [Niveaux](#niveaux).

## Utilisation

Lance le desk toi-même, dans un terminal qu'aucun agent ne peut lire (pas le panneau Terminal de Claude Desktop, ni tmux) :

```bash
node bin/agent-desk.js start
```

Ajoute les hooks à Claude Code, une seule fois :

```bash
node bin/agent-desk.js install
```

Ouvre le lien affiché, puis de nouvelles sessions Claude. Le lien ne sert qu'une fois : après un rechargement de la page, appuie sur Entrée dans le terminal pour en obtenir un nouveau.

Pour tout retirer :

```bash
node bin/agent-desk.js uninstall
```

## App Mac

Une icône dans la barre des menus, une app en fenêtre et des compagnons sur le bureau. L'app lance elle-même le desk : arrête d'abord celui d'un terminal (Ctrl+C).

```bash
sh mac/build.sh
open "mac/build/Agent Desk RPG.app"
```

Reconstruis l'app si le projet ou Node change de place.

### Barre des menus

![Le popup : la grille des agents, puis la fiche d’un agent qui demande une autorisation](docs/images/app-popup.png)

*Agents de démonstration.*

Un clic sur l'icône ouvre le popup. L'icône passe à l'orange et affiche le nombre d'agents qui ont besoin de toi. « Épingler » garde le popup ouvert, « Ouvrir en grand » passe à l'app en fenêtre et « Quitter » arrête le desk.

Un clic droit (ou Ctrl+clic) sur l'icône ouvre un menu : « Afficher le desk », « Garder le desk au premier plan », « Ouvrir en grand », « Compagnons sur le bureau », « Lancer à l'ouverture de session » (désactivé par défaut) et « Quitter Agent Desk ».

Tant que l'app tourne, les demandes d'autorisation attendent dans le desk : « Répondre dans Claude » les rend à Claude.

### App en fenêtre

![La grande fenêtre : la grille et la fiche côte à côte](docs/images/app-fenetre.png)

![La fiche d’un agent et son équipe : un robot par sous-agent](docs/images/app-equipe.png)

*Agents de démonstration.*

La grille reste visible à côté de la fiche, et la fenêtre s'élargit le temps qu'une fiche est ouverte. Ouverte, elle apparaît dans le Dock et dans Cmd+Tab comme les autres apps.

### Alertes et chronique

- **Alertes :** quand un agent demande une autorisation, pose une question ou t’attend, l’app Mac envoie une notification et joue un petit air 8 bits. Les deux se désactivent dans le menu du clic droit. macOS demande ton accord à la première alerte.
- **Agent sans nouvelle :** un agent au travail qui ne donne plus signe de vie depuis 10 minutes est marqué « ⚠ sans nouvelle » et déclenche la même alerte. Une commande très longue le déclenche aussi : le desk ne peut pas la distinguer d’un blocage.
- **Chronique du jour (📜) :** les quêtes, les projets et les trophées depuis minuit. Elle se lit dans les journaux, limités aux 50 dernières quêtes de chaque session.
La chronique a deux autres onglets :

- **Semaine :** une image des sept derniers jours (héros, quêtes réussies, niveaux gagnés, boss vaincus), à copier pour la partager. Aucun nom de projet ni titre de quête n’y figure.
- **Conso :** les tokens d’entrée et de sortie par jour, par projet et par outil. Le suivi commence à l’installation de cette version.

### Fiche de personnage

<p align="center"><img src="docs/images/fiche-personnage.png" width="360" alt="Fiche d’un agent : classe Forgeron, quatre caractéristiques, trophées et journal des quêtes"></p>

La fiche d’un agent montre ce que son héros a fait : **Exploration** (lectures, recherches), **Forge** (modifications), **Combat** (commandes) et **Commandement** (sous-agents). La plus forte donne sa classe : Éclaireur, Forgeron, Guerrier ou Capitaine. Sept trophées se gagnent, et chaque message envoyé devient une quête, avec sa durée et son équipe.

Les compteurs et le journal sont enregistrés par session dans `~/.agent-desk/pets.json`, lisible par ton compte seulement. De chaque message, le journal garde la première ligne, 60 caractères au plus : n’y commence pas par un secret. Seuls les 100 journaux les plus récents sont conservés, et une quête encore en cours à l’arrêt du desk n’est pas gardée.

### Compagnons sur le bureau

Un personnage par agent (cinq au plus) reste posé par-dessus les autres fenêtres. Il tape quand l’agent travaille et affiche une bulle quand il a quelque chose à dire. Ses sous-agents au travail le suivent en mini-robots. Un clic ouvre sa fiche, un glisser place chacun où tu veux (sa place est retenue par dossier), et un clic droit sur l’un d’eux le masque. Le menu de l’icône (clic droit) choisit lesquels afficher, ou les masque tous.

![Quatre compagnons sur le bureau : au travail avec ses robots, en attente d’une autorisation, terminé et au repos](docs/images/compagnons.png)

*Agents de démonstration.*

## La partie RPG

Suivre ses agents se joue aussi comme un jeu de rôle. Butin et terres viennent des quêtes réussies ; les [niveaux](#niveaux) des héros, eux, se comptent en tokens. Le bouton 🍺 ouvre la taverne, d’où part la carte, et de la carte les duels.

<p align="center">
  <img src="docs/images/rpg-taverne.webp" width="300" alt="La taverne : les héros au coin du feu avec leur sac de butin, ceux qui travaillent à table face à leur boss">
  <img src="docs/images/rpg-carte.webp" width="300" alt="La carte du monde : un château, des villages et des campements, avec les héros au travail et le titan de la semaine">
  <img src="docs/images/rpg-duel.webp" width="300" alt="Un duel dans la forêt maudite : un héros face au loup des brumes, avec ses techniques">
</p>

*Agents de démonstration.*

### Taverne

La grille laisse la place à une salle, en grand comme en popup. Au comptoir, ceux qui ont besoin de toi ; aux tables, ceux qui travaillent ; au coin du feu, ceux qui se reposent. Un clic ouvre la fiche. Une bulle permet d’autoriser une commande courte ou de refuser sans quitter la salle, et les sous-agents se tiennent à côté de leur héros. L’écran 4 pouces a la même salle (bouton « Taverne ») ; on y répond depuis la fiche, en touchant le héros.

### Quêtes et boss

Chaque message envoyé à un agent devient une **quête**, avec sa durée et son équipe. On la retrouve dans le journal de la fiche et dans la chronique du jour.

Une quête qui résiste fait paraître un **boss** : un golem au-delà de 3 minutes, un gobelin si un outil échoue, un dragon après 15 minutes. Sa vie baisse à chaque action réussie, mais c’est un jeu : elle ne dit pas quand le tour finira. Il disparaît à la fin du tour.

### Butin

<p align="center"><img src="docs/images/rpg-butin.webp" width="455" alt="Le sac de butin d’une fiche : une épée rare, un marteau et deux parchemins"></p>

Chaque quête réussie dépose un objet dans le sac du héros, selon ce qu’il a surtout fait : **parchemin** (lectures), **marteau** (modifications), **épée** (commandes) ou **étendard** (sous-agents). L’objet est rare s’il a fallu vaincre un golem ou un gobelin, légendaire contre un dragon. Le sac s’ouvre depuis la fiche, et un petit sac près du héros signale un butin pas encore regardé. Un objet se vend à la boutique ou se garde : un objet rare ou légendaire gardé ajoute une potion aux duels du héros (3 au plus), alors qu’un objet vendu quitte le sac.

### Boutique et quête du jour

Le bouton 🪙 de la taverne ouvre la boutique. Dans l’onglet **Butin**, un objet se vend contre des pièces (1, 3 s’il est rare, 10 s’il est légendaire) et quitte alors le sac ; **Tout vendre** ne prend que les communs. Les objets gagnés avant l’arrivée de la vente gardent leurs pièces et restent au sac. Les pièces achètent des décorations posées dans la salle.

Chaque jour a sa **quête du jour** (par exemple trois quêtes réussies sur un même projet), qui rapporte 10 pièces de plus. Elle se lit dans la boutique et dans la chronique.

<p align="center"><img src="docs/images/rpg-boutique.webp" width="360" alt="La boutique, onglet Butin : la forge, puis les objets à vendre avec leur prix"></p>

### Armurerie

Le second onglet de la boutique vend de quoi équiper les héros. Après un achat, la boutique demande pour quel héros ; chaque objet dit ensuite qui le porte, avec « Changer » et « Reprendre ». Il reste au projet, se change aussi depuis la fiche d’un agent (section **Équipement**), se voit autour de son héros et compte en duel.

| Emplacement | Objets et prix en pièces | En duel |
|---|---|---|
| Arme | épée courte 20, hache de guerre 60, lame runique 150 | +1 à +3 dégâts |
| Bouclier | bois 15, acier 50, égide dorée 120 | −1 à −3 dégâts subis |
| Compagnon | chouette 30, loup 90, phénix 250 | +1 à +3 PV par tour |

Le deuxième objet de chaque ligne demande 3 boss vaincus, le troisième 10 (une quête réussie au butin rare ou légendaire). Chaque objet s’achète une fois et n’est porté que par un héros. L’équipement suit le **projet** : les sessions d’un même dossier le partagent.

### Carte du monde

Le bouton 🗺 montre les projets comme des terres : campement, puis village à 5 quêtes réussies, puis château à 25. Les héros au travail se tiennent sur la leur, et un clic ouvre leur fiche. Le monde compte neuf régions : on passe à la voisine en glissant, avec les flèches ou sur la petite grille sous la carte. Les projets s’installent au Village, puis dans les Plaines, au Lac, au Désert et dans les Montagnes, huit au Village et sept ailleurs, trente-six en tout ; au-delà, ceux où travaille un héros passent d’abord.

### Duel pour passer le temps

Quatre lieux, chacun au milieu de sa région : la cour d’entraînement, la forêt maudite, la crypte oubliée et le volcan. On entre avec un héros du niveau requis (1, 5, 10 ou 20), ou après avoir gagné le lieu précédent. Chacun a son décor et ses trois monstres, de plus en plus forts : au niveau d’entrée, mieux vaut être équipé. Toucher un lieu où un duel est en cours le reprend. Le niveau compte en combat : +2 PV par niveau jusqu’au 16, puis +1 jusqu’au 36, +1 dégât aux niveaux 8 et 16, et des techniques, une fois chacune par combat : **coup puissant** (niveau 5, dégâts doublés), **second souffle** (niveau 10, rend la moitié des PV), **riposte** (niveau 20, renvoie le grand coup). Avant le combat, tu **choisis ton héros**. Le duel se joue au tour par tour. Le monstre annonce son coup ; à toi de **frapper**, de **parer** le grand coup ou de boire une **potion** (les objets rares du sac en donnent davantage). Le duel se met en pause dès qu’un agent a besoin de toi, et ne rapporte ni pièce ni niveau.

Les monstres des trois derniers lieux ont chacun une particularité, dite sous leur nom : **carapace** (les frappes font moitié moins), **craint la parade** (riposte doublée), **régénère** (sauf après un coup puissant ou une parade réussie), **insaisissable** (esquive une frappe sur trois). Une victoire accroche le **trophée** du lieu dans la taverne et donne au héros un **titre** : Recrue, Pisteur, Gardien, Tueur de dragon.

### Boss de projet et lieux

Quand la quête d’un agent résiste (un échec d’outil, ou plus de trois minutes), son monstre paraît sur la carte à côté de la terre du projet, avec un « ! » si l’agent est sans nouvelle ; le toucher ouvre la fiche. Chaque région libre a son lieu : le **marchand** au Lac (boutique), le **tableau des quêtes** aux Plaines (chronique), la **caravane** au Désert (bilan de la semaine) et le **panthéon** aux Montagnes (héros, titres, lieux conquis).

### Son

Le jeu a ses effets et ses musiques « 8 bits », créés par le navigateur, sans fichier audio : coups et parades en duel, achats et ventes, portes des bâtiments, niveau gagné, et un signal quand un agent a besoin de toi (l’app Mac garde le sien, réglé dans son menu). La musique suit la taverne, la carte ou le duel. Tout se règle dans ⚙, onglet **Son** (effets, musique, volume), appareil par appareil. Au départ, les effets sont activés et la musique coupée. Aucun son ne part avant un premier clic ou toucher.

### Forge, bestiaire et hauts faits

Dans l’onglet **Butin** de la boutique, la **forge** change trois objets communs d’un héros en un objet rare : les pièces restent les mêmes, mais le rare gardé donne une potion de duel.

Le panthéon tient un **bestiaire** des quinze monstres (les trois des projets et les douze des arènes) et six **hauts faits**, acquis une fois pour toutes. Certains paient des pièces, d’autres accrochent à la taverne une décoration qui ne s’achète pas : 10 dragons, 50 monstres de projet, le bestiaire complet, 5 objets forgés, une quête réussie sept jours de suite, un titan abattu.

<p align="center">
  <img src="docs/images/rpg-pantheon.webp" width="300" alt="Le panthéon : la vie du titan de la semaine et la liste des hauts faits">
  <img src="docs/images/rpg-bestiaire.webp" width="300" alt="Le bestiaire : les monstres vaincus avec leur nombre, les autres en ombres">
</p>

### Classes

La classe de la fiche, d’après ce que l’agent a le plus fait, donne une technique en duel, une fois par combat : **Éclaireur** (Repérage, ignore carapace et esquive), **Forgeron** (Enclume, bloque le coup), **Guerrier** (Taillade, frappe une fois et demie), **Capitaine** (Renforts, frappe plus fort et rend 8 PV).

### Titan de la semaine

Un titan de 60 points de vie menace la carte du lundi au dimanche. Chaque quête réussie, tous projets confondus, lui en retire 1, 3 si elle a fait paraître un golem ou un gobelin, 10 contre un dragon. Un appui sur son panneau ouvre le panthéon.

## Codex et Cursor

Leurs agents apparaissent dans le même desk, une fois les hooks installés :

```
node bin/agent-desk.js install codex     # puis, dans Codex, /hooks pour approuver
node bin/agent-desk.js install cursor
```

`uninstall codex` ou `uninstall cursor` les retire. Les hooks des autres outils sont conservés.

| Action | Codex | Cursor |
|---|---|---|
| Voir, arrêter au prochain outil, envoyer un message | Oui | Oui |
| Autoriser ou refuser | Oui | Non |
| Questions à choix, arrêt forcé | Non | Non |

- Les niveaux se calculent sur les tokens reçus depuis l’installation.
- Le pourcentage de contexte de Codex est approximatif, et Cursor ne le donne pas.
- Sans nouvelle depuis 4 heures, un agent Codex ou Cursor au repos est retiré.
- Chacun a son personnage, avec les huit grades : `public/heroes/codex/` et `public/heroes/cursor/`.
- Les écrans ESP32 les affichent aussi, une fois leur programme reflashé.

## Niveaux

Les niveaux se comptent comme dans agents-deck, sur les tokens d'entrée et de sortie de la session (hors cache) : niveau 2 à 62 500 tokens, puis chaque seuil vaut 1,25 fois le précédent (niveau 10 vers 373 000). Le personnage change de grade : Curieux, Apprenti (niveau 5), Développeur (10), Administrateur (15), DevOps (20), Architecte IT (25), Expert Sécurité (30), Maître Tech (40, environ 300 millions de tokens). Une pastille de couleur distingue les projets. Quand un agent travaille, le personnage tape au clavier (quatre poses par grade : `nom.png`, `nom-a.png`, `nom-b.png`, `nom-c.png`, de même taille). Les images sont dans `public/heroes/`. Les compteurs, niveaux, places et le journal des quêtes sont enregistrés dans `~/.agent-desk/pets.json`.

## Nouvel agent

La première case vide de la grille, **+ Nouvel agent**, lance Claude depuis le desk : choisis un dossier où le desk a déjà vu travailler un agent, ou **+ Nouveau projet** (un emplacement à côté d'un projet connu et un nom : le desk crée un dossier vide), puis écris un premier message. Les hooks Claude doivent être installés. Quand les 16 cases sont prises, une grille de plus s'ouvre ; on passe de l'une à l'autre en glissant, avec les flèches ‹ › ou avec ← →.

- Au premier lancement dans un dossier, le desk affiche son chemin et demande ton accord : les réglages du projet, hooks compris, s'exécutent ensuite sans autre question.
- Le champ **Message** reste ouvert, que l'agent travaille ou non.
- Claude tourne sans terminal, en mode d'autorisation `manual`. Les demandes arrivent dans la fiche ; sans page ouverte, ou après 10 minutes, elles sont refusées.
- **Terminer** ferme la session, **Arrêt forcé** la coupe. Quitter le desk coupe les agents qu'il a lancés.
- Une fois l'agent fini, **Reprendre dans un terminal** copie la commande `claude --resume`.
- Quatre agents lancés à la fois au plus. `ANTHROPIC_API_KEY` est retirée de leur environnement.

## Depuis le téléphone

Voir les agents, répondre à leurs demandes et en lancer de nouveaux (« Nouvel agent », case libre de la grille) depuis le navigateur du téléphone. Un téléphone associé peut donc agir sur ton Mac : retire-le s'il est perdu. L'accès est éteint par défaut. Deux modes, au choix dans **Réglages → Téléphone**.

### Réseau local seulement

Le Mac et le téléphone sur le même Wi-Fi, sans rien installer. Coche l'accès, choisis **Réseau local seulement** et enregistre. Ouvre sur le téléphone l'une des adresses affichées (`https://…:4580`). Il avertit que le certificat est inconnu : compare son empreinte avec celle du Mac avant de continuer. Puis **Associer un téléphone** : scanne le QR code avec l'appareil photo, ou ouvre l'adresse et tape le code. macOS peut demander d'autoriser les connexions entrantes.

### Sur l'écran d'accueil

Sur iPhone (Safari) : **Partager**, puis **Sur l'écran d'accueil**. Sur Android (Chrome) : menu **⋮**, puis **Ajouter à l'écran d'accueil** ou **Installer l'application**. Si le raccourci redemande un code, tape-le : scanner le QR code rouvrirait le navigateur. En réseau local, le certificat non reconnu peut empêcher l'installation complète.

### Par Cloudflare (partout)

Par un tunnel protégé par Access ; le desk reste fermé au réseau. Dans Cloudflare, **dans cet ordre** :

1. Crée une application Access pour l'adresse choisie (par exemple `desk.mondomaine.fr`) avec une seule règle : autoriser ton adresse e-mail.
2. Ajoute ensuite à ton tunnel le nom d'hôte `desk.mondomaine.fr` vers `http://127.0.0.1:4517`, avec **Protect with Access** activé et **HTTP Host Header** vide.

Puis dans le desk, **Réglages → Téléphone** : coche l'accès, saisis l'adresse, le nom d'équipe, l'identifiant d'application (AUD) et ton e-mail, enregistre, et clique sur **Associer un téléphone**. Sur le téléphone, ouvre l'adresse, passe le contrôle Access et tape le code.

Le téléphone peut voir, autoriser, refuser, répondre, écrire, arrêter et lancer un agent. La [partie RPG](#la-partie-rpg) s’y joue aussi : taverne, carte, boutique, panthéon et duels. Il ne peut changer aucun réglage du desk. Le desk vérifie lui-même la signature d'Access, et **Retirer** coupe un téléphone aussitôt.

Risques à connaître : un téléphone déverrouillé entre d'autres mains permet d'autoriser des commandes sur ton Mac, et Cloudflare peut lire ce qui passe. Tu n'es pas prévenu quand la page est fermée.

## Comportement

- Desk arrêté ou page fermée : Claude demande comme d'habitude.
- Une demande est retenue 10 minutes au plus.
- Un clic sur une tuile ouvre sa fiche, où se trouvent les demandes et les boutons d'arrêt.
- « Aller au projet » ouvre le dossier de l'agent dans Visual Studio Code ou Cursor, sinon le montre dans le Finder.
- La fiche montre aussi la dernière réponse de l'agent (gardée en mémoire seulement), son contexte et ses tokens ; ← → passe à l'agent suivant.
- « Répondre dans Claude » rend la main à tout moment.
- Le bouton « Message » de la fiche ouvre un champ qui envoie un message à un agent au travail. Claude le reçoit après son prochain outil, ou au moment où il allait s'arrêter, comme un retour du desk et non comme un message tapé par toi. Pour un agent au repos lancé ailleurs, le bouton est grisé et le champ fermé : écris-lui dans Claude.
- « Attente » (en haut) retient un agent qui vient de finir, pendant 30 secondes, 1, 2, 5 ou 9 minutes, pour que tu lui répondes depuis le desk. Désactivée par défaut. Pendant ce temps Claude l'affiche encore au travail et un message tapé dans Claude patiente : « Arrêter maintenant » le libère tout de suite.
- La fiche liste les sous-agents en cours, avec leur type et leur dernière action, et dit lequel demande une autorisation.
- Une commande lancée en arrière-plan est signalée sur la tuile (« ⏳ arrière-plan ») et détaillée dans la fiche, jusqu'à sa fin.
- Le bouton ⚙ ouvre les réglages. Les onglets **Claude**, **Codex** et **Cursor** règlent chacun leur barème : tokens du niveau 2, multiplicateur, nom et niveau de chaque grade.
- L'onglet **Hooks** montre l'état des trois installations et permet d'installer, mettre à jour ou retirer. Une confirmation affiche le fichier et les événements avant d'écrire, et une sauvegarde est créée.
- Dans la fiche d'un agent qui a des sous-agents, **Équipe** ouvre une vue façon jeu de rôle : PV (contexte restant), XP (niveau suivant) et un robot par sous-agent, qui sort de l'œuf puis grandit avec ses actions. Un sous-agent fini reste affiché, grisé, jusqu’à ton prochain message. Images dans `public/heroes/subagent/`.
- « Arrêter » agit tout de suite si l'agent attend une réponse, sinon à son prochain outil. Il bloque ensuite tous les outils, sous-agents compris, jusqu'à ton prochain message. Il ne coupe ni une réflexion ni une commande en cours.
- « Arrêt forcé » coupe le processus de la session, après confirmation.
- En mode auto, seules les actions que Claude aurait demandées arrivent au desk.

## Limites

- Il empêche un agent de s'autoriser par l'API, mais pas un programme malveillant lancé sous ton compte.
- Hooks installés et desk arrêté : un programme local peut prendre le port 4517 et répondre « autoriser » à la place du desk. Lance `uninstall` si tu ne te sers plus du desk.
- Si le réglage `allowedHttpHookUrls` existe sans l'adresse du desk, les hooks ne partent pas.
- Écoute sur `127.0.0.1:4517` uniquement ; pas d'accès depuis le réseau.

## Tests

```bash
npm test
```

## Écran rond (ESP32-S3)

![Écran rond : agent au travail, demande d’autorisation, question à choix multiple](docs/images/ecran-rond.png)

*Rendu en simulateur, avec des agents de démonstration.*

![L’équipe d’un agent sur l’écran rond et dans la fiche du 4 pouces](docs/images/ecrans-equipe.png)

La carte Waveshare ESP32-S3-Touch-LCD-1.46, branchée en USB, affiche un agent à la fois : personnage, état, nom et niveau. Un glissement vers la gauche passe au suivant, vers la droite au précédent, un agent qui a besoin de toi passe devant, sinon celui qui vient de se mettre au travail. Elle permet aussi d'agir :

- **Autorisation :** la commande s'affiche, avec « Refuser » et « Autoriser » (appui maintenu). Si elle ne tient pas en entier (plus de 200 caractères, plus de 6 lignes, accents ou caractères spéciaux), la carte ne propose que « Refuser » : à voir sur le Mac.
- **Questions :** une à la fois, avec cases à cocher (plusieurs choix) ou ronds (un seul), puis « Suivant » ou « Envoyer ». La liste défile au doigt. Un libellé trop long ou dans un autre alphabet renvoie vers le Mac ; la saisie libre aussi.
- **Fin de tour :** « Arrêter maintenant » libère un agent retenu.
- **Arrêter :** appui long sur un agent au travail.
- **Équipe :** un glissement vers le haut montre jusqu'à quatre sous-agents en robots (atténués une fois finis), vers le bas revient à l'agent.

Le personnage suit l'outil : Claude, Codex ou Cursor.

Elle reçoit les noms, états et niveaux, et le texte d'une commande seulement quand celle-ci attend ton accord : jamais les réponses de Claude. Un programme de ton Mac capable d'écrire sur le port USB pourrait fausser ce que l'écran montre : débranche la carte si tu fais tourner des agents auxquels tu ne fais pas confiance.

- Il faut `arduino-cli`, le support `esp32:esp32@3.1.1`, ImageMagick, et les exemples Waveshare dans `firmware/vendor/waveshare-1.46` (https://github.com/waveshareteam/ESP32-S3-Touch-LCD-1.46).
- Compiler : `sh firmware/round-screen/build.sh`. Flasher : `sh firmware/round-screen/build.sh upload /dev/cu.usbmodemXXXX` (remplace le programme présent sur la carte).
- Dire au desk où est la carte, dans `~/.agent-desk/desk.json` : `{"board":"/dev/cu.usbmodemXXXX"}`, puis relancer le desk.
- Revenir au programme d'usine : flasher à l'adresse 0x0 le fichier `.bin` du dossier `firmware/` des exemples.

## Écran 4 pouces (ESP32-4848S040)

![Écran 4 pouces : la grille des agents et la fiche d’une demande d’autorisation](docs/images/ecran-4-pouces.png)

*Rendu en simulateur : la carte n’a pas encore été essayée.*

La carte Guition ESP32-4848S040 reprend le popup, sans la saisie de texte. **Ce programme n'a pas encore été essayé sur la carte**, seulement dans un simulateur sur le Mac.

- **Grille :** seize agents par page, personnages animés et signes, compteurs, « Tous » ou « Besoin de toi », réglage « Attente ». Au-delà de seize, fais glisser vers les côtés ou touche un point en bas ; un point orange signale quelqu'un qui attend. Trois pages au plus (48 agents).
- **Fiche :** toucher une tuile l'ouvre ; état, équipe (un robot par sous-agent, six au plus), commandes en arrière-plan, dernière réponse, contexte et niveau. Glisser passe à l'agent suivant.
- **Actions :** autoriser (appui maintenu, après avoir lu la commande jusqu'en bas), refuser, répondre aux questions à choix, « Répondre dans Claude », « Arrêter maintenant », arrêter, arrêt forcé avec confirmation.
- **Style :** celui de l'app, avec ses polices et les accents.
- **Choix multiples :** cases à cocher quand plusieurs réponses sont possibles, ronds quand une seule compte.
- **Limites :** une commande avec des caractères inhabituels (emoji, espace insécable, autres alphabets) ou de plus de 1500 caractères se refuse depuis la carte mais s'autorise sur le Mac. La saisie libre reste sur le Mac.
- **Ce qui passe par le câble :** les noms et états ; pour la fiche ouverte seulement, le dossier, la dernière réponse de Claude et la demande en cours.

Compiler : `sh firmware/panel-4848/build.sh` (les polices sont dessinées à partir de celles du Mac avec `swift` ; celles d'Apple ne sont pas à redistribuer, ne publie donc pas le programme compilé). Flasher : `sh firmware/panel-4848/build.sh upload /dev/cu.usbserial-XXXX` (remplace le programme d'usine ; la carte passe par un convertisseur USB-série, le nom du port commence par `cu.usbserial` ou `cu.wchusbserial`). Puis ajouter `"panel":"/dev/cu.usbserial-XXXX"` dans `~/.agent-desk/desk.json` et relancer le desk. Les deux écrans peuvent être branchés ensemble.
