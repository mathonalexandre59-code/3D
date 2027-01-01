# Mettre l'application en ligne

Trois comptes gratuits suffisent : GitHub (déjà fait), Vercel et Supabase.
Les libellés des boutons peuvent changer légèrement : cherchez l'équivalent le plus proche.

**Quelques mots de vocabulaire**

- **Dépôt** : le dossier du projet sur GitHub.
- **Déployer** : rendre l'application accessible par une adresse web.
- **Variable d'environnement** : un réglage confié au serveur, comme une clé, qui n'apparaît pas dans le code.

## Étape 1 — Voir l'application en ligne (sans base de données)

1. Allez sur <https://vercel.com> et cliquez sur **Sign Up**, puis **Continue with GitHub**.
2. Cliquez sur **Add New…**, puis **Project**.
3. Trouvez le dépôt **3D** et cliquez sur **Import**. S'il n'apparaît pas, cliquez sur le lien
   proposé pour autoriser Vercel à y accéder.
4. Ne changez aucun réglage. Cliquez sur **Deploy**.
5. Une fois le déploiement terminé, cliquez sur l'image de l'application pour l'ouvrir.

Vous devez voir la page de présentation, « Décrivez votre résidence, elle se dessine sous vos yeux. ». Cliquez sur **Ouvrir l'application**, en haut à droite :
la Résidence Horizon s'affiche avec le message « Mode démonstration ». Rien n'est enregistré à ce stade : c'est normal.
Si Supabase est déjà relié, le bouton s'appelle **Se connecter** et mène à la page **Connexion**.

Ensuite, chaque version envoyée sur GitHub met l'application en ligne à jour, sans rien faire. Elle
s'exécute à Dublin, au plus près de la base de données (réglage `regions` du fichier `vercel.json`).

## Étape 2 — Créer la base de données

1. Allez sur <https://supabase.com>, cliquez sur **Start your project** et connectez-vous avec GitHub.
2. Cliquez sur **New project**.
   - **Name** : `archi-chat-ai`
   - **Database Password** : cliquez sur **Generate**, et gardez ce mot de passe dans un endroit sûr.
   - **Region** : une région de l'Union européenne, Paris si elle est proposée.
3. Attendez la fin de la création.
4. Sur GitHub, ouvrez le fichier `supabase/installation.sql` et cliquez sur l'icône **Copy raw file**
   (deux petits carrés, en haut à droite du texte).
5. Dans Supabase, ouvrez **SQL Editor** dans le menu de gauche, collez le texte, puis cliquez sur **Run**.
   Le résultat attendu est **Installation terminée**. Si une fenêtre demande de confirmer, acceptez.

Ce fichier ne s'exécute qu'une fois, sur une base vide. En cas d'erreur, rien n'est installé à moitié :
envoyez-moi le message exact.

Il crée aussi l'espace où sont rangés les plans importés. Pour le vérifier, ouvrez **Storage** dans le menu
de gauche : un espace nommé `documents` doit apparaître, sans la mention **Public**. Ne le rendez jamais
public : vos plans deviendraient accessibles à tous.

**Plus tard, après une mise à jour de l'application**, la page de connexion peut indiquer un fichier SQL à
exécuter. Vous le trouverez dans `supabase/migrations` : copiez-le et exécutez-le de la même façon. Ne
relancez pas `installation.sql`.

## Étape 3 — Relier les deux

1. Dans Supabase, ouvrez **Project Settings**, puis **API Keys**. Repérez la clé **Publishable key**.
   ⚠️ N'utilisez jamais la clé **Secret key** ou **service_role** : elle contourne toutes les protections.
2. L'adresse du projet (**Project URL**, de la forme `https://xxxx.supabase.co`) se trouve dans
   **Project Settings**, puis **Data API**.
3. Dans Vercel, ouvrez le projet, puis **Settings**, puis **Environment Variables**. Ajoutez :

   | Name | Value |
   |---|---|
   | `SUPABASE_URL` | l'adresse du projet |
   | `SUPABASE_PUBLISHABLE_KEY` | la clé Publishable |

4. Dans Vercel, ouvrez **Deployments**, cliquez sur **⋯** à côté du dernier, puis **Redeploy**.
   Les variables ne sont prises en compte qu'après cette étape.
5. Dans Supabase, ouvrez **Authentication**, puis **URL Configuration** :
   - **Site URL** : l'adresse de votre application, par exemple `https://3d-xxxx.vercel.app`
   - **Redirect URLs** : la même adresse suivie de `/auth/callback`

## Étape 4 — Vérifier

1. Ouvrez l'application, puis cliquez sur **Se connecter** en haut à droite : la page **Connexion** doit s'afficher,
   sans message d'avertissement. Sinon, elle nomme le fichier SQL qui manque.
2. Cliquez sur **Créer un compte**, avec l'adresse e-mail de votre compte Supabase.
3. Ouvrez l'e-mail reçu et cliquez sur le lien, dans le même navigateur.
4. La Résidence Horizon apparaît. Créez un projet, puis rechargez la page : il doit être encore là.
5. Dans ce projet, cliquez sur **Plans**, en haut, puis sur **Importer un plan** et choisissez un PDF.
   Il doit s'afficher aussitôt.

**L'e-mail n'arrive pas ?** Le service d'envoi fourni par Supabase est prévu pour les essais : il est
très limité et peut n'écrire qu'aux membres de votre équipe Supabase. Il faudra un service d'envoi
professionnel avant d'inviter des clients : il se règle dans Supabase, **Authentication**, puis **Emails**, puis **SMTP Settings**.

