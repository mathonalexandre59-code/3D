# Cadrage technique

Réponse aux huit points de la « première mission ». Ce document décrit l'état réel du
code ; ce qui n'existe pas encore est signalé.

## 1. Analyse du cahier des charges

Le cœur du produit est une boucle : **demande → proposition → validation → nouvelle version
→ chiffres et maquette recalculés**. Tout le reste en dépend. D'où un choix structurant :

> Le **programme** (la liste des logements : niveau, typologie, surface) est la seule source
> de vérité. Les chiffres et les volumes 3D ne sont jamais enregistrés, ils sont recalculés.

Conséquence directe : la conversation, les données et la maquette ne peuvent pas se contredire.

Points du cahier des charges que j'ai dû interpréter :

| Sujet | Décision | Pourquoi |
|---|---|---|
| « 3 étages » de la Résidence Horizon | 3 niveaux de logements : RDC, R+1, R+2 | Le texte répartit les 40 logements « sur les trois étages ». Au sens strict, R+3 ferait 4 niveaux. |
| Surfaces de la Résidence Horizon | T2 47 m², T3 65 m², T4 82 m² | Non précisées. Ce sont des exemples, sans valeur de référence. |
| Import de plans (PDF, images) | Phase 4 bis | Demandé pour la « première version », mais absent des cinq phases. |
| « Prix au m² » | Montant estimatif = prix × surface habitable | À préciser avec un professionnel : prix de revient ou de vente, HT ou TTC. |

## 2. Architecture

```
Navigateur                      Serveur (Vercel)                 Services
──────────                      ────────────────                 ────────
Interface React   ──────────►   Actions serveur   ──────────►   Supabase
Maquette Three.js               (vérification zod)               (comptes, données, RLS)
Visionneuse de plans  ─────────── fichiers ──────────────────►   (espace privé de fichiers)
        │                              │
        └────────► Moteur métier ◄─────┘         ──────────►   OpenAI (facultatif)
                   (TypeScript pur)                              (compréhension seulement)
```

- **Moteur métier** (`src/domain`) : du calcul pur, sans interface, sans base, sans IA.
  Le même code sert à l'aperçu dans le navigateur et à la vérification sur le serveur.
- **Aucune clé dans le navigateur** : les appels à Supabase et à OpenAI partent du serveur. Seule exception,
  sans clé non plus : le contenu des plans, échangé avec une adresse temporaire (voir « Plans importés »).
- **Double protection des données** : l'application vérifie l'identité, puis PostgreSQL filtre
  lui-même les lignes (« Row Level Security »). Une erreur dans le code ne suffit pas à exposer un client.

## 3. Dossiers

```
src/
  domain/                 Le métier, sans dépendance technique
    program/              Typologies, logements, répartition, calculs, contrôles (rules/)
    building/             Volumétrie : du programme aux boîtes 3D
    interior/             Intérieur d'un logement : plan de départ ou relevé, pièces, cloisons, meubles, contrôles, visite
    design/               Conception des logements : règles et niveaux, analyse, travaux, variantes, éléments du plan
    requirements/         Consignes du projet : sujets, niveau, source, contrôle
    site/                 Terrain : contour, retraits, emplacements libres, places, espaces verts, soleil, tracé sur un plan
    land/                 Parcelle : cadastre, zone du PLU, servitudes, risques, lecture d'un règlement
    projects/             Projet, brief, Résidence Horizon, scénarios, historique et annulation
    changes/              Instructions structurées : vérification, calcul, comparaison, variantes, étude du terrain
    assistant/            Compréhension des phrases sans IA, lecture d'un brief, réponses, conversation
    review/               Points de vigilance : une seule liste, pour la maquette, les scénarios et l'assistant
    documents/            Formats acceptés, reconnaissance d'un fichier à son contenu, noms
    sheets/               Document pour un client : pages, échelles, niveaux identiques réunis, place des textes
  server/                 Exécuté uniquement sur le serveur
    projects/             Enregistrement (Supabase, fichiers locaux ou démonstration), scénarios et versions
    auth/                 Connexion, inscription, mot de passe, session
    ai/                   Appel à OpenAI, consignes, prix, plafonds, suivi des coûts
    assistant/            Interpréter un message, conserver la conversation
    documents/            Réserver, vérifier, renommer et supprimer un plan
  features/               Les écrans, un dossier par fonction
    dashboard/  project-creation/  workspace/  viewer3d/  interior/  assistant/
    scenarios/  site/  requirements/  documents/  survey/  auth/
    export/               Le document pour un client : dessin des pages, aperçu, fichier PDF
    landing/              La page de présentation, publique
  components/             Boutons, champs, graphiques, couleurs
  app/                    Les adresses (pages) de l'application
supabase/migrations/      Structure de la base de données, versionnée
tests/                    unit/ · integration/ · e2e/ · stack/ (base de test)
```

**Données de marché.** `src/domain/market/` compare le programme et la commune ; `src/server/market/` lit les fichiers
de `data/market`, préparés à l'avance par `scripts/build-market-data.mjs`. Ce choix a trois raisons : aucun coût, aucune
panne d'un service extérieur, et rien du projet ne sort de l'application. En contrepartie, les données se mettent à jour
en relançant le script, une à deux fois par an. Les ventes ne sont données qu'en médiane et à partir de dix ventes, pour
qu'aucune vente précise ne puisse être retrouvée.

### Le parcours dans l'application

