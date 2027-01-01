# Suivre le desk depuis le téléphone

Conception à valider. Rien n'est codé.

## But

Voir ses agents et répondre à leurs demandes depuis le navigateur de son téléphone, y compris loin du Mac.

Hors de ce chantier : application mobile, notifications sur téléphone verrouillé, accès à plusieurs personnes.

## Approches

| Approche | Pour | Contre |
|---|---|---|
| **Tunnel Cloudflare + Access** (retenue) | `cloudflared` tourne déjà sur le Mac ; rien à installer sur le téléphone | adresse publique ; Cloudflare déchiffre au passage et peut voir les échanges |
| Tailscale Serve | réseau privé, chiffré de bout en bout | application requise sur le téléphone ; nom du Mac publié |
| Wi-Fi local | aucun tiers | sur place seulement |

## Fonctionnement

Réglages faits par l'utilisateur chez Cloudflare (le desk n'y touche pas) :

1. Une application **Access** pour l'adresse choisie, par exemple `desk.mondomaine.fr`, avec une seule règle : autoriser sa propre adresse e-mail.
2. Ensuite seulement, dans son tunnel, un nom d'hôte public `desk.mondomaine.fr` vers `http://127.0.0.1:4517`, avec **Protect with Access** activé et **HTTP Host Header** laissé vide.

L'ordre compte : Access avant le tunnel, pour que l'adresse ne soit jamais ouverte sans contrôle.

Puis sur le Mac, dans Paramètres :

3. **Accès téléphone** (éteint par défaut) : adresse, nom d'équipe Cloudflare, identifiant d'application (`AUD`) et e-mail autorisé. Aucun n'est un secret.
4. **Associer un téléphone** affiche un code de 8 caractères.

Sur le téléphone : ouvrir l'adresse, passer le contrôle Access, taper le code. Le téléphone reste associé ; Access redemande une connexion à la fin de sa propre session.

## Mode « réseau local seulement »

Choisi à la place de Cloudflare, pour le Mac et le téléphone sur le même Wi-Fi.

- Un second serveur, en HTTPS sur le port 4580, n'existe que tant que ce mode est activé. Le desk habituel reste sur `127.0.0.1`.
- Certificat auto-signé créé une fois par le Mac (`~/.agent-desk/`). Le téléphone avertit ; on compare l'empreinte affichée dans les réglages.
- Admis : une adresse de réseau privé, un `Host` égal à une adresse ou au nom `.local` du Mac. Ensuite, le même code d'association et les mêmes actions.
- Contre un appareil du réseau : corps limités, connexions plafonnées, essais de code comptés par adresse (50 en tout).
- Le certificat est refait s'il est abîmé ou près d'expirer ; son empreinte change alors.
- Pas d'Access : la protection repose sur le code et le jeton du téléphone. Quiconque est sur le même réseau peut voir la page de saisie du code.
- Passer outre l'avertissement sans comparer l'empreinte laisserait un appareil du réseau se faire passer pour le Mac.

## Ce que le téléphone peut faire

| Autorisé | Réservé au Mac |
|---|---|
| voir les agents et leurs fiches | — |
| autoriser, refuser, répondre aux questions | installer ou retirer les hooks |
| envoyer un message, terminer, arrêter, arrêt forcé | ouvrir un projet, réglages, niveaux |
| chronique, consommation, carte (lecture) | associer ou retirer un téléphone |
| acheter une décoration à la boutique | — |

Le téléphone peut aussi lancer un agent et créer un projet (« Nouvel agent »), avec la même approbation du dossier que sur le Mac.

Le desk applique cette liste côté serveur, route par route ; la page se contente de masquer les boutons. Toute nouvelle route est refusée au téléphone tant qu'elle n'est pas ajoutée à la liste.

## Protections