**Mot de passe oublié ?** Sur la page **Connexion**, cliquez sur **Mot de passe oublié ?**, puis ouvrez le lien reçu dans le même
navigateur. Pour le changer sans l'avoir oublié : page **Paramètres**, **Changer de mot de passe**. Vos autres appareils sont alors
déconnectés.

## Travailler à plusieurs sur un projet

1. Ouvrez le projet, puis cliquez sur **Partager**, en haut à droite.
2. Écrivez votre nom (la première fois seulement) et celui de la personne, puis cliquez sur **Créer son lien**.
3. Cliquez sur **Copier** et envoyez-lui ce lien par e-mail ou par message. Il sert une seule fois, pendant 7 jours.
4. Elle l'ouvre, choisit un mot de passe, et arrive dans le projet.

Chacun voit qui est là et sur quel écran. Ce que l'un enregistre apparaît chez les autres en quelques secondes. Pour retirer quelqu'un :
**Partager**, puis **Retirer**.

**À régler avant d'inviter.** À l'inscription, Supabase envoie un e-mail de confirmation. Son service d'essai n'écrit qu'aux membres de
votre équipe Supabase : vos invités ne recevraient rien. Deux solutions :

- **La plus rapide, pour un essai entre vous** : dans Supabase, **Authentication**, puis **Sign In / Providers** : désactivez
  **Confirm email**, puis enregistrez. Les comptes s'ouvrent alors sans vérifier l'adresse : réactivez ce réglage avant d'ouvrir
  l'application à des clients.
- **La bonne, pour durer** : un service d'envoi, à renseigner dans Supabase, **Authentication**, **Emails**, **SMTP Settings**. Il sert
  aussi à « Mot de passe oublié ? ».

## Sauvegarder vos projets

- **Un projet** : page **Projets**, bouton **…** sur sa carte, puis **Télécharger une sauvegarde**.
- **Tous les projets** : page **Paramètres**, **Télécharger tous les projets**. Faites-le avant une présentation importante.
- **Restaurer** : page **Paramètres**, **Restaurer une sauvegarde**, puis choisissez le fichier. De nouveaux projets sont créés ;
  rien n'est remplacé.

Le fichier contient les scénarios, le terrain, les consignes et les logements aménagés. Il ne contient ni l'historique, ni les
conversations, ni les plans importés : gardez-en les originaux. Il n'est pas protégé par un mot de passe : rangez-le comme un
document de travail confidentiel.

## Étape 5 — Connecter l'IA d'OpenAI (facultatif et payant)

Sans cette étape, l'assistant comprend déjà les demandes courantes, gratuitement. L'IA sert aux
formulations plus libres. Elle ne s'active qu'avec la base de données (étapes 2 et 3), car les
dépenses doivent pouvoir être comptées.

1. Allez sur <https://platform.openai.com> et créez un compte. Il est distinct d'un abonnement ChatGPT.
2. Dans les réglages de facturation (**Billing**), achetez un petit crédit et **désactivez la recharge
   automatique** (*auto recharge*), qui est active par défaut. Une fois le crédit épuisé, les appels s'arrêtent.
3. Créez un projet `archi-chat-ai`. Dans ses limites (**Limits**), fixez un budget mensuel et activez
   **Enforce a hard limit** : sans cette option, le budget n'est qu'une alerte.
4. Dans ce projet, créez une clé (**API keys**). Elle ne s'affiche qu'une fois.
5. Dans Vercel, **Settings**, puis **Environment Variables**, ajoutez :

   | Name | Value |
   |---|---|
   | `OPENAI_API_KEY` | la clé, collée directement ici |
   | `AI_MONTHLY_BUDGET_USD` | le budget mensuel par organisation, en dollars (5 par défaut) |

6. Redéployez comme à l'étape 3. La page **Paramètres** de l'application affiche alors « Connecté à
   OpenAI » et la consommation du mois.
7. Sur cette page, cliquez sur **Tester l'IA**. Cinq vraies demandes sont envoyées, pour moins d'un centime.
   Vous voyez la réponse, la durée et le coût de chacune, ou la raison du refus (clé, crédit, plafond).

**Ce que cela coûte** : l'achat minimum chez OpenAI est de 5 $, valable un an et non remboursable. Une demande
coûte environ 0,01 à 0,05 centime ([détail](01-cadrage-technique.md#le-coût-de-lia)). Un abonnement ChatGPT Plus ne
donne pas de crédit pour l'API ; [les abonnements Pro et Business, si](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions).

**Données envoyées** : votre message, les quatre derniers échanges, les chiffres du programme, la surface
du terrain, les consignes chiffrées, les noms des scénarios et, si un logement est ouvert, ses pièces et ses meubles (évitez
d'y écrire une information confidentielle). Les documents importés, l'adresse, la parcelle et ses contraintes ne sont jamais envoyés. OpenAI
indique ne pas utiliser les données de l'API pour entraîner ses modèles par défaut, et garder des journaux
de sécurité jusqu'à 30 jours. À valider avec vos clients avant un pilote.

## Règles de sécurité

- N'envoyez jamais une clé ou un mot de passe dans une conversation, un e-mail ou un fichier du dépôt.
- Si une clé secrète a été divulguée, régénérez-la immédiatement dans le service concerné.
- Vérifiez qui peut lire le code : sur GitHub, ouvrez le dépôt, puis **Settings**. Tout en bas, la section
  **Danger Zone** indique s'il est public et permet de le rendre privé (**Change visibility**).
