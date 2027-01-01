# Vente du butin à la boutique (conception courte)

Statut : approuvée par Arnaud le 2027-01-02.

## Intention et pourquoi

Le butin paraît inutile. Il rapporte pourtant déjà des pièces (1 / 3 / 10 selon la rareté,
`VALUE` dans `public/shop.js`) et des potions en duel (`potionsFor` dans `public/duel.js`),
mais les deux effets sont invisibles : les pièces sont recalculées seules depuis le journal
des quêtes, et l'objet reste dans le sac. Le butin doit devenir une décision : **vendre ou garder**.

## Objectifs

- Voir la valeur de chaque objet dans le sac de la fiche (« vaut 3 🪙 »).
- Un onglet « Butin » dans la boutique, avec **Vendre** par objet et **Tout vendre (communs)**.
- Un objet vendu quitte le sac et ses pièces arrivent aussitôt.
- Un vrai choix : rare ou légendaire, il se vend (3 ou 10 pièces) ou se garde (une potion en duel,
  3 au maximum). Un commun ne donne pas de potion, donc il se vend sans hésiter.

## Non-objectifs et anti-objectifs

- Ne pas faire perdre les pièces déjà gagnées. Les objets existants comptent comme déjà encaissés :
  seuls les objets obtenus après la mise en place se vendent.
- Pas de nouvel usage du butin (fabrication, échange) dans cette évolution.
- Pas de vente qui fasse disparaître une potion en plein duel : la vente se fait à la boutique.

## Approches envisagées

1. **Gains automatiques mais visibles** : affichage seul (valeur dans le sac, explication dans la boutique).
   Léger, sans toucher aux données, mais aucune décision à prendre : le problème de fond reste.
2. **Vraie vente (retenue)** : le butin devient une monnaie d'échange contre la potion de duel.
   Plus de travail (données et migration), mais c'est ce qui donne un sens au butin.

## Conception

- `src/pets.js` retient la liste des objets vendus, à côté de `spent`.
- `coinsOf` ne compte plus que les objets non vendus. Le solde reste
  `gagné + bonus − dépensé`, avec les ventes dans « gagné ».
- Un objet est identifié par son projet et la date de fin de sa quête (`endedAt`). C'est un choix
  du plan, à valider à l'écriture : `endedAt` est déjà la clé de `lootFor`.
- Reprise des anciennes pièces : à la première lecture, les objets déjà existants sont marqués
  « encaissés » et ne reviennent pas à la vente.
- `bagOf` (sac et potions) exclut les objets vendus.
- Une route `/api/sell` (objet ou « tous les communs »), sur le modèle de `/api/buy`
  (`src/server.js`), renvoie l'état de la boutique à jour.
- Côté interface : la valeur dans le sac (`public/app.js`), l'onglet « Butin » (`public/shop-view.js`),
  la phrase d'explication de la boutique mise à jour, et le README (sections Butin et boutique).

## Laissé au constructeur

- Le format exact de l'identifiant d'objet et le nom de la route.
- La mise en page de l'onglet « Butin ».
- Les tests : vente simple, vente des communs, reprise des anciennes pièces, potions après vente.