Une requête est **distante** si son `Host` est l'adresse publique **ou** si elle porte un en-tête ajouté par Cloudflare (`Cf-Ray`, `Cf-Connecting-Ip`, `Cf-Access-Jwt-Assertion`). Le second critère compte : un tunnel réglé pour réécrire le `Host` en `127.0.0.1` ferait sinon passer Internet pour le Mac, `/hook` compris.

Pour toute requête distante, page et fichiers compris :

- Option éteinte : refus.
- Le `Host` doit être l'adresse publique.
- Le desk **vérifie lui-même** le jeton Access (`Cf-Access-Jwt-Assertion`) : signature RS256 avec les clés publiées par l'équipe Cloudflare, émetteur, `AUD`, date d'expiration, e-mail autorisé. Sans jeton valide : refus. Les clés sont gardées en mémoire et rechargées quand une clé inconnue apparaît (rotation), au plus une fois par minute.
- Clés impossibles à obtenir : refus.
- `/hook` est toujours refusé.
- `Origin`, quand il est présent, doit valoir `https://` suivi de l'adresse.

Puis, pour voir ou agir :

- Le jeton du Mac n'est jamais donné à distance. Chaque téléphone reçoit le sien, en cookie `HttpOnly; Secure; SameSite=Strict`. Le desk n'en garde que l'empreinte, dans `~/.agent-desk/`.
- Code d'association : 5 minutes, un seul usage, annulé après 5 essais faux.
- 3 téléphones au plus. Un jeton inutilisé 30 jours expire. **Retirer** le coupe aussitôt, connexion ouverte comprise.

Il faut donc à la fois l'accès à la boîte e-mail autorisée et un téléphone associé. La vérification utilise les fonctions de chiffrement de Node : aucune dépendance ajoutée.

Un programme local du Mac peut imiter ces en-têtes, sans rien y gagner tant que les réglages sont intacts. En revanche, un programme capable d'écrire dans `~/.agent-desk/` pourrait y mettre sa propre équipe Cloudflare et son propre téléphone, actifs au redémarrage suivant.

**Risques acceptés.** Un téléphone déverrouillé entre d'autres mains permet de lancer un agent (ou de créer un projet), puis d'autoriser ses commandes sur le Mac ; le retirer depuis le Mac ferme l'accès. Cloudflare peut lire les échanges, donc les commandes, chemins et réponses affichés.

## Demandes en attente

Un flux distant est coupé au retrait du téléphone, à l'extinction de l'accès et à la fin de la session Access. La page le rouvre seule après une coupure.

Le desk retient une demande tant qu'une page la regarde. Un téléphone en veille peut garder sa connexion ouverte et retenir des demandes que personne ne voit. La page distante ferme donc son flux dès qu'elle passe en arrière-plan et le rouvre au retour.

Une page de téléphone visible compte comme un spectateur : les demandes arrivent sur le téléphone même si le desk n'est pas ouvert sur le Mac.

## À vérifier avant de coder la suite

La documentation lue ne dit pas si un flux continu (`/events`) traverse le tunnel sans être mis en tampon. Première tâche du plan : un essai avec un petit serveur sans données, derrière la même règle Access. S'il bloque, la page distante interrogera le desk toutes les quelques secondes.

## Limites

- Le Mac doit être allumé, éveillé, avec Agent Desk ouvert.
- Pas d'alerte quand la page est fermée.
- L'écran 4 pouces et la carte USB ne changent pas.

## Essais

Tests automatiques, avec une paire de clés fabriquée pour le test : option éteinte ; jeton Access absent, mal signé, expiré, mauvais `AUD`, mauvais émetteur, mauvais e-mail ; en-têtes Cloudflare avec un `Host` local ; `/hook` distant ; chaque route réservée au Mac ; code expiré, réutilisé, essais épuisés ; jeton de téléphone retiré ou expiré ; flux coupé au retrait.

Essai réel, par l'utilisateur : association, une autorisation acceptée depuis le téléphone en 4G, refus depuis un navigateur sans connexion Access, retrait du téléphone.
