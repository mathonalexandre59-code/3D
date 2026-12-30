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
| Import de plans (PDF, images) | Entre les phases 4 et 5 | Demandé pour la « première version », mais absent des cinq phases. |
| « Prix au m² » | Montant estimatif = prix × surface habitable | À préciser avec un professionnel : prix de revient ou de vente, HT ou TTC. |

## 2. Architecture

```
Navigateur                      Serveur (Vercel)                 Services
──────────                      ────────────────                 ────────
Interface React   ──────────►   Actions serveur   ──────────►   Supabase
Maquette Three.js               (vérification zod)               (comptes, données, RLS)
        │                              │
        └────────► Moteur métier ◄─────┘         ──────────►   OpenAI (facultatif)
                   (TypeScript pur)                              (compréhension seulement)
```

- **Moteur métier** (`src/domain`) : du calcul pur, sans interface, sans base, sans IA.
  Le même code sert à l'aperçu dans le navigateur et à la vérification sur le serveur.
- **Aucune clé dans le navigateur** : tous les appels à Supabase et à OpenAI partent du serveur.
- **Double protection des données** : l'application vérifie l'identité, puis PostgreSQL filtre
  lui-même les lignes (« Row Level Security »). Une erreur dans le code ne suffit pas à exposer un client.

## 3. Dossiers

```
src/
  domain/                 Le métier, sans dépendance technique
    program/              Typologies, logements, répartition, calculs, contrôles (rules/)
    building/             Volumétrie : du programme aux boîtes 3D
    projects/             Projet, brief, Résidence Horizon, scénarios, historique et annulation
    changes/              Instructions structurées : vérification, calcul, comparaison, recherche de variantes
    assistant/            Compréhension des phrases sans IA, réponses, conversation
  server/                 Exécuté uniquement sur le serveur
    projects/             Enregistrement (Supabase, fichiers locaux ou démonstration), scénarios et versions
    auth/                 Connexion, inscription, session
    ai/                   Appel à OpenAI, consignes, prix, plafonds, suivi des coûts
    assistant/            Interpréter un message, conserver la conversation
  features/               Les écrans, un dossier par fonction
    dashboard/  project-creation/  workspace/  viewer3d/  assistant/  scenarios/  auth/
  components/             Boutons, champs, graphiques, couleurs
  app/                    Les adresses (pages) de l'application
supabase/migrations/      Structure de la base de données, versionnée
tests/                    unit/ · integration/ · e2e/ · stack/ (base de test)
```

À venir : `src/features/documents/`, puis `src/domain/market/` pour l'analyse de marché.

## 4. Modèle de données

