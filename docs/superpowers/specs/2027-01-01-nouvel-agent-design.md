# Nouvel agent : lancer Claude depuis le desk

Date : 1er janvier 2027. Statut : proposition, à valider.

## Pourquoi

Le desk observe des agents lancés ailleurs et ne peut leur parler que lorsqu'un hook est en cours. Un agent au repos est hors de portée : c'est l'écart le plus gênant face à agents-deck et AgentsRoom.

## Objectifs

- Lancer un agent Claude depuis le desk, dans un dossier de projet, avec un premier message.
- Lui écrire à tout moment, au repos comme au travail.
- Traiter ses autorisations et ses questions dans la fiche, comme aujourd'hui.

## Hors périmètre

- Codex et Cursor.
- Un terminal dans la page, les commandes `/`, le choix du modèle.
- Écrire aux agents lancés ailleurs : leur suivi ne change pas.
- L'envoi de messages depuis les écrans ESP32 (ils gardent les autorisations).

## À éviter

- Qu'un agent puisse s'autoriser lui-même ou taper dans un autre agent.
- Qu'une page ou un programme fasse exécuter du code dans un dossier que tu n'as pas approuvé.
- Qu'un lancement consomme des crédits d'API à ton insu.

## Approches examinées

| Approche | Pour | Contre |
|---|---|---|
| **A. Claude sans terminal** (`-p` avec flux JSON) | Aucune dépendance ; seul le desk tient l'entrée du processus | Pas l'interface habituelle |
| B. Claude dans tmux | Vraie interface, reprise immédiate | Tout programme du compte peut taper dans la session, donc s'autoriser |
| C. Terminal dans la page | Le plus proche d'AgentsRoom | Deux dépendances ; le lien du desk devient un accès au terminal |

**Choix : A**, retenu après essai.

## Ce que l'essai a montré

Deux messages à un même processus (`claude 2.1.358`, modèle haiku, dossier vide, hooks redirigés vers un script) :

- le processus attend entre deux messages (45 s vérifiées) ;
- `UserPromptSubmit`, `PreToolUse`, `PermissionRequest`, `PostToolUse`, `Stop` et `SessionEnd` arrivent par les hooks ;
- une autorisation accordée après 3 s exécute la commande ;
- aucune clé API n'a servi. Que l'usage soit compté sur l'abonnement reste à vérifier dans le compte.

Essais suivants, avec la fonction réalisée :

- un message envoyé pendant un tour est pris en compte dans ce tour ;
- la reprise par `claude --resume` garde la mémoire (essayée avec `-p`) ;
- l'outil de question (`AskUserQuestion`) n'existe qu'avec `--permission-prompt-tool stdio`, que l'aide de la commande ne décrit pas pour cette valeur (c'est ce qu'utilise le SDK) ;
- avec cette option, Claude envoie sa demande d'autorisation par la sortie en même temps qu'il appelle le hook : un hook qui autorise l'emporte et la demande est annulée ; un hook qui s'abstient laisse Claude attendre, et le desk refuse alors.

Non essayé : une attente de plusieurs heures.

## Conception

### Lancement

- La première case vide de la grille devient **« + Nouvel agent »** (l'en-tête n'a plus de place).
- Quand toutes les cases sont prises, une grille de plus s'ouvre, avec ce bouton. On passe d'une grille à l'autre en glissant (doigt, souris ou pavé tactile) ou par les flèches sur les côtés ; des points en bas indiquent la grille affichée.
- Le formulaire demande un dossier parmi ceux que le desk a déjà vus, et un premier message.
- **Nouveau projet** : un emplacement (un dossier qui abrite déjà un projet connu) et un simple nom. Le desk crée le dossier vide, refuse s'il existe déjà, et ne demande une confirmation que si l'emplacement lui transmet des réglages (`.claude`, `.mcp.json` ou dépôt Git autour).
- Le desk exécute `claude -p --input-format stream-json --output-format stream-json --verbose --permission-prompt-tool stdio --session-id <uuid>` dans ce dossier. Les hooks déjà installés s'appliquent.
- Mode d'autorisation : `manual`, toujours. Aucune option pour le relâcher.
- `ANTHROPIC_API_KEY` est retirée de l'environnement du processus.
- Quatre agents lancés à la fois au plus.
- Sans les hooks Claude installés, le bouton explique comment les installer et ne lance rien.

### Dossiers approuvés

Les hooks ne sont pas authentifiés : un programme local peut annoncer un faux dossier. Et `claude -p` ne demande pas si l'on fait confiance au dossier : les réglages du projet, hooks compris, s'y appliquent d'office.

- Le desk retient les dossiers vus (`~/.agent-desk/folders.json`, lisible par ton compte seulement).
- Au premier lancement dans un dossier, une confirmation affiche le **chemin complet** et prévient que ses réglages s'exécuteront. L'approbation est ensuite retenue.
- La page envoie un numéro de dossier de cette liste, jamais un chemin.

### Dans la fiche

- Le champ **Message** est toujours actif ; le texte part sur l'entrée du processus.
- La dernière réponse s'affiche comme aujourd'hui.
- « Répondre dans Claude » n'a pas de sens ici : il est masqué.
- **Arrêter** refuse le prochain outil, comme aujourd'hui. **Terminer** ferme l'entrée du processus ; **Arrêt forcé** le coupe.
- **Reprendre dans un terminal** copie `claude --resume <id>`, une fois l'agent terminé.
- Une marque distingue les agents lancés par le desk.

### Quand personne ne répond

Sans page ouverte, ou après 10 minutes, la demande est rendue à Claude qui, sans terminal, **la refuse**. C'est le comportement le plus sûr ; la fiche le signale.

### Arrêt du desk et erreurs

- Quitter le desk termine les agents qu'il a lancés. Leur conversation reste reprenable.
- Si le processus ne démarre pas ou s'arrête sur une erreur, la fiche affiche les dernières lignes de sa sortie d'erreur.

## Découpage

- `src/launcher.js` : processus, entrée, sortie, fin. La commande est injectable pour les tests.
- `src/folders.js` : dossiers vus et approuvés.
- `src/server.js` : routes `/api/folders`, `/api/launch`, `/api/end` ; `/api/message` écrit au processus pour ces agents.
- `public/new-agent.js` : formulaire et confirmation.
- `public/app.js` : case « Nouvel agent » et différences de la fiche.

## Vérifications avant de dire « fini »

- Tests avec un faux `claude` : arguments, environnement, refus d'un dossier non approuvé, plafond, fin de processus.
- Un essai réel pour les questions à choix et pour un message envoyé pendant un tour.

## Laissé à la réalisation

L'aspect du formulaire et de la marque, le nombre de lignes d'erreur affichées, le nom affiché (par défaut, celui du dossier).
