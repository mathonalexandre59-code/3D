# ARCHI CHAT AI

Copilote de programmation immobilière : un programme de logements, une maquette 3D
et (à partir de la phase 2) un assistant conversationnel, synchronisés.

**État : phase 1 terminée** — tableau de bord, création de projet, moteur de calcul,
maquette 3D paramétrique, base de données et comptes. L'assistant IA n'est pas encore connecté.

| Document | Contenu |
|---|---|
| [docs/01-cadrage-technique.md](docs/01-cadrage-technique.md) | Architecture, modèle de données, difficultés, plan, coûts |
| [docs/02-installation.md](docs/02-installation.md) | Mettre l'application en ligne, étape par étape |

## Lancer l'application sur un ordinateur

Il faut [Node.js](https://nodejs.org) 22 ou plus récent.

```bash
npm install
npm run dev
```

Puis ouvrir <http://localhost:3000>. Aucun compte n'est nécessaire : les projets sont
enregistrés dans le dossier `.data`.

## Vérifier que tout fonctionne

| Commande | Ce qui est vérifié |
|---|---|
| `npm run typecheck` et `npm run lint` | Cohérence du code |
| `npm test` | Calculs et volumétrie |
| `npm run test:integration` | Enregistrement et isolation des clients, sur une vraie base (Docker requis) |
| `npm run build && npm run test:e2e` | Parcours complets dans un navigateur, sans compte |
| `npm run build && npm run test:e2e:supabase` | Les mêmes avec comptes et base réelle (Docker requis) |
