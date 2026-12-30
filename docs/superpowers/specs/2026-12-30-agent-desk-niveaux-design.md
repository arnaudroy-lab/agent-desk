# Agent Desk : grille et niveaux

Statut : à valider. Date : 30/12/2026. Complète `2026-12-30-agent-desk-design.md`.

## Intention

Un desk qu'on a plaisir à garder ouvert, où l'on voit d'un coup d'œil qui travaille et qui attend. Interface inspirée d'agents-deck ; personnages, dessins et code originaux.

## Dans cette version

**Grille**
- 4×4 tuiles carrées par page. Chaque agent garde sa place ; un nouveau prend la première libre. Pages suivantes au-delà de 16, signalées en orange si un agent y attend.
- Vues « Tous » et « Besoin de toi » (agents qui attendent ou travaillent).

**Tuile** : personnage animé, nom, niveau, bordure qui se remplit avec le contexte utilisé, nombre de sous-agents, chapeau propre au dossier. Animations selon l'activité : réfléchit, lit, modifie, lance une commande, cherche sur le web, délègue, compacte, a terminé.

**Fiche** (clic sur une tuile) : demande à autoriser ou question, « Répondre dans Claude », arrêt doux et forcé, tokens, progression vers le niveau suivant. Les règles de sécurité actuelles s'appliquent (commande en entier, délai avant « Autoriser », caractères invisibles affichés).

**Niveaux**
- Nourriture : tokens d'entrée et de sortie, hors cache (lu ou écrit), sous-agents compris.
- Un œuf éclot à 50 000 tokens (niveau 1). Chaque niveau suivant demande 1,25 fois le précédent. Les niveaux ne baissent jamais.
- Allures : petit (1 à 4), moyen (5), grand (10), costaud (20, avec halo).

## Hors version

Faim et cœurs (écartés), envoi d'instructions ou file d'attente (impossible vers les sessions Desktop), coût estimé, déplacement des tuiles à la souris, projets, vue carte.

## Approches

1. **Étendre la page actuelle (retenue).** Même serveur, sans dépendance, dessin sur `canvas`.
2. **Bibliothèque d'interface (React ou autre).** Plus confortable à faire évoluer, mais ajoute une chaîne de construction.
3. **Utiliser agents-deck pour l'affichage.** Rien à dessiner, mais aucun contrôle des sessions Desktop.

## Données

- Tokens et contexte : journaux `~/.claude/projects/**/<session>.jsonl`, lus au fil de l'eau. Une réponse répétée sur plusieurs lignes ne compte qu'une fois.
- Contexte : entrée + cache de la dernière réponse, rapporté à 200 000, ou à 1 000 000 s'il dépasse déjà 200 000. Valeur approchée.
- Le chemin du journal n'est jamais pris tel quel dans un hook : seuls les fichiers `.jsonl` situés sous `~/.claude/projects` sont lus.
- Sur disque, `~/.agent-desk/pets.json` : identifiant de session, tokens comptés, niveau, place. **Aucun message, commande ni jeton.**
- Une session reprise garde son personnage. Après `/clear`, c'est une nouvelle session, donc un nouvel œuf.

## Contraintes

Celles de la première conception : écoute locale, aucune dépendance, aucune autorisation sans clic, contenu des agents jamais interprété comme HTML.

## Laissé à la réalisation

Dessins, couleurs, mise en page de la fiche, fréquence de lecture des journaux.

## Ajout approuvé après essai : fiche détaillée

Bandeau de compteurs (besoin de toi, au travail, finis pas regardés), fiche latérale colorée selon l'état avec la dernière réponse de l'agent, le contexte en segments et le détail des tokens. La dernière réponse est lue dans le journal, gardée en mémoire seulement (4 000 caractères au plus) et jamais écrite sur disque. Toujours hors champ : envoi de consignes, coût, quota.

## Changement approuvé : le personnage de l'utilisateur

Remplace le renard et les paliers de niveaux décrits plus haut.

- Huit images fixes découpées dans la planche fournie par l'utilisateur (`public/heroes/`), une par grade.
- Un niveau tous les 250 000 tokens, à partir du niveau 1 ; nouveau grade tous les dix niveaux, jusqu'au 70.
- L'état de l'agent : cadre coloré, petit signe en haut à droite, sautillement au travail.
- Une pastille de couleur par dossier remplace les chapeaux.
- Le manchot et les logos Docker et Kubernetes du dessin sont à vérifier avant toute publication de l'app.

## Changement demandé : même compte qu'agents-deck

Remplace le barème précédent : seuils à 50 000 × 1,25^(niveau − 1) tokens d'entrée et de sortie, niveau 1 à partir de zéro ; grades aux niveaux 5, 10, 15, 20, 25, 30 et 40.
