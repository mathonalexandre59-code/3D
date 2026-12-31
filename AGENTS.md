# ARCHI CHAT AI — règles du projet

- L'utilisateur est débutant et francophone : interface, documentation et commentaires en français, identifiants en anglais.
- Le programme (`src/domain/program/schema.ts`) est la seule source de vérité. Les chiffres viennent de `computeMetrics`, les volumes de `layoutBuilding`. Ne jamais dupliquer un calcul dans l'interface.
- `src/domain` reste pur : ni React, ni Next.js, ni réseau, ni IA.
- L'IA interprète, le moteur calcule, l'utilisateur valide. Aucune modification appliquée sans validation.
- Toute modification passe par une instruction structurée (`src/domain/changes`). Le navigateur envoie l'instruction, jamais le programme obtenu : le serveur recalcule.
- Les règles gratuites (`src/domain/assistant`) d'abord, OpenAI ensuite. Une phrase comprise à moitié n'est jamais exécutée. Chaque appel facturé est enregistré dans `ai_usage`. Les consignes (`src/server/ai/prompt.ts`) sont identiques à chaque appel : rien de variable n'y entre, sinon la mise en mémoire d'OpenAI ne sert plus.
- Une modification ajoute une ligne à `program_revisions` ; on ne réécrit jamais une version. Annuler ou rétablir ne fait que changer la version courante (`src/domain/projects/history.ts`).
- Toute opération sur un scénario ou une version passe par `scenarioService` (`src/domain/projects/scenario-service.ts`), avec ou sans serveur. Une demande porte toujours sur le scénario affiché.
- Le déroulé de `docs/03-demonstration.md` est rejoué par `tests/e2e/demonstration.spec.ts` : modifier les deux ensemble.
- L'intérieur d'un logement (`src/domain/interior`) : on enregistre cloisons, portes, meubles et étiquettes ; les pièces et leurs surfaces se déduisent (`roomsOf`), l'enveloppe vient du bâtiment (`unitShell`). L'éditeur modifie un brouillon ; l'enregistrement passe par `set_unit_plan`, que l'IA ne peut pas produire : elle écrit des phrases simples (`INTERIOR_FORMS`), exécutées par les règles gratuites sur le brouillon. Une nouvelle phrase s'ajoute aux règles d'abord.
- Rendu des logements (`src/features/interior/scene`) : il doit ressembler à une photo ou à un plan d'architecte, jamais à un jeu ; teintes neutres, aucune couleur vive ajoutée. La lumière vient de `light/` (calcul dans un « worker ») : ne pas ajouter de lampe pour éclaircir une pièce, corriger le calcul ou l'exposition (`setting.tsx`). Les fichiers de `public/interior` ne se modifient pas à la main : corriger `scripts/furniture`, relancer `scripts/build-furniture.mjs`. Un meuble ajouté au catalogue a son symbole (`furniture-symbol.tsx`), ses volumes simples (`furniture-parts.ts`, utilisés par la maquette du bâtiment) et son modèle.
- Conception des logements (`src/domain/design`) : un mur porteur, un poteau ou une gaine n'existent que si l'utilisateur les a indiqués ; ne jamais les supposer. Toute règle est dans `rules.ts`, avec un niveau (bloquant, avertissement, information) et un seuil réglables par projet ; un seuil tiré d'un texte officiel cite ce texte, vérifié. Ne jamais écrire « conforme ». Le serveur refait le contrôle des points bloquants. Les variantes viennent du moteur : chaque avantage et chaque inconvénient est mesuré, aucun coût n'est affiché sans les prix de l'utilisateur.
- Consignes (`src/domain/requirements`) : une seule liste, `program.requirements`. Chacune a un niveau (`required` : une demande qui l'enfreint est refusée ; `wish` : l'écart est signalé) et une source, citée. Tout contrôle passe par `checkRequirements` ; une consigne qui ne peut pas être vérifiée est « à vérifier », jamais respectée. Une règle non donnée peut être remplacée par une hypothèse de travail (`workingAssumptions`), annoncée, enregistrée comme souhait, jamais attribuée au PLU.
- Terrain (`src/domain/site`) : `program.site` ne contient que des faits. Emprise, distances, places, espaces verts et soleil viennent de `measureSite`. L'étude (`src/domain/changes/study.ts`) pose et mesure de vrais bâtiments : aucun ratio. Un geste au plan modifie un brouillon commun aux écrans « Terrain » et « Consignes » (`useGround`), envoyé en instructions `set_site` et `set_requirements`.
- Lire un brief ou le texte d'un PDF se fait dans le navigateur, par des règles, sans IA. Chaque ligne lue montre sa phrase et sa page ; l'utilisateur coche ce qu'il reprend. Un chiffre non reconnu est signalé (`isPartial`) : mieux vaut le dire que l'attribuer à une autre règle.
- Le dessin d'un plan importé est affiché, jamais analysé : aucune dimension ni surface n'en est déduite automatiquement. Un logement redessiné par-dessus (« relevé », `src/domain/interior/survey.ts`, `src/features/survey`) ne tient ses dimensions que de l'échelle et des tracés de l'utilisateur ; sa surface est recalculée par le serveur (`measuredArea`) ; une hauteur non donnée est annoncée comme supposée. `plannedArea` garde la surface du programme et la place du logement dans la maquette. Toute opération sur un document passe par `documentService` (`src/server/documents/service.ts`), et le fichier va directement du navigateur au stockage.
- Interface épurée : un écran, un sujet. Les six écrans d'un projet (`PLACES`, `src/features/workspace/workspace-nav.tsx`) suivent `?ecran=` ; l'assistant reste à gauche ; le panneau de droite n'existe que pour le bâtiment et le logement. Une seule action principale par écran ; le détail se déplie (`Disclosure`), les actions rares vont dans un menu « … » (`Menu`), un brouillon s'enregistre par `SaveBar`, « Annuler » et « Rétablir » sont toujours en haut à droite. Reprendre ces composants (`src/components/ui`) plutôt que d'en créer. Tout avertissement de fiabilité (hypothèse, « indicatif », source) reste visible.
- Page de présentation (`/`, publique ; l'application commence à `/projets`) : `src/features/landing`. Elle réutilise le moteur et les composants de l'application, sans appeler l'IA ni rien enregistrer. Tout chiffre affiché vient du moteur ; toute phrase écrite d'avance est dans `phrases.ts` et vérifiée par `tests/unit/landing.test.ts`. Ne rien y promettre que l'application ne fasse pas.
- La création d'un projet se fait en trois étapes (Projet, Terrain, Programme) : `src/features/project-creation/new-project.tsx`. Une étape ne montre jamais les erreurs des suivantes.
- Toute nouvelle table a ses règles RLS et un test d'isolation dans `tests/integration`.
- L'application est en ligne : une fois envoyé, un fichier SQL n'est plus jamais modifié. Pour chaque nouveau fichier, compléter `INSTALLATION` (`src/server/installation.ts`), lancer `npm run db:installation` puis, avec l'accord de l'utilisateur, l'appliquer au projet Supabase du site (connecteur Supabase), ou lui demander de l'exécuter.
- Données de marché : fichiers publics préparés par `scripts/build-market-data.mjs` dans `data/market`, lus par `src/server/market`, sans appel extérieur pendant l'utilisation. Chaque chiffre affiché cite sa source et sa date (`src/domain/market/sources.ts`, à mettre à jour avec les fichiers). Une donnée absente est annoncée, jamais estimée. Le loyer du parc social est hors charges, celui des annonces charges comprises : ne pas les comparer. L'IA choisit le sujet (`market`), le moteur écrit la réponse.
- Aucune donnée de marché ou règle réglementaire inventée. Une fonction non disponible est annoncée comme telle.
- Avant de livrer : `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:integration`, `npm run build`, `npm run test:e2e`, `npm run test:e2e:supabase`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