| Où | Ce que l'on y fait |
|---|---|
| **La présentation**, à l'adresse principale (`/`) | Publique, sans compte. Elle utilise les composants et le moteur de l'application sur un projet fictif, dans le navigateur du visiteur ; elle n'appelle jamais l'IA et n'enregistre rien. Seules les données publiques d'une commune sont lues sur le serveur, sans compte (`src/server/market/presentation.ts`). La page est préparée à la mise en ligne, la même pour tous : elle s'affiche sans attendre le serveur. La maquette est d'abord une image (`scripts/build-hero-poster.mjs`), que la 3D remplace une fois la page affichée. L'application commence à `/projets`. |
| **Projets** | Tous les projets, le dernier ouvert en premier. Le menu « … » d'un projet permet de le renommer, d'en télécharger une sauvegarde ou de le supprimer. |
| **Nouveau projet**, en trois étapes | Projet (nom, ville, brief, plan), Terrain (facultatif), Programme. On revient en arrière sans rien perdre. |
| **Le projet**, trois étapes en haut | Terrain, Bâtiment, Scénarios. « Dossier » range les Consignes, le Marché et les Plans. L'écran ouvert est dans l'adresse (`?ecran=`), et la flèche « Précédent » du navigateur revient à l'écran d'avant. |
| **À gauche**, sur tous les écrans | L'assistant, que l'on peut replier. Il l'est d'office sur « Terrain », où un point signale un message non lu. |
| **À droite**, pour le bâtiment et le logement seulement | Le détail du programme, ou les outils du logement ouvert. Le panneau s'ouvre à la demande : l'essentiel est écrit sur la maquette. |

Un écran traite un sujet, avec une action principale. Le détail se déplie, les actions rares sont dans un menu « … ».
Annuler et rétablir sont toujours en haut à droite, un brouillon s'enregistre toujours en bas. Les hypothèses, les sources
et les mentions « indicatif » restent annoncées sans rien ouvrir : elles changent la lecture d'un chiffre. Seule leur liste détaillée se replie.

## 4. Modèle de données

```
organizations ─┬─ memberships (owner · editor · viewer) ─── auth.users
               ├─ projects ─┬─ scenarios ─── program_revisions
               │            ├─ documents ─── fichiers (espace privé)
               │            ├─ conversations
               │            ├─ project_members ── project_invitations
               │            ├─ project_presence
               │            └─ project_opens
               └─ ai_usage
```

| Table | Rôle |
|---|---|
| `organizations` | Le client (bailleur, promoteur). Frontière d'isolation des données. |
| `memberships` | Qui appartient à quelle organisation, avec quel droit. |
| `projects` | Nom, ville, brief. |
| `scenarios` | Variantes d'un projet, 8 au maximum. La base garantit qu'une seule est la principale. |
| `program_revisions` | **Historique inaltérable** : chaque modification ajoute une version complète du programme. |
| `documents` | La fiche d'un plan importé : nom, format, taille. 30 au maximum par projet. |
| `conversations` | Les 60 derniers messages, **propres à chaque utilisateur** : un collègue ne les voit pas. |
| `project_opens` | Derniers projets ouverts, par utilisateur. |
| `profiles` | Le nom que chacun s'est choisi, montré à ceux qui partagent un projet avec lui. |
| `project_members` | Les personnes invitées sur un projet. Elles n'entrent pas dans l'organisation : ses autres projets leur restent fermés. |
| `project_invitations` | Un lien d'invitation : valable une fois, 7 jours. La base n'en garde que l'empreinte, jamais le lien. |
| `project_presence` | Qui regarde quel écran en ce moment. Rien n'est gardé : une seule ligne par personne et par projet. |
| `ai_usage` | Un appel à l'IA : jetons et coût. Ni modifiable ni supprimable. |

### Travailler à plusieurs

Le propriétaire d'un projet crée un lien d'invitation et l'envoie lui-même. L'invité voit, modifie et exporte ce projet, sans
pouvoir le supprimer ni inviter. Dix invités au maximum. Ses demandes à l'IA comptent dans le budget du propriétaire.

- **Se voir** : un projet partagé demande au serveur, toutes les 5 secondes à plusieurs et toutes les 15 secondes seul, qui est là et si
  quelque chose a changé (`/api/projets/[id]/suivi`). Un onglet caché ou un projet non partagé ne demande rien. Les programmes ne sont
  renvoyés que s'ils ont changé. Pas de connexion permanente : elle demanderait de donner au navigateur un accès direct à la base.
- **Ne rien écraser** : on enregistre toujours à partir d'une version précise. Si un collègue a enregistré entre-temps :

| Les deux changements | Ce qui se passe |
|---|---|
| Deux logements différents, le terrain et une consigne, deux consignes différentes | Les deux sont gardés, l'un à la suite de l'autre |
| Une demande à l'assistant, pas encore acceptée | Elle est recalculée sur la nouvelle version, et l'utilisateur décide à nouveau |
| Le même logement, le même terrain, la même consigne | Rien n'est choisi à sa place : « Garder les deux » range son travail dans un nouveau scénario, « Abandonner la mienne » prend l'autre version |
| Annuler la modification d'un collègue | Une confirmation nomme son auteur |

Les règles de réunion sont dans `src/domain/team/merge.ts`. Limite connue : sur l'écran « Marché », la commune choisie par un collègue
n'apparaît qu'en rouvrant le projet.

### Annuler, rétablir, revenir

Chaque version retient celle dont elle est issue. L'historique est donc un arbre, dont rien n'est jamais retiré :

```
v1 ── v2 ── v3     On annule v3 : la version actuelle redevient v2.
       └─── v4     On modifie : v4 part de v2. v3 reste consultable, notée « Annulée ».
```

| Geste | Effet dans la base |
|---|---|
| Annuler, rétablir | La version voisine redevient l'actuelle. Rien n'est créé. |
| Revenir à une version plus ancienne | Son contenu est recopié dans une nouvelle version. |
| Consulter une version | Aucun. |

Un clic sur un bouton vaut validation. Une demande écrite (« annule », « reviens à la version 2 »)
donne d'abord une proposition, comme toute modification.

### Scénarios

Un scénario a son propre programme et son propre historique : modifier ou annuler dans l'un ne touche
jamais les autres. Une demande écrite porte toujours sur le scénario affiché.

