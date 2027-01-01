# Aventures — plan d'implémentation

> Exécution : `superpowers:executing-plans`, branche `aventures`, une relecture à la fin.

**But :** boss de projet sur la carte, faiblesses des monstres, trophées d'arène, un lieu par région libre.

**Spec :** [conception](../specs/2027-01-01-aventures-design.md).

## Contraintes

- Node ≥ 22, aucune dépendance. Commentaires en français, identifiants en anglais.
- Tout nouveau fichier de `public/` entre dans `FILES` (src/server.js) et dans la liste de test/server.test.js.
- Un duel ne rapporte ni pièce ni niveau.
- Aucun commit sans accord.

## À surveiller

- Deux héros d'un même projet avec chacun un monstre : un seul affiché, le plus avancé (dragon, puis gobelin, puis golem).
- Le monstre ne doit ni couvrir le héros ni empêcher de glisser sur la carte, à 375 px.
- Un duel repris après la mise à jour n'a pas de trait mémorisé : il se termine sans erreur.
- Données d'avant : des arènes déjà gagnées sans héros connu donnent le trophée, sans titre.
- 37 à 40 projets : les derniers passent « hors de la carte » sans disparaître du compte.

## Tâche 1 — Boss de projet

**Fichiers :** public/boss.js, public/world.js, public/style.css, test/world.test.js.
**Produit :** `landBoss(agents, now) -> { kind, name, hp, stuck, agentId } | null` (boss.js), à partir de `bossFor`.

- [ ] Tests : aucun agent en peine → `null` ; le dragon passe devant le gobelin ; `stuck` et `agentId` repris.
- [ ] Code, puis dessin avec `drawBoss` dans la terre ; `.busy-boss` sur la mini-grille.
- [ ] La signature de la carte inclut `kind`, `hp` et `stuck`.

## Tâche 2 — Faiblesses

**Fichiers :** public/arenas.js, public/duel.js, test/duel.test.js, test/arenas.test.js.
**Produit :** champ `trait` des monstres : `'shell' | 'parry' | 'regen' | 'dodge' | null` ; `TRAITS[id] -> { name, hint }`.

- [ ] Tests : carapace divise la frappe seule ; parade doublée ; +4 PV sauf après coup puissant ou riposte, jamais au-delà du maximum ; esquive au tirage `random() < 1/3`.
- [ ] Code ; trait écrit sous le nom du monstre.
- [ ] Simulation puis ajustement des PV : forêt ≈ 40 %, crypte ≈ 25 %, volcan ≈ 20 % sans équipement au niveau d'entrée. Le test d'équilibre existant reste vert.

## Tâche 3 — Trophées et titres

**Fichiers :** src/pets.js, src/server.js, public/arenas.js, public/app.js, public/duel.js, public/tavern.js, public/trophies.webp (nouveau), tests pets et server.
**Produit :** `clear(id, project) -> boolean` ; `titles() -> { [project]: id[] }` ; `titleOf(ids) -> string | null` ; vue `agent.title` et `cleared`.

- [ ] Image : planche de quatre trophées (codex-imagegen), vérifiée à l'œil.
- [ ] Tests : victoire déjà connue par un autre projet → titre ajouté, `true` ; projet absent ou `__proto__` refusé ; le titre le plus haut l'emporte.
- [ ] La victoire renvoyée après coupure garde le projet du héros.
- [ ] Trophées au mur de la taverne ; titre sur la fiche, la table et le choix du héros.

## Tâche 4 — Lieux des régions libres

**Fichiers :** public/regions.js, public/world.js, public/app.js, public/shop-view.js, public/chronicle.js, public/pantheon.js (nouveau), public/sites.webp (nouveau), tests regions, world et server.
**Produit :** `region.site -> 'merchant' | 'board' | 'caravan' | 'hall' | undefined` ; `createWorld({ …, visit(site) })` ; `createPantheon(...)`.

- [ ] Images : quatre bâtiments en une planche, même style que places.webp.
- [ ] Tests : 7 terres dans une région à lieu, aucune sur la clairière du milieu ; 36 affichées sur 40.
- [ ] Brancher boutique, chronique et bilan existants ; écrire le panthéon.

## Tâche 5 — Finition

- [ ] README, copies d'écran de la carte (docs/images/rpg-carte.webp).
- [ ] Essai navigateur à 375 px, 440×576 et grand écran.
- [ ] Relecture indépendante, corrections.
