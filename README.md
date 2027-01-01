# ARCHI CHAT AI

Copilote de programmation immobilière : un assistant conversationnel, un programme de
logements et une maquette 3D, synchronisés.

**État : conversation et plans réunis** — on part d'une adresse, d'un terrain, d'un brief ou d'un programme, puis on modifie le programme en écrivant une phrase. La proposition s'affiche dans la
maquette et dans les chiffres avant validation, puis on accepte ou on refuse. Un projet peut contenir
plusieurs scénarios, proposés par l'assistant ou créés à la main, que l'on compare côte à côte avant de
choisir le principal. Chacun a son historique. Les demandes courantes sont comprises sans IA.
La conversation suit : « plutôt 2 », « encore », « et enlève 2 T2 aussi », « c'était mieux avant ». « Ce logement » ou « cette pièce » désigne ce
que l'on a choisi sur la maquette ou le plan, et chaque changement y est montré. Des plans
(PDF ou images) s'importent et se consultent ; leur dessin n'est jamais mesuré. On peut redessiner un
logement par-dessus un plan, comme sur un calque : les dimensions viennent de l'échelle et des tracés de l'utilisateur.
Un plan fictif pour s'exercer : [docs/exemples/plan-exemple.pdf](docs/exemples/plan-exemple.pdf).
Les consignes de départ (hauteur, retraits, espaces verts, stationnement, nombre de logements) se saisissent ou se lisent dans un
texte ou un PDF. Elles gardent leur source et encadrent toutes les modifications : une demande qui enfreint une consigne
obligatoire est refusée. L'étude de faisabilité cherche ce qu'un terrain peut accueillir et compare plusieurs implantations en 3D.
À partir d'une adresse, l'application retrouve la parcelle au cadastre, ses voisins, sa zone du PLU, ses servitudes et ses risques, chacun avec sa
source. Elle ouvre le règlement du PLU et propose les chiffres qu'elle y lit, phrase et page à l'appui : l'utilisateur confirme chaque règle.
On entre aussi dans chaque logement : on déplace les cloisons, on place des portes et des meubles, on choisit les sols et
les couleurs, puis on visite à hauteur d'œil, dans des pièces à la lumière et aux matières réalistes. Ces plans intérieurs
sont indicatifs.
« Transforme ce T2 en T3 » ou « Optimise cet appartement » donne plusieurs plans, avec leurs avantages et leurs
inconvénients mesurés, à comparer avant et après, en 2D et en 3D. Un moteur de règles réglables signale ce qui bloque et
ce qui est à vérifier. Il aide à concevoir ; il ne vaut jamais conformité à la réglementation.
L'analyse de marché met le programme en face des données publiques de la commune : loyers d'annonce, ventes, parc
social et taille des ménages, chacune avec sa source et sa date. L'application n'estime jamais une donnée absente.
Le bouton « Exporter » prépare un PDF A4 à l'échelle pour un client : maquette, surfaces, terrain et plans, ou un seul logement.
L'IA d'OpenAI, facultative, traduit les demandes plus libres, pour le programme comme pour les logements. Le bouton
« Tester l'IA » des Paramètres vérifie la connexion, la qualité et le coût.
La maquette montre un bâtiment réaliste (matières, fenêtres, balcons, arbres, lumière), donné à titre d'illustration ; un clic colore
chaque logement selon son type.
Un projet se renomme, se télécharge en fichier de sauvegarde et se restaure.
Plusieurs personnes travaillent sur un même projet : on invite par un lien, chacun voit qui est là et reçoit les changements des autres
en quelques secondes. Deux modifications simultanées s'additionnent ou, si elles s'opposent, sont gardées toutes les deux.

| Document | Contenu |
|---|---|
| [docs/01-cadrage-technique.md](docs/01-cadrage-technique.md) | Architecture, modèle de données, difficultés, plan, coûts |
| [docs/02-installation.md](docs/02-installation.md) | Mettre l'application en ligne, étape par étape |
| [docs/03-demonstration.md](docs/03-demonstration.md) | Préparer et dérouler une présentation, questions probables |

## Lancer l'application sur un ordinateur

Il faut [Node.js](https://nodejs.org) 22 ou plus récent.

```bash
npm install
npm run dev
```

Puis ouvrir <http://localhost:3000> : la page de présentation s'affiche, et **Ouvrir l'application** mène aux projets.
Aucun compte n'est nécessaire : les projets sont enregistrés dans le dossier `.data`.

## Données de marché

Les fichiers de `data/market` sont préparés à partir des publications officielles, sous Licence Ouverte 2.0 :
[loyers d'annonce](https://www.data.gouv.fr/datasets/carte-des-loyers-indicateurs-de-loyers-dannonce-par-commune-en-2025)
(estimations ANIL, à partir des données du Groupe SeLoger et de leboncoin),
[ventes](https://www.data.gouv.fr/datasets/statistiques-dvf) (data.gouv.fr, d'après la DGFiP),
[parc social](https://www.statistiques.developpement-durable.gouv.fr/54-millions-de-logements-locatifs-sociaux-en-france-au-1er-janvier-2025)
(SDES, RPLS) et [ménages](https://www.insee.fr/fr/statistiques/9006167) (Insee). Pour les mettre à jour :
`node scripts/build-market-data.mjs <dossier de travail>`, puis corriger les dates dans `src/domain/market/sources.ts`.

## Parcelle et contraintes

L'application interroge à la demande des services publics gratuits, sans compte ni clé : [Géoplateforme de l'IGN](https://geoservices.ign.fr)
(cadastre, bâtiments, rues, altitudes, adresses, fonds de carte), [Géoportail de l'urbanisme](https://www.geoportail-urbanisme.gouv.fr) (zones,
prescriptions, servitudes, règlements) et [Géorisques](https://www.georisques.gouv.fr). Le serveur ne leur envoie que l'adresse cherchée et la
position de la parcelle, jamais le nom du projet ni celui de l'utilisateur. Le fond de carte et le PDF du règlement sont chargés directement par le
navigateur, comme en consultant ces sites. Les essais automatiques utilisent un quartier inventé (`tests/fake-land.mjs`).

Les meubles et les matières des logements (`public/interior`) sont fabriqués par le projet : aucun modèle ni aucune photo
de tiers. Pour les refaire : `node scripts/build-furniture.mjs` (l'en-tête du fichier dit quoi installer).

La police du PDF (`public/fonts`, Archivo, licence libre OFL) est préparée par `scripts/build-plan-fonts.py`.

## Vérifier que tout fonctionne

| Commande | Ce qui est vérifié |
|---|---|
| `npm run typecheck` et `npm run lint` | Cohérence du code |
| `npm test` | Calculs, modifications, compréhension des phrases, module OpenAI (faux serveur) |
| `npm run test:integration` | Enregistrement, versions, fichiers et isolation des clients, sur une vraie base (Docker requis) |
| `npm run build && npm run test:e2e` | Parcours complets dans un navigateur, sans compte |
| `npm run build && npm run test:e2e:supabase` | Les mêmes avec comptes et base réelle (Docker requis) |
