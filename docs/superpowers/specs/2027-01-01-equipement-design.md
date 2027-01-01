# Équipement des héros — descriptif

## Pourquoi

La boutique s'arrête : ses six décorations coûtent 425 pièces, ensuite les pièces ne servent plus. Les achats décorent la salle sans rien changer aux héros.

## Ce qu'on voit

- Dans la boutique, deux onglets : **Décorations** (l'existant) et **Armurerie**.
- Dans la fiche d'un agent, une section **Équipement** : trois emplacements (arme, bouclier, compagnon), chacun avec les objets possédés.
- L'objet porté se voit à côté du héros, dans la taverne et dans la fiche.
- En duel, l'objet compte.

## Règles

| Objet | Emplacement | Prix | Boss à vaincre | Effet en duel |
|---|---|---|---|---|
| Épée courte | arme | 20 | 0 | +1 dégât |
| Hache de guerre | arme | 60 | 3 | +2 dégâts |
| Lame runique | arme | 150 | 10 | +3 dégâts |
| Bouclier de bois | bouclier | 15 | 0 | −1 dégât subi |
| Écu d'acier | bouclier | 50 | 3 | −2 dégâts subis |
| Égide dorée | bouclier | 120 | 10 | −3 dégâts subis |
| Chouette | compagnon | 30 | 0 | +1 PV par tour |
| Loup | compagnon | 90 | 3 | +2 PV par tour |
| Phénix | compagnon | 250 | 10 | +3 PV par tour |

- Un coup qui porte fait toujours au moins 1 dégât.
- Un « boss vaincu » est une quête réussie au butin rare ou légendaire.
- Chaque objet s'achète une fois et n'est porté que par un héros à la fois.
- Rien ne touche au travail des agents.
- L'équipement fonctionne aussi depuis le téléphone.

## Choix faits par Claude, à vérifier

- **L'équipement est attaché au projet** (le nom du dossier), pas à la session : une session se ferme, son héros disparaîtrait avec son arme. Deux sessions du même projet portent donc la même chose, et deux dossiers de même nom aussi.
- Les écrans ESP32 et les compagnons flottants du Mac ne montrent pas l'équipement.
- Les prix, les seuils et les bonus du tableau.
- Les neuf dessins tiennent dans une seule planche générée avec codex-bridge.

## Approches envisagées

| Approche | Pour | Contre |
|---|---|---|
| **A. Étendre la boutique actuelle** (retenue) | mêmes pièces, même magasin, peu de code | la boutique grossit |
| B. Un inventaire et un magasin à part | bien séparé | deux bourses à tenir d'accord |
| C. Équipement donné automatiquement par le butin | aucun écran d'achat | les pièces restent sans usage |

L'utilisateur a approuvé la proposition « équipement acheté avec les pièces », qui correspond à A.