| Geste | Effet |
|---|---|
| « Propose-moi trois variantes » | Le moteur cherche des répartitions différentes, à nombre de logements égal. Elles sont chiffrées et visibles en 3D. **Rien n'est créé avant validation.** |
| « Garder dans un nouveau scénario » | La modification proposée part dans un scénario à part. L'actuel ne change pas. |
| Comparer | Chaque colonne est recalculée. Les écarts sont donnés par rapport au scénario principal. |
| Définir comme principal | C'est lui qui s'ouvre en premier et qui figure dans la liste des projets. |

La recherche de variantes est arithmétique : elle déplace environ un huitième des logements d'une typologie
à l'autre. Elle ne sait pas laquelle convient le mieux au site, au marché ou au financement.

Toutes ces opérations passent par `scenarioService` (`src/domain/projects`), que le serveur, les tests et
le mode démonstration partagent.

### Terrain et consignes

**Une seule liste de consignes** (`program.requirements`) suit le projet, du départ à la dernière modification : hauteur, niveaux,
retraits, emprise, espaces verts, stationnement, nombre de logements, parts et surfaces, ou une phrase à vérifier soi-même.

| Chaque consigne porte | Pourquoi |
|---|---|
| Un niveau : **obligatoire** ou **souhait** | Une demande qui enfreint une consigne obligatoire est refusée, dans le navigateur puis par le serveur. Un souhait laisse faire et signale l'écart. |
| Une source : saisie, brief, document et page, conversation, hypothèse | On sait d'où vient chaque règle, avec la phrase d'origine. |
| Une date, facultative | Un règlement d'urbanisme change : la règle garde la date de son texte. |

Une consigne déjà enfreinte n'empêche pas de travailler, tant que la demande n'aggrave pas l'écart. L'écran « Consignes » compare aussi
le programme affiché à celui de départ.

**Lire un texte ou un PDF.** Des règles, sans IA, repèrent les consignes chiffrées d'un brief, d'un texte collé ou du *texte* d'un PDF
importé. Tout se passe dans le navigateur. Chaque ligne est montrée avec sa phrase et sa page ; l'utilisateur coche ce qu'il reprend.
Un chiffre non reconnu dans une phrase est signalé, jamais ignoré en silence. Un PDF
scanné n'a pas de texte : l'application le dit. Un dessin n'est jamais mesuré.

**Le terrain** (`program.site`) ne contient que des faits : contour, côtés sur rue, nord, accès, stationnement, bâtiments posés, zones à ne
pas construire. Il se déclare de quatre façons, de la plus sûre à la plus simple :

| Façon | Ce que l'on obtient |
|---|---|
| **Une adresse ou une référence cadastrale** | La forme et l'orientation du cadastre, une ou plusieurs parcelles réunies, les côtés sur rue, les voisins, l'altitude |
| **Un tracé sur un plan importé** | Un contour à l'échelle donnée par l'utilisateur (deux points et une longueur connue) |
| **Une largeur et une profondeur** | Un rectangle |
| **Une surface** | Un rectangle annoncé comme supposé |

L'écran « Terrain » suit trois étapes : **Parcelle**, **Contraintes**, **Implantation**.

**Les contraintes** sont lues dans des services publics, gratuits et sans clé, par le serveur de l'application :

| Donnée | Source |
|---|---|
| Parcelles, bâtiments voisins et leur hauteur, rues, altitudes, adresses, fonds de carte | IGN, Géoplateforme |
| Zone du PLU, prescriptions, servitudes, règlement en PDF | Géoportail de l'urbanisme |
| Inondation, argiles, séisme, radon, sols pollués | Géorisques |

Chaque ligne cite sa source et la date de lecture. Un service en panne est annoncé, et le reste s'affiche. Une commune absente du
Géoportail est annoncée aussi : le règlement s'importe alors à la main.

**Lire le règlement du PLU.** Le PDF de la commune est ouvert dans le navigateur, à la zone de la parcelle. Des règles, sans IA, proposent les
chiffres trouvés pour huit sujets (hauteur, emprise, retraits, espaces verts, stationnement…), avec la phrase et la page. **Rien n'est retenu sans
un clic**, une exception est signalée comme telle, et un sujet sans chiffre le dit. Une règle retenue devient une consigne obligatoire qui cite sa page.

**La zone constructible** est la parcelle moins les retraits, la part maximale d'emprise et les zones interdites. Avec une hauteur, elle devient un
gabarit en 3D, au milieu des bâtiments voisins. C'est un volume théorique, pas un droit à construire.

**L'étude** pose réellement des bâtiments, au lieu d'appliquer un ratio :

1. elle cherche les emplacements libres, une fois les retraits déduits, pour six partis d'implantation ;
2. pour chacun, elle garde le plus grand programme qui respecte **toutes** les consignes, avec les places, les voies et les espaces verts dessinés ;
3. elle propose jusqu'à quatre solutions différentes, avec leurs avantages et leurs inconvénients mesurés, qui deviennent des scénarios.

Les règles que l'utilisateur n'a pas données peuvent être remplacées par des **hypothèses de travail** (R+3, retraits de 3 et 4 m, 30 % d'espaces
verts, une place par logement…). Elles sont annoncées, enregistrées comme des souhaits, et ne viennent d'aucun PLU. Si rien ne tient avec toutes ces hypothèses, l'étude en écarte et
dit lesquelles. Elle n'écarte jamais une vraie règle : elle nomme alors celle qui bloque.

| Mesuré | Non pris en compte |
|---|---|
| Emprise, hauteur, distances, espaces verts, places dessinées, ensoleillement des logements au solstice d'hiver, à l'équinoxe ou en été, avec l'ombre des bâtiments voisins si la parcelle vient du cadastre | Pente (l'écart d'altitude est affiché, mais le terrain est dessiné plat), sol, réseaux, arbres existants, effet des servitudes et des risques, règles d'aspect |