```
organizations ─┬─ memberships (owner · editor · viewer) ─── auth.users
               ├─ projects ─┬─ scenarios ─── program_revisions
               │            ├─ conversations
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
| `conversations` | Les 60 derniers messages, **propres à chaque utilisateur** : un collègue ne les voit pas. |
| `project_opens` | Derniers projets ouverts, par utilisateur. |
| `ai_usage` | Un appel à l'IA : jetons et coût. Ni modifiable ni supprimable. |

Table prévue : `documents` (import de plans).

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

### Le chemin d'une demande

1. **Comprendre, gratuitement d'abord.** Des règles reconnaissent les phrases courantes dans le
   navigateur. Elles exigent de comprendre la phrase *en entier* : au moindre mot inconnu, elles
   passent la main.
2. **L'IA en renfort**, si elle est connectée. Elle ne reçoit que le message, les quatre derniers
   échanges, l'état chiffré du programme et les noms des scénarios : ni nom de projet, ni ville, ni
   conversation complète.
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
   rien n'est écrasé : l'utilisateur est prévenu.

## 5. Difficultés techniques

| Difficulté | Réponse |
|---|---|
| L'IA peut mal comprendre ou inventer | Elle ne produit qu'une instruction structurée. Le moteur calcule, l'utilisateur valide. |
| Un programme ne décrit pas un plan d'architecte | Volumétrie paramétrique annoncée comme indicative. Les largeurs peuvent être ajustées (15 % maximum en élargissement) pour aligner les façades ; la surface affichée reste celle du programme. |
| Changer le programme renumérote les logements | Les repères (A102…) dépendent de la position. Chaque logement garde un identifiant interne stable, qui sert à montrer ce qui a changé. |
| Réglementation française (PLU, PMR, incendie, RE2020) | Structure de règles extensible en place, aucune règle réglementaire codée. À écrire avec un professionnel, texte à l'appui. |
| Lire un plan PDF ou un IFC de façon fiable | Pas de promesse avant des essais sur de vrais fichiers. L'IFC est le plus prometteur, car il est structuré. |
| Données de clients envoyées à une IA | À cadrer avant un pilote : contrat, localisation, durée de conservation. |

Limites actuelles : 30 niveaux, 600 logements, un seul bâtiment par projet, RDC occupé par des logements.

## 6. Plan de développement

Chaque phase se termine par une démonstration vérifiée. Je ne donne pas de dates : elles
dépendent surtout de vos retours et de l'ouverture des comptes.

| Phase | Contenu | Terminée quand… |
|---|---|---|
| **1. Socle** ✅ | Projet, design, moteur, base, maquette 3D | Un projet se crée, s'enregistre et s'affiche en 3D |
| **2. IA** ✅ sauf essai réel d'OpenAI | OpenAI, conversation, instructions structurées, suivi des coûts | Les exemples du cahier des charges donnent la bonne instruction |
| **3. Synchronisation** ✅ | Aperçu 3D avant validation, logements modifiés mis en évidence, historique, annulation, conversation conservée | « Remplace cinq T2 par cinq T3 » donne 5 / 25 / 10, et s'annule |
| **4. Scénarios** ✅ | Variantes, comparaison, scénario principal | Trois variantes se comparent côte à côte |
| **4 bis. Documents** | Import et consultation de PDF et d'images | Un plan importé se relit depuis le projet |
| **5. Démonstration** | Finitions, essais complets, parcours commercial | La présentation se déroule sans accroc |

Avant un pilote : réinitialisation du mot de passe, invitation de collègues, envoi d'e-mails
professionnel, sauvegardes de la base, politique de confidentialité (RGPD).

## 7. Services payants

Rien n'est payant à ce stade. Prix relevés par recherche web le 30 décembre 2026, à confirmer sur
les pages officielles avant tout abonnement.

| Service | Gratuit | Payant | Quand payer |
|---|---|---|---|
| [Vercel](https://vercel.com/pricing) | Hobby, **réservé à un usage non commercial** | Pro : 20 $ par mois et par membre | Dès que l'application sert une activité commerciale |
| [Supabase](https://supabase.com/pricing) | 2 projets, 500 Mo, **mise en pause après une semaine sans activité** | Pro : à partir de 25 $ par mois | Avant un pilote |
| [OpenAI](https://developers.openai.com/api/docs/models/gpt-6-luna) | – | À l'usage, voir ci-dessous | Facultatif |
| GitHub | Suffisant | – | – |

### Le coût de l'IA

L'application utilise `gpt-6-luna`, le plus petit modèle récent d'OpenAI : 0,10 $ par million de jetons
envoyés et 0,50 $ par million de jetons reçus (un jeton vaut environ trois quarts de mot).

- Une demande envoie environ 3 500 jetons. **Estimation : 0,06 centime de dollar par demande**, et
  0,15 centime au maximum. C'est un calcul, pas une mesure : aucun appel réel n'a été fait.
- Tourner, zoomer, sélectionner, poser une question simple ou faire une demande courante : **0 $**.

Trois protections : un budget mensuel par organisation (5 $ par défaut), 10 appels par minute et par
personne, et le plafond bloquant à régler chez OpenAI (voir le guide d'installation).

## 8. Ce qui est réellement fonctionnel

| Fonctionne et testé | Écrit, testé avec un faux serveur seulement | Absent |
|---|---|---|
| Tableau de bord, création de projet, comptes, isolation entre clients | Interprétation par OpenAI : aucun appel réel n'a été fait | Import de plans |
| Calculs, répartition par niveau, contrôles, maquette 3D | | Analyse de marché |
| Conversation : demandes courantes et questions, sans IA. Elle est conservée | | Invitations, mot de passe oublié |
| Proposition montrée dans la maquette et les chiffres ; accepter, modifier, refuser | | |
| Historique : annuler, rétablir, consulter, comparer, revenir | | |
| Scénarios : proposer des variantes, créer, comparer, choisir le principal, renommer, supprimer | | |

Le champ « Brief » est enregistré, mais il n'est pas encore analysé. Le prix au m² et le budget se
renseignent à la création du projet et ne se modifient pas ensuite : sans eux, les scénarios ne se
comparent pas sur les montants.

La connexion à un projet Supabase hébergé et le déploiement sur Vercel n'ont pas été essayés :
ils demandent vos comptes. Les tests utilisent PostgreSQL et les services d'authentification et
d'API de Supabase, exécutés localement.
