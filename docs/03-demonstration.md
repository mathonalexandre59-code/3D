# Présenter l'application

Un déroulé de dix-huit minutes environ, à dire et à montrer. Chaque phrase de ce guide est vérifiée par un test
automatique (`tests/e2e/demonstration.spec.ts`) : écrivez-les telles quelles.

## La veille

1. **Réveillez la base.** Ouvrez l'adresse de votre application, cliquez sur **Se connecter** et connectez-vous. Avec l'offre gratuite, Supabase
   se met en pause après une semaine sans activité. Si la connexion échoue, ouvrez <https://supabase.com/dashboard>,
   choisissez votre projet, puis relancez-le (**Restore** ou **Resume**). Cela peut prendre quelques minutes.
2. **Remettez la démonstration à zéro** : page **Paramètres**, bouton **Remettre la Résidence Horizon à zéro**.
   Le projet repart de 40 logements, sans conversation. Vos autres projets ne sont pas touchés.
3. **Faites tout le parcours une fois**, sur l'ordinateur et l'écran du rendez-vous. Puis remettez à zéro à nouveau.
4. Si vous comptez montrer un plan, préparez un PDF sans information confidentielle et essayez de l'importer.
   Pour montrer le relevé, redessinez un logement la veille dans un autre projet, car la Résidence Horizon repart de zéro.
5. **Choisissez l'adresse d'un terrain que votre interlocuteur connaît**, et essayez-la : certaines communes n'ont pas déposé
   leur PLU sur le Géoportail de l'urbanisme. L'application le dit, mais mieux vaut le savoir avant.

Utilisez un ordinateur et une version récente de Chrome ou d'Edge. `F11` met le navigateur en plein écran.

## Avant le rendez-vous : la page de présentation

L'adresse de l'application s'ouvre sur une page publique, que vous pouvez envoyer à votre interlocuteur. Elle s'adresse
aux bailleurs sociaux et tient en quelques bénéfices : répondre vite sur un terrain, ajuster la répartition en séance, montrer
les logements au comité. Il y essaie sans compte les phrases courantes sur un projet fictif, et compare les ménages et le parc
social de sa commune. C'est le vrai moteur, mais l'IA n'y est jamais appelée : la page ne coûte rien et n'enregistre rien.

## Le déroulé

### 1. Le problème (30 secondes)

> « Quand on change la répartition d'un programme, il faut reprendre le tableau, les surfaces et la maquette.
> Ici, on écrit la modification, et tout suit. »

### 2. La Résidence Horizon (1 minute)

Ouvrez le projet. Faites tourner la maquette avec la souris et approchez-vous avec la molette. En bas, cliquez sur
**Par type** : chaque logement prend la couleur de son type ; un second clic rend les façades. Cliquez sur un logement, puis sur **R+1** à droite.
Revenez avec **Tous**. La carte en haut à gauche dit l'essentiel ; **Voir le détail** ouvre les chiffres, les logements et
l'historique, et la croix referme le panneau. En haut, montrez les trois étapes, **Terrain**, **Bâtiment** et
**Scénarios** ; les consignes, le marché et les plans sont rangés dans **Dossier**. L'assistant reste à gauche.

> « C'est un projet fictif. Chaque logement de la maquette vient du programme : son type, sa surface, son étage.
> Les matières et les arbres, eux, sont une illustration : l'architecte dessinera les vraies façades. »

### 3. La phrase (2 minutes) — le cœur de la démonstration

Écrivez :

```text
Remplace cinq T2 par cinq T3, conserve le nombre total de logements et répartis les logements de manière cohérente sur les trois étages.
```

- Montrez la carte de l'assistant : 10 → 5 T2, 20 → 25 T3, toujours 40 logements, 2 590 → 2 680 m².
- Au-dessus de la maquette, passez de **Proposition** à **Actuel** et inversement.
- Écrivez `Plutôt 4` : la carte et la maquette se corrigent, sans répéter la demande. Le bouton **+** de la carte
  remet cinq logements.
