# Les arènes sur la carte — descriptif

## Pourquoi

Le duel n'a qu'un lieu et se gagne sans équipement, pourvu qu'on pare les grands coups. Des lieux de plus en plus durs donnent un usage à l'armurerie.

## Ce qu'on voit

- Sur la carte, à côté des projets, quatre lieux : un petit dessin du monstre final, le nom, le niveau. Un lieu fermé est grisé, avec un cadenas et ce qu'il faut pour l'ouvrir.
- Toucher un lieu ouvert affiche le **choix du héros** : un par agent présent, avec son dessin, son nom, son niveau et ses bonus. Toucher un héros lance le duel dans le décor du lieu, contre ses trois monstres.
- Le bouton ⚔ de la taverne ouvre le même choix, pour le lieu ouvert le plus haut.
- Le dernier héros joué est mis en avant, à défaut le mieux équipé.
- Un duel quitté en route reprend tel quel, avec son héros. « Rejouer » revient au choix.

## Règles

| Niveau | Lieu | Monstres (PV / coup) | Ouvert après |
|---|---|---|---|
| 1 | Cour d’entraînement | Golem 24/3, Gobelin 30/4, Dragon 40/5 | dès le début |
| 2 | Forêt maudite | Loup des brumes 32/5, Araignée géante 40/6, Tréant 50/7 | victoire au niveau 1 |
| 3 | Crypte oubliée | Squelette 40/7, Spectre 50/8, Liche 62/9 | victoire au niveau 2 |
| 4 | Volcan | Salamandre 50/9, Golem de lave 62/10, Dragon noir 76/11 | victoire au niveau 3 |

- Les victoires sont gardées par le desk, et comptent aussi depuis le téléphone.
- Les duels ne rapportent toujours aucune pièce.
- Le duel se met en pause quand un agent attend, comme aujourd'hui.

## Difficulté visée

Chances de gagner d'un joueur qui pare les grands coups, avec une potion (simulation sur 4 000 duels) :

| Niveau | sans objet | objets +1 | objets +2 | objets +3 |
|---|---|---|---|---|
| 1 | 100 % | 100 % | 100 % | 100 % |
| 2 | 58 % | 100 % | 100 % | 100 % |
| 3 | 3 % | 50 % | 100 % | 100 % |
| 4 | 0 % | 3 % | 43 % | 98 % |

## Approches envisagées

| Approche | Pour | Contre |
|---|---|---|
| **A. Quatre lieux fixes sur la carte** (retenue par l'utilisateur) | difficulté claire, un décor soigné chacun | sans lien avec les projets |
| B. Chaque projet devient une arène, plus dure s'il a grandi | lié au travail | mêmes décors répétés |

## Choix faits par Claude, à vérifier

- Les lieux sont dans les coins de la carte, les huit clairières restant aux projets.
- Six images générées avec codex-bridge : trois décors et trois planches de trois monstres.
- Le desk accepte la victoire annoncée par la page : c'est un jeu, sans récompense en pièces.
- Les écrans ESP32 n'ont pas de duel et ne changent pas.

## Retours après usage (2027-01-01)

- Les lieux restent sur la carte, un par coin, encadrés ; les terres des projets se resserrent au milieu pour ne plus les cacher.
- Le bouton ⚔ de la taverne disparaît ; toucher le lieu d'un duel en cours le reprend.
- Le niveau du héros compte en duel : +2 PV par niveau jusqu'à +30, +1 dégât aux niveaux 8 et 16.