Limites : bâtiments rectangulaires, épais d'environ 15,6 m, 6 au plus, tous de la même hauteur ; un sous-sol est estimé
(28 m² par place, deux niveaux au plus), pas dessiné. Les bâtiments existants sur la parcelle sont supposés démolis. Le plan cadastral est
indicatif : seul un géomètre fixe les limites.

### Intérieur des logements

Chaque logement a un plan de départ, déduit de son type, de sa surface et de ses fenêtres. Il n'est pas enregistré :
il se recalcule. Seuls les plans modifiés rejoignent le programme (`plans`), donc l'historique, l'annulation
et les scénarios. Plusieurs logements identiques peuvent partager un même plan.

| On enregistre | On déduit |
|---|---|
| Les cloisons, les portes, les meubles, et une étiquette par pièce (usage, sol, couleur) | Les pièces, leurs surfaces et leurs fenêtres, les contrôles, la maquette 3D et la visite |

- **Une pièce est ce que les cloisons entourent.** Supprimer une cloison réunit deux pièces, en tracer une les divise.
  Les surfaces des pièces font toujours, au total, la surface habitable du programme.
- **L'enveloppe vient du bâtiment** : murs extérieurs, fenêtres, balcon et porte d'entrée ne se modifient pas ici.
  Exception : un logement redessiné sur un plan importé a sa propre enveloppe (voir plus bas).
- **Les gestes modifient un brouillon**, dans le navigateur. « Enregistrer » envoie une instruction `set_unit_plan` ;
  le serveur vérifie le plan et recalcule la version. L'IA ne peut pas envoyer cette instruction.
- **Si la surface du logement change**, le plan est étiré. Si son type change, il est abandonné, et l'application le dit.
- **Les contrôles** (pièce sans accès, meubles qui se chevauchent, passage bouché) aident à dessiner. Les autres sont
  dans la partie suivante.

Les phrases sur l'intérieur (« Ferme la cuisine », « Ajoute un bureau dans la chambre 2 ») sont comprises par des règles,
sans IA, et modifient le brouillon ouvert.

**Le rendu** (`src/features/interior/scene`) cherche à ressembler à une photo, pas à un jeu :

- **La lumière est calculée**, dans le navigateur et à part de l'écran (`light/`) : elle entre par les fenêtres, rebondit
  sur les murs et le sol, et laisse sombre ce qui doit l'être. Une première image arrive en quelques secondes, puis
  s'affine. Le calcul recommence quand une cloison, un meuble, une couleur ou l'ambiance change.
- **Les meubles et les matières** (`public/interior`, 3,5 Mo) sont fabriqués par `scripts/build-furniture.mjs`, aux
  dimensions du catalogue. Tant qu'ils ne sont pas arrivés, des volumes simples les remplacent.
- **L'exposition et la balance des blancs** s'adaptent à chaque pièce, comme sur un appareil photo.
- **Le plan 2D** suit les usages d'un plan d'architecte : murs pleins, vitrages en traits fins, mobilier au trait gris.
- La vue par les fenêtres est un arrière-plan flou et neutre : l'application ne connaît pas le voisinage.

### La maquette du bâtiment

La maquette (`src/features/viewer3d`) montre par défaut un vrai bâtiment : brique et enduit, fenêtres en retrait, balcons,
toit en gravier, arbres et rue. Les couleurs par type de logement sont à un clic (« Par type »), ou en une phrase
(« Couleurs par type », « Vue réaliste »), sans IA. Dans les deux cas, un logement survolé, choisi ou modifié par une
proposition prend la couleur de son type.

- **Les volumes viennent du programme** (`geometry.ts`) : étages, logements, fenêtres, balcons, escaliers. Les matières, les
  volets, les arbres, les voitures et les passants sont une illustration, et l'écran comme le PDF le disent. Les voisins d'une vraie
  parcelle restent des volumes blancs : leurs façades ne sont pas connues.
- **Les matières** (`matter/`) sont à l'échelle : une brique mesure la même chose sur un mur d'un mètre ou de dix. Leurs images
  (`public/exterior`, 1,1 Mo) sont fabriquées par `scripts/exterior/textures.py`.
- **La lumière du ciel est calculée** pour chaque bâtiment (`matter/sky-light.ts`) : plus faible sous un balcon ou entre deux
  immeubles. Le calcul est fait par la carte graphique, seulement quand la maquette change. Les pièces derrière les vitres sont un trompe-l'œil.
- **Sans carte graphique**, la maquette garde ses matières mais perd le relief, les nuances et le calcul du ciel.

### Conception des logements

Le module `src/domain/design` compare un plan à des règles et cherche d'autres plans. Il ne fait appel à aucune IA :
le même plan donne toujours la même analyse.

**Ce que l'on sait du bâtiment.** Au départ, l'application ne connaît aucun mur porteur, poteau ni gaine technique,
et elle l'écrit. L'utilisateur les indique sur le plan ; il peut préciser qu'un professionnel les a confirmés. Chaque
élément porte son degré de certitude : supposé, indiqué, confirmé, mesuré ou non renseigné. Un élément indiqué ne bouge plus.

**Les règles.** Chacune a un niveau et parfois un seuil. Tous deux se règlent par projet (« Règles du projet »).

| Niveau | Effet |
|---|---|
| Bloquant | L'enregistrement est refusé, dans le navigateur puis par le serveur, si la modification crée ce problème |
| Avertissement | À vérifier. L'enregistrement reste possible |
| Information | Conséquence à connaître |

Certains seuils viennent d'un texte officiel, cité avec un lien : [logement décent](https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000043842463),
[accessibilité](https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000031692481), [surface des fenêtres](https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000043938753),
[aération](https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000006830556). Les autres sont des repères, annoncés comme tels.
Ces textes ont été relevés par recherche web le 30 décembre 2026 : **un professionnel doit les relire avant tout usage réel**.
La sécurité incendie, l'étude thermique, l'acoustique et la structure ne sont pas calculées, et l'écran le dit.

