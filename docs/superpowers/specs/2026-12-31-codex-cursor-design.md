# Agent Desk : suivre aussi Codex et Cursor

## But
Voir dans le même desk les agents Claude, Codex et Cursor, et agir sur eux quand l'outil le permet.

## Approches
1. **Script relais (retenue)** : les hooks de chaque outil appellent un script qui transmet au desk ;
   le desk traduit leur format. Affichage, écrans et règles de sécurité servent tels quels.
2. Lire les fichiers de session : moins intrusif, mais on ne pourrait que regarder. Écartée.

## Ce que l'essai a montré (31/12/2026, `spike/capture/`)
| | Codex 0.180 (terminal) | Cursor (application) |
|---|---|---|
| Identifiant | `session_id` | `session_id` / `conversation_id` |
| Dossier | `cwd` | `workspace_roots[0]` (`cwd` vide) |
| Outils | `PreToolUse`, `PostToolUse` (`Bash`) | `preToolUse`, `postToolUse` (`Shell`, `Read`, `Grep`, `Task`) |
| Fin de tour | `Stop` | `stop`, avec les tokens |
| Tokens | `PostModelRequest.token_usage` | `stop` : `input_tokens`, `output_tokens`, `cache_read_tokens` |
| Sous-agents | `SubagentStart/Stop`, `agent_id` | `subagentStart` ; les outils du sous-agent arrivent sous **une autre conversation**, avec `parent_agent_id` |
| Autorisation | `PermissionRequest` : `tool_name`, `tool_input.command`, `description` | pas d’événement dédié |
| Non observé | questions, `SessionEnd` | `subagentStop`, `sessionEnd` |

## Conception
- `bin/agent-desk-hook.js <codex|cursor>` : lit l'événement, l'envoie à `http://127.0.0.1:4517/hook`,
  recopie la réponse. Desk fermé ou erreur : aucune sortie, l'outil continue comme d'habitude.
- `src/adapters.js` : traduit l'événement vers le format interne, et la décision vers le format de l'outil.
  Il n'écrit jamais « autoriser » sans un clic de l'utilisateur.
- Chaque agent porte son outil (`claude`, `codex`, `cursor`), qui choisit le personnage.
- Niveaux : tokens hors cache + sortie, comme pour Claude.
- Sans fin de session reçue, un agent Codex ou Cursor au repos depuis 30 minutes est retiré.
- `agent-desk install codex` et `install cursor` (et `uninstall`) : confirmation, sauvegarde,
  hooks des autres outils conservés. Codex demande ensuite de les approuver avec `/hooks`.

## Par outil
| Action | Codex | Cursor |
|---|---|---|
| Arrêter au prochain outil | refus dans `PreToolUse` | `permission: deny` dans `preToolUse` |
| Envoyer un message | `additionalContext`, ou `decision: block` en fin de tour | `additional_context`, ou `followup_message` |
| Autoriser / refuser | `PermissionRequest` | pas dans cette version |

## Personnages
Un PNG carré par outil (400 px ou plus, fond transparent ou noir), et trois poses de frappe en option.
Les huit grades sont fournis pour Codex et pour Cursor ; le niveau s'affiche quand même. Sans image, le personnage actuel est gardé.

## Hors périmètre
Questions à choix, arrêt forcé du processus, Antigravity, Grok Build en terminal,
personnages par outil sur les écrans ESP32 (étape suivante, avec reflashage).

## À vérifier
- Que la réponse du relais est bien prise en compte par les deux outils.
- Cursor : `beforeShellExecution` indique `sandbox: false` pour une commande hors bac à sable ;
  c'est peut-être le moment où Cursor demande l'autorisation. Piste pour une version suivante.