- Cliquez sur **Accepter**. Les chiffres et la maquette sont à jour.

> « Rien n'a changé avant mon accord. Et ce n'est pas une IA qui calcule : c'est un moteur vérifiable,
> qui donne toujours le même résultat. »

### 4. Dans un logement (2 minutes)

- Écrivez `Visite un T3`. Vous êtes dans le séjour : faites glisser pour regarder, cliquez au sol pour avancer.
  En haut, cliquez sur **Chambre 1**, puis en bas à droite sur **Fin de journée**.
- Écrivez `Peins le séjour en vert`, puis `Plutôt en bleu` : retournez dans le séjour, le mur a changé.
- Cliquez sur **Plan**, puis écrivez `Agrandis la chambre 1` : la cloison déplacée est en bleu, l'ancienne en
  pointillés, et la réponse donne les surfaces avant et après. Écrivez `C'était mieux avant` : le plan revient.
- Écrivez `Ferme la cuisine` : une cloison et une porte apparaissent. On peut aussi les faire glisser à la souris.
- Cochez **Aussi pour les 24 autres T3 identiques**, puis cliquez sur **Enregistrer**.
- Cliquez sur **Bâtiment**, puis sur **R+1** : tout l'étage est meublé, avec vos T3 modifiés.

> « Du bâtiment à la chambre, c'est le même programme. Les pièces, elles, sont un plan de travail indicatif :
> l'architecte garde la main. »

### 5. Un T2 devient un T3 (1 minute 30)

- Écrivez `Entre dans un T2`, puis `Transforme ce T2 en T3` : le nouveau plan s'affiche aussitôt, et les anciennes
  cloisons sont en pointillés. Passez de **Avant** à **Après**, sur le plan puis dans **Maquette**.
- Au-dessus du plan, cliquez sur **Comparer** : à droite, les avantages et les inconvénients sont mesurés.
- Ouvrez **Analyse**, à droite : les chambres sont signalées, car elles mesurent moins de 9 m².
- Cliquez sur **Abandonner**, puis sur **Bâtiment**.

> « Il propose, il mesure, et il montre aussi ce qui ne va pas. Il ne dit jamais que c'est conforme :
> ça, c'est le travail de l'architecte et du bureau d'études. »

### 6. Le prix (1 minute)

Écrivez `Le prix est de 3 000 € par m²`, puis **Accepter**. Cliquez sur **Voir le détail** : le montant estimatif est de 8 040 000 €.
Écrivez ensuite `Réduis la surface des T2 à 45 m²` : la carte annonce 8 010 000 €. Acceptez.

> « Ce prix est une hypothèse que je donne moi-même. L'application n'en invente jamais. »

### 7. Les variantes (2 minutes)

Écrivez `Propose-moi trois variantes`, puis cliquez sur **Créer les 3 scénarios**. Chaque scénario a sa
carte. **Comparer tous les chiffres**, dessous, ouvre le tableau : logements, surfaces, montants. Le bouton **…** d'un
scénario permet d'en faire le principal. Cliquez ensuite sur **Bâtiment**, en haut.

### 8. Le retour en arrière (30 secondes)

Écrivez `Reviens à la version 1`, puis **Accepter**. Dans le détail, à droite, ouvrez **Historique** : chaque étape est conservée,
avec la phrase qui l'a demandée.

### 9. Le marché (1 minute 30)

Écrivez `Quel programme construire ici ?`. L'assistant demande la commune et ouvre l'analyse : tapez `Roubaix`,
puis choisissez-la dans la liste. Montrez les quatre chiffres et leurs sources, puis les barres (votre programme face au
parc social) avec leur ligne « Source », datée et cliquable. Cliquez ensuite sur **Quel programme construire ici ?**.

> « Il ne vous dit pas quoi construire. Il met votre programme en face de données publiques, et il cite chacune. »