**Les variantes.** Pour « Transforme ce T2 en T3 » ou « Ajoute des rangements », le moteur essaie de vrais plans, écarte
ceux qui bloquent, mesure les autres et en garde quatre au plus. Chaque avantage et chaque inconvénient est une mesure :
surface, largeur, mètres de cloison. S'il ne trouve rien, il le dit. Le coût des travaux n'apparaît que si l'utilisateur
a donné ses prix unitaires.

**La transformation d'un type** (T2 en T3) garde le logement à sa place et à sa surface. Le tableau de bord, la maquette et
l'historique suivent. Les fenêtres sont redessinées pour le nouveau type : c'est signalé, car la façade des autres étages est concernée.

### Sauvegarder et restaurer

Un projet supprimé ne se récupère pas dans l'application. Deux protections se complètent :

| | Ce qu'elle contient | Qui la fait |
|---|---|---|
| **Le fichier de sauvegarde**, depuis « Projets » (un projet) ou « Paramètres » (tous) | Nom, ville, scénarios affichés, terrain, consignes et intérieur des logements. **Ni l'historique, ni les conversations, ni les plans importés.** | L'utilisateur, quand il veut |
| **Les sauvegardes de Supabase** | Toute la base, chaque jour, mais pas les fichiers | Supabase, avec l'offre Pro |

Restaurer crée toujours de **nouveaux** projets, et ne remplace rien. Le fichier est relu et contrôlé par le serveur comme une
saisie : un fichier modifié à la main n'entre que s'il respecte les mêmes règles. `src/domain/projects/backup.ts` fixe son format.

### Plans importés

PDF, PNG, JPG et WebP, 50 Mo au maximum. L'application les **affiche** ; elle n'en tire aucune dimension ni aucune
surface dessinée. Le texte écrit dans un PDF peut être lu pour y chercher des consignes, que l'utilisateur valide une
par une (voir « Terrain et consignes »). Sinon, on consulte le plan à côté du formulaire et on saisit les chiffres.

1. L'application vérifie le droit de modifier le projet, puis réserve une place dans `documents`.
2. Le navigateur envoie le fichier **directement** à l'espace privé de Supabase, avec une adresse temporaire
   valable pour ce seul fichier. Il ne traverse pas l'application : Vercel limite les envois à 4,5 Mo.
3. Le serveur relit le début du fichier reçu. Si ce n'est pas réellement un PDF ou une image, il est effacé.

Les droits d'un fichier sont ceux de sa fiche : sans fiche visible, aucun accès. Pour l'afficher, le serveur donne
une adresse valable une heure ; quiconque la reçoit pendant ce délai peut ouvrir le fichier. Un fichier vérifié ne
peut plus être remplacé. Supprimer un projet efface d'abord ses fichiers. Un envoi abandonné libère sa place
après un jour, au prochain import dans ce projet.

DXF, DWG et IFC sont refusés avec une explication. Pour en ajouter un : le décrire dans
`src/domain/documents/formats.ts`, l'autoriser dans la base, puis apprendre à la visionneuse à le dessiner.

### Le document pour un client

Le bouton **Exporter**, en haut à droite, prépare un PDF A4 à l'échelle : la présentation avec la maquette, le terrain, les
plans des niveaux et un plan par type de logement, ou la page d'un seul logement.

- `src/domain/sheets` décide des pages, des échelles et de ce qui se répète. Il ne calcule aucun chiffre : les pages lisent
  `measureProgram` et `roomsOf`, comme les écrans.
- `src/features/export` dessine chaque page une seule fois, en SVG et en millimètres. L'aperçu et le PDF sont ce même
  dessin : ce que l'on voit est ce que l'on envoie. Les plans restent nets à l'impression, et les textes se copient.
- Le fichier est créé dans le navigateur par deux bibliothèques libres et gratuites, `jspdf` et `svg2pdf.js`, chargées à la
  demande. Rien n'est envoyé ni enregistré : l'utilisateur joint lui-même le PDF à son message. Sur un téléphone, **Envoyer**
  ouvre la liste de ses applications.
- Le document montre la version affichée, jamais une proposition en attente ni un brouillon, et l'écran le dit. Le prix, le
  budget, les échanges avec l'assistant et la liste des points à vérifier n'y figurent pas ; leur nombre est rappelé à l'utilisateur avant l'envoi.
- Chaque page porte « Document indicatif, non contractuel », la version, la date et son échelle. Les hypothèses de travail sont
  annoncées comme telles, les données publiques gardent leur source et leur date.
- Un bâtiment trop long pour rester lisible au 1:200 est coupé entre deux cages d'escalier.

La police des pages (Archivo, licence libre) est dans `public/fonts`, réduite aux signes utiles par `scripts/build-plan-fonts.py`.

### Redessiner un logement sur un plan importé

L'utilisateur trace par-dessus le plan, comme sur un calque (« relevé »). L'application ne reconnaît rien toute seule :
chaque dimension vient de l'échelle et des tracés donnés.

1. **Échelle** : deux points et la longueur réelle qui les sépare. Un plan scanné de travers se redresse en suivant un mur.
2. **Contour** : le rectangle intérieur des murs, dont on retire les parties qui n'en sont pas (palier, décrochement).
3. **Ouvertures** : la porte d'entrée, les fenêtres et les portes-fenêtres. Un plan vu de dessus ne donne pas les
   hauteurs : elles sont supposées, annoncées comme telles, et se corrigent.
4. **Logement** : celui du projet que le plan représente. Puis les cloisons, les portes et le nom des pièces se tracent
   dans l'éditeur habituel, avec le plan importé en transparence.

| On enregistre (`survey`, dans le plan du logement) | On déduit |
|---|---|
| Le plan utilisé et sa page, l'échelle, l'inclinaison, le contour, les parties retirées, les ouvertures | Les dimensions, les murs, la surface du logement, les pièces |

