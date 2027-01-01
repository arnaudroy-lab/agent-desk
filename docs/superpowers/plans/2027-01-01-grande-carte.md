# Grande carte 3×3 — plan

> Exécution : dans cette session (superpowers:executing-plans), puis une relecture indépendante.

**Spec :** ../specs/2027-01-01-grande-carte-design.md
**Contraintes :** Node ≥ 22, `node:test`, aucune dépendance ; commentaires en français, identifiants en anglais ; pas de commit sans accord.

## À surveiller
- Glisser qui commence sur un héros ou une arène : change de région sans ouvrir la fiche ni lancer de duel.
- Glisser vertical au téléphone sur la carte : change de région ; le reste de la page défile toujours.
- Duel lancé depuis une région puis carte rouverte : même région.
- Plus de 8, puis plus de 40 projets : débordement puis compteur.
- Image de région pas encore chargée : la région reste utilisable.

## Tâches
1. **Images** : huit `public/region-{forest,mountains,volcano,lake,desert,yard,plains,crypt}.webp`, vérifiées une à une ; ajout à `FILES` (`src/server.js`) avec leur test dans `test/server.test.js`.
2. **Modèle** (`public/regions.js`, `test/regions.test.js`) : `REGIONS: {id, name, col, row, background, arena?}[]` ; `neighbor(id, dx, dy) → id` (inchangé au bord) ; tests : neuf régions, une par case, quatre arènes, bords.
3. **Projets** (`public/world.js`, `test/world.test.js`) : `SPOTS` revient aux clairières de `map.webp` ; `regions(lands, agents)` rend `{shown: [{…, spot, region}], hidden}` ; tests : le 9e projet va aux Plaines, le 41e est compté hors carte.
4. **Écran** (`public/world.js`, `public/style.css`, `public/arenas.js` sans `spot`) : une région à la fois, glissement via `swipeStep`, `createWheelPager`, `createClickGuard` de `swipe.js`, flèches, clavier, mini-grille ; arène au centre.
5. **Finitions** : README, essai navigateur (375 px et grand écran, 8 et 41 projets), relecture indépendante.
