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
        └────────► Moteur métier ◄─────┘         phase 2 ─────►  OpenAI
                   (TypeScript pur)                              (compréhension seulement)
```

- **Moteur métier** (`src/domain`) : du calcul pur, sans interface, sans base, sans IA.
  Le même code sert à l'aperçu dans le navigateur et à la vérification sur le serveur.
- **Aucune clé dans le navigateur** : tous les appels à Supabase, et demain à OpenAI, partent du serveur.
- **Double protection des données** : l'application vérifie l'identité, puis PostgreSQL filtre
  lui-même les lignes (« Row Level Security »). Une erreur dans le code ne suffit pas à exposer un client.

## 3. Dossiers

```
src/
  domain/                 Le métier, sans dépendance technique
    program/              Typologies, logements, répartition, calculs, contrôles (rules/)
    building/             Volumétrie : du programme aux boîtes 3D
    projects/             Projet, brief, Résidence Horizon
  server/                 Exécuté uniquement sur le serveur
    projects/             Enregistrement : Supabase, fichiers locaux ou démonstration
    auth/                 Connexion, inscription, session
  features/               Les écrans, un dossier par fonction
    dashboard/  project-creation/  workspace/  viewer3d/  assistant/  auth/
  components/             Boutons, champs, graphiques, couleurs
  app/                    Les adresses (pages) de l'application
supabase/migrations/      Structure de la base de données, versionnée
tests/                    unit/ · integration/ · e2e/ · stack/ (base de test)
```

À venir : `src/domain/changes/` (instructions de modification, phase 2-3),
`src/server/ai/` (phase 2), `src/features/scenarios/` (phase 4), `src/features/documents/`,
puis `src/domain/market/` pour l'analyse de marché.

## 4. Modèle de données

```
organizations ─┬─ memberships (owner · editor · viewer) ─── auth.users
               └─ projects ─┬─ scenarios ─── program_revisions
                            └─ project_opens
```

| Table | Rôle |
|---|---|
| `organizations` | Le client (bailleur, promoteur). Frontière d'isolation des données. |
| `memberships` | Qui appartient à quelle organisation, avec quel droit. |
| `projects` | Nom, ville, brief. |
| `scenarios` | Variantes d'un projet ; une seule est la principale. |
| `program_revisions` | **Historique inaltérable** : chaque modification ajoute une version complète du programme. |
| `project_opens` | Derniers projets ouverts, par utilisateur. |

**Annuler** consistera à faire pointer le scénario vers la version précédente : rien à
recalculer à l'envers, rien de perdu. Tables prévues : `ai_usage` (phase 2),
`documents` (import de plans).

## 5. Difficultés techniques

| Difficulté | Réponse |
|---|---|
| L'IA peut mal comprendre ou inventer | Elle ne produira qu'une instruction structurée. Le moteur calcule, l'utilisateur valide. |
| Un programme ne décrit pas un plan d'architecte | Volumétrie paramétrique annoncée comme indicative. Les largeurs peuvent être ajustées (15 % maximum en élargissement) pour aligner les façades ; la surface affichée reste celle du programme. |
| Changer le programme renumérote les logements | Les repères (A102…) dépendent de la position. Chaque logement garde un identifiant interne stable, à exploiter en phase 3 pour montrer ce qui a changé. |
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
| **2. IA** | OpenAI, conversation, instructions structurées, suivi des coûts | Les exemples du cahier des charges donnent la bonne instruction |
| **3. Synchronisation** | Aperçu, accepter / refuser, historique, annulation | « Remplace cinq T2 par cinq T3 » donne 5 / 25 / 10, et s'annule |
| **4. Scénarios** | Variantes, comparaison, scénario principal | Trois variantes se comparent côte à côte |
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
| OpenAI | – | À l'usage | Phase 2 |
| GitHub | Suffisant | – | – |

Je n'ai pas pu consulter la page officielle des tarifs d'OpenAI. Le chiffrage par message sera fait
et validé avec vous avant la phase 2, avec un plafond de dépense mensuel.

## 8. Ce qui est réellement fonctionnel

| Fonctionne et testé | Visible mais pas encore actif | Absent |
|---|---|---|
| Tableau de bord, statistiques | Panneau de l'assistant (annoncé comme non connecté) | Modification d'un programme existant |
| Création depuis un formulaire, aperçu en direct | Import de plan et IFC (annoncés comme indisponibles) | Scénarios, historique visible, annulation |
| Calculs, répartition par niveau, contrôles | | Analyse de marché |
| Maquette 3D : rotation, zoom, étages, logements | | Invitations, mot de passe oublié |
| Enregistrement, comptes, isolation entre clients | | |

Le champ « Brief » est enregistré, mais il n'est pas encore analysé.

La connexion à un projet Supabase hébergé et le déploiement sur Vercel n'ont pas été essayés :
ils demandent vos comptes. Les tests utilisent PostgreSQL et les services d'authentification et
d'API de Supabase, exécutés localement.
