# Grande carte 3×3

## Intention
Le jeu paraît minimaliste. Un monde de neuf régions à parcourir le rend plus proche d'un RPG et donne sa place à chaque arène. Demande : « une map plus grande 3X3 ».

## Les régions
| | Ouest | Centre | Est |
|---|---|---|---|
| Nord | Forêt maudite ⚔ | Montagnes | Volcan ⚔ |
| Milieu | Lac | Village | Désert |
| Sud | Cour d'entraînement ⚔ | Plaines | Crypte oubliée ⚔ |

## Approches
- **Une région par écran, on glisse vers la voisine (retenue)** : grand dessin, lisible au téléphone, même geste que les grilles.
- Une seule grande carte à zoomer : tout minuscule au téléphone, image lourde.
- Une liste de régions : simple, mais ce n'est plus un monde.

## Comportement
- La carte s'ouvre sur le Village, puis sur la dernière région vue tant que la page reste ouverte.
- On change de région en glissant (doigt, souris, pavé tactile), avec les flèches du bord (elles nomment la voisine), les flèches du clavier ou la petite grille 3×3. Aux bords du monde, rien ne se passe.
- La petite grille montre la région courante, les régions à arène (⚔) et celles où un agent travaille (orange).
- **Arènes** : une par région, au centre, plus grande qu'aujourd'hui, mêmes textes (niveau, ✓, cadenas et condition). Les règles d'ouverture ne changent pas.
- **Projets** : 8 par région. Le Village d'abord (clairières de `map.webp`), puis Plaines, Lac, Désert, Montagnes, soit 40. Au-delà : « + N terres hors de la carte ».
- Une région libre sans projet montre son paysage et son nom.

## Images
`map.webp` reste le Village. Huit nouvelles régions, `public/region-<id>.webp` (1254 px), générées avec `map.webp` en référence ; les quatre régions libres gardent ses huit clairières aux mêmes places. Chargées à la première visite. Coût : 8 images sur le quota ChatGPT.

## Hors sujet
Combat, classes, histoire, écran ESP32.

## Ajouts (2027-01-01)

- La croix de la carte et celle de la boutique passent sous leur cadre, avec le dessin du bouton fermer de la boutique.
- Les flèches du bord montrent un triangle ; le nom de la région courante s'affiche sous la carte.
