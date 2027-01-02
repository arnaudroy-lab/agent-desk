# Effets sonores et musique rétro (conception courte)

Statut : approuvée par Arnaud le 2027-01-02.

## Intention

Le jeu est muet. Lui donner des sons et des musiques « puce 8 bits », dans l'esprit des RPG rétro,
sans gêner le travail au bureau.

## Approches envisagées

1. **Son créé par le code (retenue)** : Web Audio fabrique les notes. Aucun fichier, aucune
   dépendance, libre de droits ; les mélodies restent simples.
2. Musique générée par une IA : plus riche, mais consomme des crédits, alourdit un dépôt public,
   droits à vérifier.
3. Packs gratuits téléchargés : qualité connue, licences à suivre, style moins uni.

## Conception

- **Effets :** coup, parade, coup reçu, potion, victoire, défaite (duel) ; achat, vente ; entrée
  dans un bâtiment ; niveau gagné ; un signal quand un agent a besoin de toi (mêmes cas que les
  alertes existantes).
- **Musique :** trois boucles originales (taverne, carte, duel), suivant la vue affichée ; silence
  sur la grille et les volets.
- **Réglages :** onglet « Son » dans ⚙ : effets et musique se coupent séparément, un volume.
  Gardés sur l'appareil (`localStorage`), pas sur le desk : le Mac et le téléphone choisissent
  chacun.
- **Au départ :** effets activés, musique coupée.
- Aucun son avant un premier clic ou toucher (règle des navigateurs).

## Non-objectifs

Pas de fichier audio, pas de reprise d'un air existant, pas de son sur les écrans ESP32.