- **La surface vient du relevé.** Le serveur la recalcule (`measuredArea`) ; le navigateur ne l'envoie pas. Le tableau de bord
  suit. La surface prévue au programme est gardée (`plannedArea`) : elle revient avec le plan de départ.
- **La maquette du bâtiment ne bouge pas.** Elle reste indicative, et le logement redessiné y garde sa place. Ses vraies
  dimensions se voient en l'ouvrant.
- **Tant que le relevé est en cours**, les règles informent sans bloquer et aucune variante n'est proposée : il n'y a pas
  encore d'état existant à comparer. « Terminer le relevé » le fixe. Ensuite, chaque changement est un projet, mesuré par
  rapport à cet état. Retoucher l'échelle, le contour ou les ouvertures rouvre le relevé.
- **Une modification du programme respecte les relevés** : leur surface ne change pas, et ils sont transformés en dernier.
- **Supprimer le plan importé** ne touche pas au logement redessiné ; l'image de fond n'est simplement plus disponible.
- **Limites** : murs droits, à angle droit ; un logement à la fois ; ni balcon, ni escalier, ni parties communes. Un relevé
  n'est pas un métré.

`docs/exemples/plan-exemple.pdf` est un plan **fictif**, fabriqué par `scripts/build-sample-plan.mjs` pour s'exercer et pour les tests.

### Le chemin d'une demande

1. **Comprendre, gratuitement d'abord.** Des règles reconnaissent les phrases courantes dans le
   navigateur. Elles exigent de comprendre la phrase *en entier* : au moindre mot inconnu, elles
   passent la main.
2. **L'IA en renfort**, si elle est connectée. Elle ne reçoit que le message, les quatre derniers
   échanges, l'état chiffré du programme, la surface du terrain, les consignes chiffrées, les noms des scénarios et,
   si un logement est ouvert, ses pièces et ses meubles : ni nom de projet, ni ville, ni conversation complète,
   ni document importé.
3. **Une instruction structurée**, identique dans les deux cas, par exemple :

   ```json
   {
     "operations": [
       { "action": "update_typology_distribution",
         "changes": { "T1": 0, "T2": -5, "T3": 5, "T4": 0, "T5": 0 } },
       { "action": "redistribute_floors" }
     ],
     "preserveTotalUnits": true
   }
   ```
4. **Le moteur vérifie et calcule.** Il refuse en expliquant pourquoi, ou prépare un avant/après.
5. **L'écran montre la proposition** : chiffres et maquette, avec les logements modifiés mis en évidence.
   Un bouton « Actuel / Proposition » permet de comparer. Rien n'est encore enregistré.
6. **L'utilisateur accepte, modifie ou refuse.** S'il accepte, le serveur refait le calcul à partir
   de la version enregistrée, puis ajoute une version. Si un collègue a modifié le programme entre-temps,
   rien n'est écrasé : la demande est recalculée sur sa version, et l'utilisateur décide à nouveau.

**À l'intérieur d'un logement**, l'IA ne dessine rien. Elle traduit « Rends le salon plus chaleureux » en
phrases simples (« Peins le séjour en terre cuite »), que les règles gratuites exécutent sur le brouillon ouvert
(`src/domain/assistant/interior-steps.ts`). Un seul « Annuler » défait le tout, ce qui n'a pas pu être fait est
dit, et l'enregistrement reste un clic de l'utilisateur.

## 5. Difficultés techniques

| Difficulté | Réponse |
|---|---|
| L'IA peut mal comprendre ou inventer | Elle ne produit qu'une instruction structurée. Le moteur calcule, l'utilisateur valide. |
| Un programme ne décrit pas un plan d'architecte | Volumétrie paramétrique annoncée comme indicative. Les largeurs peuvent être ajustées (15 % maximum en élargissement) pour aligner les façades ; la surface affichée reste celle du programme. |
| Changer le programme renumérote les logements | Les repères (A102…) dépendent de la position. Chaque logement garde un identifiant interne stable, qui sert à montrer ce qui a changé. |
| Réglementation française (PLU, PMR, incendie, RE2020) | Structure de règles extensible en place, quelques seuils cités à partir de textes officiels, réglables par projet. À faire relire par un professionnel. Les règles d'urbanisme sont celles que l'utilisateur saisit ou valide, avec leur source : l'application ne connaît aucun PLU. L'incendie et la RE2020 ne sont pas contrôlés. |
| Lire un plan PDF ou un IFC de façon fiable | L'utilisateur redessine le logement sur le plan, à son échelle. Pour une lecture automatique, pas de promesse avant des essais sur de vrais fichiers. L'IFC est le plus prometteur, car il est structuré. |
| Données de clients envoyées à une IA | À cadrer avant un pilote : contrat, localisation, durée de conservation. |

Limites actuelles : 30 niveaux, 600 logements, 6 bâtiments de même hauteur, RDC occupé par des logements.

## 6. Plan de développement

Chaque phase se termine par une démonstration vérifiée. Je ne donne pas de dates : elles
dépendent surtout de vos retours et de l'ouverture des comptes.