### 10. Le terrain (2 minutes 30)

Écrivez `Je dispose d'un terrain de 2 500 m², rue au sud. Propose-moi trois scénarios de construction.` Chaque
implantation a sa carte ; le tableau **Comparer tous les chiffres** ajoute les places, les espaces verts et le soleil. Cliquez sur **Voir en 3D**, puis sur **Créer les 3 scénarios**.

- Montrez la note « hypothèses de travail » : les règles non données sont annoncées, jamais attribuées au PLU.
- Sur la carte du scénario E, cliquez sur **Ouvrir**, puis écrivez `La hauteur maximale est de 13 m` et cliquez sur **Accepter**.
- Écrivez `Ajoute un étage` : l'assistant refuse et cite la consigne.
- En haut, cliquez sur **Dossier**, puis sur **Consignes** : chaque règle garde sa source et son état.

> « Ce que vous donnez au départ, un brief, un PDF ou une phrase, encadre ensuite toutes les modifications.
> L'application contrôle les règles que vous avez validées, et rien d'autre. »

### 11. Une vraie parcelle (2 minutes)

Cliquez sur **Terrain**, puis sur l'onglet **Parcelle** et sur **Retrouver la parcelle**. Tapez l'adresse préparée la veille, puis
`Entrée`. La parcelle est choisie ; un clic sur une voisine l'ajoute. Cliquez sur **Utiliser ce terrain**.

- Montrez le plan : la vraie forme, les rues et les bâtiments voisins viennent de l'IGN.
- Ouvrez l'onglet **Contraintes** : la zone du PLU, puis **Servitudes** et **Risques**, chacun avec sa source.
- Cliquez sur **Abandonner** : la Résidence Horizon garde son terrain d'exemple.

> « L'application trouve la zone du PLU et ouvre son règlement à la bonne page. Mais elle ne retient aucune règle à votre place :
> vous lisez la phrase, et vous confirmez. »

### 12. Le document pour le client (1 minute)

Revenez sur **Bâtiment**. En haut à droite, cliquez sur **Exporter**. L'aperçu montre les pages : la présentation avec la
maquette, le terrain, les plans des niveaux et un plan par type de logement. Cliquez sur **Télécharger le PDF**.
**Un logement**, à droite, ne garde que la page d'un appartement.

> « Vous repartez avec un document à l'échelle, prêt à joindre à un e-mail. Les prix et le budget n'y figurent jamais. »

### 13. La conclusion (30 secondes)

Fermez l'aperçu. En bas à droite de la maquette, cliquez sur **Agrandir la maquette**. `Échap` rend les panneaux.

> « La question que je vous pose : sur lequel de vos programmes aimeriez-vous l'essayer ? »

## Les questions probables

