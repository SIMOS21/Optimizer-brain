# Universal Project Builder — UMB-1

Ouvrir **Nouveau projet d'optimisation** depuis la navigation du Studio, ou
`/projects/new`. L'accès reste conservé après connexion. Utiliser le même
lancement API/Studio que dans [le guide Studio](studio-phase-4b.md) ; aucune
migration ou clé NVIDIA supplémentaire n'est nécessaire.

1. Créer une organisation avec une clé et un nom libres, ou choisir un espace
   existant. Ce second choix ne crée aucune organisation.
2. Enregistrer les départements personnalisés et choisir leurs responsables
   parmi les membres autorisés disponibles. La description locale du référent
   du graphe ne confère aucun rôle ou pouvoir d'approbation.
3. Ajouter les ressources : identifiant, nom, propriétaire, périmètre partagé,
   capacité textuelle exacte, unité, paramètre, liaison future, version et source.
4. Déclarer les relations d'utilisation ou dépendance depuis les sélecteurs.
   Aucune consommation ni contrainte n'est générée depuis une arête.
5. Préparer les variables : identifiant/nom, département, domaine, bornes,
   unité. Ajouter chaque ligne au brouillon avant de poursuivre.
6. Prévisualiser le graphe et relire le résumé, la version, le snapshot et la
   provenance. Les ressources restent non modélisées au sens mathématique.
7. Confirmer les déclarations, valider au serveur, puis enregistrer le graphe
   DRAFT. Le Studio le relit. Publier ensuite uniquement par confirmation séparée.

Le mode expert permet de relire GraphCreate et les variables préparées en JSON.
Il ne donne aucun droit supplémentaire. Le JSON n'est pas requis pour ce parcours.

## Ce qui est enregistré

Les organisations et départements sont enregistrés immédiatement par leurs
boutons explicites. Les ressources, capacités, relations, sources et versions
sont conservées ensemble dans le snapshot de graphe DRAFT. Revenir en arrière
ne supprime pas les étapes déjà enregistrées. Une nouvelle version devra être
créée pour modifier ultérieurement ce snapshot ; les versions publiées ne changent pas.

Les variables restent **locales en mémoire et non enregistrées**, même après
enregistrement/publication du graphe. Quitter la page, changer de tenant ou
recharger les perd. UMB-2 terminera la persistance canonique dans des fragments
avec un objectif explicite. Aucun modèle incomplet à objectif fictif n'est créé.

Les champs encore non ajoutés dans un formulaire ne constituent pas une ligne
du brouillon. Les corrections avant enregistrement se font depuis les boutons
des lignes locales. Les départements déjà enregistrés sont affichés comme tels ;
ce parcours n'invente pas une API pour les renommer ou les supprimer.

## Permissions et erreurs

La création d'un nouvel espace suit la politique existante pour les comptes
authentifiés ; son créateur reçoit ADMIN du serveur pour ce nouvel espace.
Cela ne donne aucun droit dans un autre tenant. Dans l'espace actif : ADMIN
enregistre les départements ; ADMIN/BUILDER préparent et enregistrent les graphes ;
ADMIN/APPROVER peuvent publier les versions DRAFT depuis les vues autorisées.
VIEWER reste en consultation.

Unités reconnues du Brain : `unit`, `hour`, `minute`, `EUR`, `kg`, `1`, etc.
Les produits/quotients autorisés suivent sa grammaire. Saisir les décimaux avec
un point, éventuellement en notation scientifique ; ils restent textuels.
Les bornes vides signifient non borné. Les variables discrètes nécessitent des
bornes entières ; BINARY est sans dimension et borné dans [0,1].

La confirmation de provenance satisfait la déclaration approved du document,
sans simuler une publication ou l'accord d'un autre acteur. Le serveur rejette
unités invalides, références inconnues, départements hors graphe/registre,
périmètres incohérents, capacités négatives et préparations de variables invalides.
Une validation de structure n'est pas une preuve de faisabilité ou d'optimalité.

Après une réponse perdue : actualiser le registre pour organisation/département.
Pour un graphe, conserver le document figé et utiliser **Réessayer le même
enregistrement** ; le serveur réutilise la même clé/version/contenu. Une version
déjà occupée par un contenu différent exige une nouvelle version explicite et
une nouvelle validation. Aucun retry automatique ou purge.

## Contrats

- POST `/api/v1/organizations`, GET `/organizations/{org}`.
- GET/POST `/organizations/{org}/departments`, GET `/memberships` du même tenant.
- POST `/organizations/{org}/project-builder/validate` : `{document: GraphCreate,
  variables: [{name, variable: Variable}]}` ; réponse canonique en lecture seule.
- POST `/organizations/{org}/graphs`, GET `/graphs/{id}`.
- POST `/organizations/{org}/graphs/{id}/publish` après confirmation autorisée.

Les chemins abrégés ci-dessus restent sous `/api/v1`. Les membres sont sélectionnés
sans attribution de rôle. Aucun endpoint de résolution, modèle, scénario ou NVIDIA
n'est appelé par ce parcours.

Choix détaillés : [ADR 0017](decision-records/0017-universal-project-builder-foundations.md).
Preuves et captures : [validation UMB-1](validation-umb-1.md).