| Phase | Contenu | Terminée quand… |
|---|---|---|
| **1. Socle** ✅ | Projet, design, moteur, base, maquette 3D | Un projet se crée, s'enregistre et s'affiche en 3D |
| **2. IA** ✅ | OpenAI, conversation, instructions structurées, suivi des coûts | Les exemples du cahier des charges donnent la bonne instruction |
| **3. Synchronisation** ✅ | Aperçu 3D avant validation, logements modifiés mis en évidence, historique, annulation, conversation conservée | « Remplace cinq T2 par cinq T3 » donne 5 / 25 / 10, et s'annule |
| **4. Scénarios** ✅ | Variantes, comparaison, scénario principal | Trois variantes se comparent côte à côte |
| **4 bis. Documents** ✅ | Import et consultation de PDF et d'images | Un plan importé se relit depuis le projet |
| **5. Démonstration** ✅ | Maquette et design soignés, prix et budget par la conversation, essais complets, [déroulé de présentation](03-demonstration.md) | La présentation se déroule sans accroc |
| **6. Intérieur des logements** ✅ | Plan modifiable (cloisons, portes, meubles), maquette et visite de chaque logement, étages meublés | Une cloison déplacée change les surfaces, la maquette et la visite, puis s'enregistre pour tous les logements identiques |
| **7. Marché local** ✅ | Loyers, ventes, parc social et ménages de la commune, face au programme | Chaque chiffre affiché cite sa source et sa date |
| **8. Conception des logements** ✅ | Murs porteurs, poteaux et gaines, règles réglables, variantes de plan, avant et après | « Transforme ce T2 en T3 » propose un plan mesuré, et un mur porteur ne bouge plus |
| **9. Relevé d'un plan** ✅ | Échelle, contour, ouvertures et cloisons tracés par-dessus un plan importé | Le logement redessiné a les dimensions du plan, et profite de la 3D, de la visite, de l'analyse et des variantes |
| **10. Terrain et consignes** ✅ | Consignes suivies du départ à la dernière modification, lecture d'un texte ou d'un PDF, étude de faisabilité d'un terrain | « Je dispose d'un terrain de 2 500 m² à Lille » donne trois implantations comparées en 3D, et une demande hors consignes est refusée en citant la règle |
| **11. Parcours et lisibilité** ✅ | Six écrans par projet, création en trois étapes, panneaux allégés, même place pour les mêmes gestes, version téléphone | Tout le parcours est rejoué par les essais automatiques. Le confort, lui, se juge avec de vrais utilisateurs |
| **12. Parcelle réelle** ✅ | Recherche par adresse, cadastre, voisins, zone du PLU, servitudes, risques, lecture du règlement, gabarit en 3D, tracé sur un plan | Une adresse donne la vraie parcelle et ses contraintes sourcées, et les règles confirmées encadrent l'étude |
| **13. L'essentiel d'abord** ✅ | Trois étapes et un « Dossier », détail sur demande, scénarios en cartes, création allégée | Tout ce qui était affiché reste accessible en un clic ou deux, et les essais automatiques le vérifient |
| **14. Document pour un client** ✅ | PDF A4 à l'échelle : maquette, terrain, niveaux et logements, aperçu, envoi depuis un téléphone | Le PDF téléchargé contient les chiffres du projet, au bon format, sans aucun montant |
| **15. Audit du produit** ✅ | Cahier des charges rejoué point par point, phrases jamais essayées, mot de passe oublié, renommer, sauvegarder et restaurer | Chaque défaut trouvé est corrigé et a son essai automatique |
| **16. Travail à plusieurs** ✅ | Invitation par un lien, présence, mises à jour en direct, auteurs dans l'historique, modifications simultanées | Trois personnes, dans trois navigateurs, modifient le même projet sans rien perdre |
| **17. Maquette réaliste** ✅ | Matières, fenêtres, balcons, végétation et lumière du bâtiment ; couleurs par type à la demande | La même maquette sert à l'écran, dans le PDF et sur la page de présentation, et reste utilisable sans carte graphique |

Avant un pilote, il manque : un service d'envoi d'e-mails professionnel (sans lui, un client ne peut ni confirmer son compte, ni
retrouver son mot de passe), les sauvegardes automatiques de la base (offre Pro de Supabase), une copie des
plans importés, et une politique de confidentialité (RGPD).

## 7. Services payants

Rien n'est payant à ce stade. Prix relevés par recherche web le 30 décembre 2026, à confirmer sur
les pages officielles avant tout abonnement.