| Question | Réponse honnête |
|---|---|
| Est-ce de l'IA ? | Oui, pour comprendre les phrases libres : l'application interroge alors OpenAI, pour bien moins d'un centime par demande. Les demandes courantes sont comprises par des règles, sans IA. (Avant la présentation, cliquez sur « Tester l'IA » dans Paramètres.) Dans tous les cas, l'IA n'interprète que la phrase : le moteur calcule. |
| Lit-elle nos documents ? | Le texte d'un PDF, oui : elle y cherche les consignes chiffrées, montre la phrase et la page, et vous cochez ce que vous gardez. Un PDF scanné n'a pas de texte. Le dessin d'un plan n'est pas mesuré : elle l'affiche, et vous redessinez un logement par-dessus : vous donnez l'échelle avec deux points, puis vous tracez les murs, les portes et les fenêtres. Toutes les dimensions viennent de vos tracés, aucune n'est devinée. |
| La maquette est-elle le vrai projet ? | Non, c'est une volumétrie indicative, générée à partir du programme et du terrain que vous avez dessiné. La brique, l'enduit, les fenêtres et les arbres sont une illustration. Elle ne remplace pas le travail de l'architecte. |
| Le plan des logements est-il celui de l'architecte ? | Non, sauf si vous l'avez redessiné sur le plan importé. Sinon, l'application propose un plan de départ pour chaque type, que l'on modifie. Les surfaces des pièces sont indicatives. Les murs extérieurs, les fenêtres et la porte d'entrée viennent de la maquette. |
| Peut-on mettre nos propres meubles ? | Pas encore : le catalogue contient des meubles courants, sans marque ni prix. |
| D'où viennent les règles d'urbanisme ? | De vous, toujours. À partir de l'adresse, l'application trouve la zone du PLU, ouvre le règlement publié par la commune et propose les chiffres qu'elle y lit, avec la phrase et la page. Vous retenez, corrigez ou ignorez chacun. Un PLU a des exceptions et des renvois qu'elle ne sait pas interpréter : seul le service instructeur tranche. |
| D'où viennent la parcelle et les risques ? | De services publics gratuits : cadastre, bâtiments et altitudes de l'IGN, Géoportail de l'urbanisme, Géorisques. Le plan cadastral est indicatif : seul un géomètre fixe les limites. L'étude suppose le terrain plat et les bâtiments existants démolis. Elle ne connaît ni le sol, ni les réseaux. |
| Vérifie-t-elle le PLU, l'accessibilité, l'incendie ? | Elle contrôle les règles d'urbanisme que vous avez données, pas le PLU lui-même, ni l'incendie. Dans les logements, quelques repères sont contrôlés (surfaces, largeur des portes et des couloirs, fenêtres), avec un lien vers le texte officiel quand il y en a un. Ils se règlent par projet et aident à concevoir : ils ne valent jamais conformité. |
| Sait-elle où sont les murs porteurs ? | Non, et elle le dit. Vous les indiquez sur le plan, avec les poteaux et les gaines. Ensuite, elle ne les déplace plus. |
| Connaît-elle les prix du marché ? | Oui, à l'échelle de la commune : loyers d'annonce, ventes, parc social et taille des ménages, d'après des données publiques citées et datées. Elle ne connaît ni le quartier, ni les programmes concurrents, ni le nombre de demandeurs, et elle le dit. |
| Que peut-on remettre à un client ? | Un PDF au format A4, à l'échelle : la maquette, les surfaces, le terrain et les plans. Il est créé sur votre appareil, et c'est vous qui l'envoyez. Il porte la mention « indicatif, non contractuel ». L'export vers un logiciel d'architecte (IFC, DXF) n'existe pas encore. |
| Peut-on y travailler à plusieurs ? | Oui. Le propriétaire du projet envoie un lien à chaque personne. Chacun voit qui est là, et ce que les autres enregistrent arrive en quelques secondes, avec leur nom. Si deux personnes modifient le même logement, l'application garde les deux versions. Les échanges avec l'assistant restent personnels. |
| Où sont nos données ? | Dans une base hébergée en Irlande. Chaque organisation ne voit que ses projets et ceux où on l'a invitée ; cette séparation est testée à chaque modification du code. |
| Peut-on l'utiliser demain ? | Pour un essai avec un projet fictif, oui. Avant un pilote sur des données réelles, il reste l'envoi d'e-mails professionnel, les sauvegardes automatiques et le cadrage RGPD. Vous pouvez déjà télécharger une sauvegarde de vos projets, et la restaurer. |

## Si quelque chose se passe mal

- **Une phrase n'est pas comprise** : l'assistant le dit et propose des exemples cliquables. Cliquez sur l'un d'eux.
- **Une mauvaise modification est acceptée** : cliquez sur **Annuler**, sur la carte ou en haut à droite.
- **La maquette ne s'affiche pas** : l'ordinateur bloque la 3D. Un schéma la remplace, et les chiffres continuent
  de fonctionner. Changez de navigateur ou d'ordinateur.
- **Internet ne marche pas** : l'application a besoin du réseau. Gardez quelques captures d'écran sous la main.
