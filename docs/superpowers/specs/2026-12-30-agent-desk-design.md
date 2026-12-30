# Agent Desk : conception

Statut : à relire. Date : 30/12/2026.

## Intention

Un poste de contrôle local pour les agents Claude Code : voir d'un coup d'œil ce que fait chacun, répondre à ses questions, accorder ou refuser ses autorisations, l'arrêter. Inspiré d'agents-deck, écrit de zéro, avec ses propres nom et personnages.

## Périmètre

**Dans la V1**
- Claude Code, toutes origines : app Desktop, VS Code, terminal.
- Page web en tuiles, un personnage en pixel art original par agent.
- Autorisations, questions, arrêt.
- Installation et désinstallation des hooks.

**Plus tard** : carte ESP32-S3 ou Raspberry, accès depuis le réseau local, autres agents (Codex…).

**Hors sujet** : envoyer de nouvelles instructions à un agent, statistiques de coût ou de jetons, historique.

**Échec, même si ça marche** : une autorisation accordée sans clic de ta part, ou un agent bloqué parce que le desk est fermé.

## Approches envisagées

1. **Hooks Claude Code (retenue).** Couvre aussi l'app Desktop. Demande de modifier la configuration Claude ; l'arrêt n'agit qu'entre deux outils.
2. **Agents lancés par le desk dans tmux.** Contrôle complet, mais laisse de côté les sessions Desktop et VS Code.
3. **Utiliser agents-deck tel quel.** Rien à construire, mais il répond en tapant dans un terminal et ne pilote pas l'app Desktop. Aucune licence trouvée.

## Ce que l'essai a montré (app Desktop, `spike/`)

| Fonction | Résultat |
|---|---|
| Autoriser (`PermissionRequest`) | Vérifié : la commande s'exécute |
| Refuser | Vérifié : la commande ne s'exécute pas |
| Répondre à `AskUserQuestion` (`PreToolUse` + `updatedInput`) | Vérifié |
| Arrêter (`continue: false` au `PreToolUse` suivant) | Vérifié |

Serveur éteint (app Desktop) : vérifié, Claude demande comme d'habitude, sans erreur visible.

Non vérifié : terminal, VS Code, arrêt forcé, affichage simultané du dialogue de Claude.

En mode auto, `PermissionRequest` n'arrive que pour les actions que Claude aurait demandées (l'essai l'a forcé avec une règle `ask`).

## Architecture

Un seul processus Node.js, sans dépendance, qui écoute sur `127.0.0.1` :

```text
Claude Code ──hooks HTTP──▶ serveur Agent Desk ──SSE──▶ page web
                 ◀──décision──        ▲
              claude agents --json ───┘  (liste des sessions)
```

- **Liste des agents** : `claude agents --json`, interrogé toutes les quelques secondes (nom, dossier, statut), complété par les hooks pour l'activité en direct.
- **État** : en mémoire uniquement. Aucun message ni commande écrit sur disque.
- **Modules** : réception des hooks, registre des sessions, demandes en attente, API et page. Chacun testable seul (`node:test`).

## Comportement

**États d'une tuile** : travaille, attend une autorisation, pose une question, au repos, arrêt demandé, terminé. Les tuiles en attente passent en tête.

**Demandes**
- Le serveur retient la réponse au hook jusqu'au clic, 600 s au plus. Ensuite Claude reprend son comportement habituel.
- Si aucune page n'est ouverte, il répond immédiatement sans décision : rien ne reste bloqué.
- « Répondre dans Claude » rend la main à tout moment.
- Si Claude abandonne la requête, la demande disparaît de la tuile.
- La commande ou le fichier concerné est affiché en entier avant le clic.
- Questions : plusieurs questions, choix multiples et réponse libre.

**Arrêt**
- Arrêt doux, partout : l'agent s'arrête à son prochain outil. La tuile affiche « arrêt demandé ». Tous les outils restent bloqués, sous-agents compris, jusqu'au prochain message.
- Arrêt forcé (choix proposé, à vérifier) : après confirmation, signal au processus donné par `claude agents --json`. S'il se révèle peu fiable pour une origine, il n'y est pas proposé.

**Serveur éteint** : Claude doit se comporter comme sans le desk. À vérifier en premier dans le plan.

## Sécurité

- Écoute locale seulement, contrôle de `Host` et `Origin`, requêtes JSON uniquement.
- Les décisions exigent un jeton aléatoire, renouvelé à chaque démarrage, jamais écrit sur disque. Le lien affiché au démarrage ne porte qu'un code à usage unique (10 minutes), que la page échange contre le jeton : l'historique du navigateur est lisible par un agent. Après un rechargement, Entrée dans le terminal donne un nouveau lien. Sans lui, un agent pourrait appeler l'API avec `curl` et s'autoriser lui-même.
- Limite assumée : un programme malveillant lancé sous ton compte reste hors de portée de cette protection.
- Contenu des agents affiché comme texte, jamais interprété comme HTML.

## Installation

Une commande `install` ajoute les hooks à `~/.claude/settings.json` : elle montre les changements, demande confirmation et garde une copie de sauvegarde. `uninstall` ne retire que ses propres entrées. Les hooks d'agents-deck ou d'autres outils restent intacts.

## Laissé à la réalisation

Dessin des personnages et animations, mise en page, port par défaut, fréquence d'interrogation, organisation des fichiers.