| Service | Gratuit | Payant | Quand payer |
|---|---|---|---|
| [Vercel](https://vercel.com/pricing) | Hobby, **réservé à un usage non commercial** | Pro : 20 $ par mois et par membre | Dès que l'application sert une activité commerciale |
| [Supabase](https://supabase.com/pricing) | 2 projets, 500 Mo, **mise en pause après une semaine sans activité** | Pro : à partir de 25 $ par mois | Avant un pilote |
| [Stockage des plans](https://supabase.com/pricing) (Supabase) | 1 Go, 50 Mo par fichier | 100 Go compris dans Pro, puis 0,021 $ par Go et par mois | Avec Supabase |
| [OpenAI](https://developers.openai.com/api/docs/models/gpt-6-luna) | – | À l'usage, voir ci-dessous | Facultatif |
| GitHub | Suffisant | – | – |

**Les sauvegardes de Supabase ne contiennent pas les fichiers**, même avec l'offre Pro : elles ne couvrent que
la base de données. Un plan supprimé ne se récupère pas. Gardez toujours l'original de votre côté.

### Le coût de l'IA

L'application utilise `gpt-6-luna`, le modèle de texte le moins cher d'OpenAI : 0,10 $ par million de jetons
envoyés et 0,50 $ par million de jetons reçus (un jeton vaut environ trois quarts de mot). Son prédécesseur,
moins cher encore, [est arrêté depuis le 11 décembre 2026](https://developers.openai.com/api/docs/deprecations).

- Les règles gratuites passent toujours en premier : tourner, zoomer, sélectionner, poser une question simple
  ou faire une demande courante coûte **0 $**.
- Une demande à l'IA envoie environ 3 600 jetons, dont 3 000 de consignes toujours identiques. OpenAI
  [les garde 30 minutes en mémoire](https://developers.openai.com/api/docs/guides/prompt-caching) et les relit dix
  fois moins cher. **Mesuré le 30 décembre 2026 : 0,045 centime de dollar pour la première demande, 0,015 centime en
  moyenne pour les quatre suivantes**, en 2 secondes. Le maximum possible est d'environ 0,2 centime.
- Ces consignes données à l'IA se sont allongées depuis cette mesure (conception des logements, terrain). Le bouton
  **Tester l'IA** de la page Paramètres la refait à tout moment.

Trois protections : un budget mensuel par organisation (5 $ par défaut), 10 appels par minute et par
personne, et le plafond bloquant à régler chez OpenAI (voir le guide d'installation). Chaque nouveau compte crée une
organisation, donc un nouveau budget : avant d'ouvrir les inscriptions, le plafond d'OpenAI est le seul qui limite le total.

## 8. Ce qui est réellement fonctionnel

| Fonctionne et testé | À confirmer à l'usage | Absent |
|---|---|---|
| Tableau de bord, création de projet, comptes, isolation entre clients ; renommer, sauvegarder, restaurer | | Lecture automatique du dessin d'un plan, formats DXF, DWG et IFC |
| Calculs, répartition par niveau, contrôles, maquette 3D avec façades d'illustration | Fluidité sur vos ordinateurs : essayée sans carte graphique, pas sur un vrai parc de postes | Données du quartier, programmes concurrents, demande de logement social |
| Conversation : demandes courantes et questions, sans IA. Elle est conservée | Demandes libres avec OpenAI : connexion réelle vérifiée, quatre phrases essayées seulement ; les demandes sur le terrain n'ont été essayées qu'avec un faux serveur | |
| À plusieurs sur un projet : inviter par un lien, se voir, recevoir les changements, modifier en même temps, retirer quelqu'un | Confort avec de vrais collègues : essayé avec trois navigateurs automatiques. L'invité reçoit un e-mail de confirmation : voir la ligne suivante | Accès en lecture seule (prévu dans la base, pas à l'écran), invitation envoyée par l'application, commentaires |
| Mot de passe oublié ou à changer | Arrivée de l'e-mail chez un client : il faut un service d'envoi professionnel. Essayé avec une boîte aux lettres factice | |
| Prix, budget et parties communes donnés par l'utilisateur, montant estimatif | | |
| Démonstration remise à zéro en un clic, maquette en grand pour une projection | | |
| Proposition montrée dans la maquette et les chiffres ; accepter, modifier, refuser | | |
| Historique : annuler, rétablir, consulter, comparer, revenir | | |
| Scénarios : proposer des variantes, créer, comparer, choisir le principal, renommer, supprimer | | |
| Intérieur : cloisons, portes, meubles, sols, couleurs ; maquette du logement, visite, étages meublés | | Meubles ou matériaux de marque, finitions chiffrées |
| Conception : murs porteurs, poteaux et gaines indiqués par l'utilisateur, règles réglables, variantes de plan, avant et après | Pertinence des variantes et des seuils, à juger avec un architecte | Calcul de structure, réseaux, incendie, thermique, acoustique ; modification de la façade ou des logements voisins |
| Marché de la commune : loyers d'annonce, ventes, parc social, ménages, comparés au programme, avec sources et dates | Pertinence des comparaisons, à juger avec un professionnel | |
| Consignes : saisir, lire dans un texte ou un PDF, contrôler à chaque modification, avec source et date | Lecture de vrais règlements : essayée sur dix PLU, elle aide à trouver un chiffre mais demande une relecture ; les cahiers des charges n'ont été essayés que sur des exemples | Lecture d'un PDF scanné |
| Parcelle : recherche par adresse ou référence, réunion de parcelles, voisins, zone du PLU, servitudes et risques avec leur source, tracé sur un plan importé | Exactitude des côtés sur rue et des contraintes, à vérifier parcelle par parcelle auprès de la commune | Propriétaire, prix d'une parcelle, réseaux, étude de sol |
| Terrain : contour, rues, accès, orientation, zone constructible, gabarit, étude de une à quatre implantations, bâtiments déplaçables, maquette et soleil | Pertinence des implantations, à juger avec un architecte | Terrain en pente, conservation d'un bâtiment existant, bilan financier |
| Plans PDF et images : importer, consulter, renommer, télécharger, supprimer | | |
| Relevé : redessiner un logement par-dessus un plan, à l'échelle donnée par l'utilisateur ; surface recalculée par le serveur | Confort et précision sur de vrais plans d'architecte : seuls des plans d'exemple ont été essayés | Murs obliques ou courbes, balcons, escaliers, parties communes, étage entier |
| Document pour un client : PDF A4 à l'échelle, du projet entier ou d'un logement, avec aperçu | Envoi depuis un vrai téléphone : essayé dans un navigateur réglé comme un téléphone, avec une messagerie simulée | Export IFC ou DXF, logo de l'entreprise, envoi d'e-mails par l'application |

Le prix au m², le budget et les parties
communes sont toujours donnés par l'utilisateur, à la création ou dans la conversation (« Le prix est de
3 000 € par m² ») : l'application n'en propose jamais. Sans eux, les scénarios ne se comparent pas sur les montants.

Dans un logement, les surfaces des pièces, les épaisseurs et les meubles sont indicatifs : ce n'est pas un plan
d'exécution. Dans un logement redessiné, les surfaces ont la précision de l'échelle et du tracé. La lumière de la visite est une ambiance, pas une étude d'ensoleillement.

Dans la maquette, les bâtiments viennent du programme. Avec un terrain, la parcelle, la rue, les places et les voies suivent
ce qui a été saisi ou posé par l'étude ; sans terrain, elles sont un décor. Les arbres, les voitures et les passants le sont toujours.

L'application est en ligne sur Vercel et reliée à un projet Supabase hébergé, tous deux en Irlande. La base y
est installée, identique à celle des tests ; la page de connexion le contrôle. Les tests utilisent PostgreSQL et les services d'authentification,
d'API et de stockage de Supabase, exécutés localement, avec des plans fabriqués pour l'occasion : aucun
plan d'architecte réel n'a encore été essayé.
