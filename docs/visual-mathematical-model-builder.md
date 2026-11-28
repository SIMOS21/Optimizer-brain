# Construire son modèle mathématique — UMB-2

Lancement API/Studio et comptes : [guide Studio](studio-phase-4b.md).
Le worker se lance séparément avec `python -m brain.platform.worker`.
Aucune nouvelle migration ou dépendance. NVIDIA n'est pas nécessaire.

Dans l'organisation choisie, ouvrir **Construire mon modèle mathématique**,
ou `/organizations/{org}/model-builder?graph={snapshot_id}`.

1. Choisir le graphe et vérifier son identité, version, snapshot et état.
   Un DRAFT nécessite sa publication par ADMIN/APPROVER via la page existante.
2. Saisir l'identité du modèle, sa version, le contexte de référence et la source
   des fragments. Ajouter les variables scalaires (nom local, identifiant,
   département, domaine, bornes et unité). BINARY utilise [0,1], unité 1.
3. Ajouter les imports nécessaires dans chaque département consommateur :
   variable d'un autre département ou paramètre partagé du graphe. Le propriétaire,
   l'unité et la version sont montrés avant ajout. L'import n'édite pas la déclaration.
4. Ajouter les consommations : département, ressource autorisée, identifiant,
   provenance et termes avec coefficients/unités explicites. Les paramètres de
   capacité restent ceux du graphe publié. Une arête seule n'ajoute aucun terme.
5. Ajouter les contraintes HARD : département, termes, opérateur, RHS numérique
   ou paramètre importé, unité, source et version. La ligne affichée immédiatement
   est une transcription de la saisie ; seule la compilation serveur la valide.
6. Définir l'objectif global unique MAX/MIN, unité, propriétaire, termes et
   provenance. Ne pas confondre cet objectif avec un gain économique.
7. Confirmer les déclarations de provenance, puis **Valider et compiler sans
   résoudre**. Relire contraintes, variables, paramètres, traces et empreintes
   réellement renvoyés par le serveur. Une compilation n'établit pas la faisabilité.
8. Confirmer **Enregistrer le modèle DRAFT**. La version est créée puis relue.
   Une réponse perdue impose la répétition explicite du même document figé.
   Aucun retry automatique, nouvel identifiant ou écrasement n'est déclenché.
9. Publier séparément avec confirmation ADMIN/APPROVER, puis ouvrir ce modèle
   dans Optimization Center. Le lancement est une autre action confirmée :
   worker, limites, idempotence et vérification indépendante existants.

Les lignes sont modifiables/retirables avant sauvegarde. Les champs encore
non ajoutés ne font pas partie du modèle. Une modification invalide la preview
et sa confirmation. Les versions déjà enregistrées sont immuables.

Les préparations UMB-1 ne sont pas dans les graphes : elles ne sont pas restaurées.
Le formulaire et les libellés métier des variables restent en mémoire ; quitter,
actualiser les graphes ou changer de tenant/graphe perd ce travail local. Une
écriture déjà reçue peut avoir persisté malgré l'abandon de la page : consulter
les versions existantes avant de recréer une identité après incident.

La version du modèle est aussi la version des nouveaux fragments. Si elle change
après des imports de variables, les imports doivent être revus explicitement.
Les départements, ressources, unités et capacités publiés ne sont pas édités ici.

## Contrats et contrôles

Nouvelle route sécurisée : POST
`/api/v1/organizations/{org}/model-builder/preview`.
Entrée : ModelCreate `{graph_snapshot_id, model: OrganizationModel}`.
Sortie ModelPreview : organisation, identité/empreinte du graphe, content_hash,
scope COMPILED_NOT_SOLVED et CompositionDocument canonique. Lecture seule,
ADMIN/BUILDER, même contrôle de composition et de filiation que l'enregistrement.

Routes réutilisées sous `/api/v1/organizations/{org}` : GET graphes/détail,
POST `/model-versions`, GET `/model-versions/{id}`, POST publication et routes
de jobs/runs existantes. Graphes, fragments et paramètres exacts requis.
Publication : ADMIN/APPROVER ; VIEWER reste en lecture seule. La propriété
déclarative des fragments ne crée pas de droit supplémentaire.

Pas de code libre ni JSON requis. Les nombres décimaux gardent leur texte exact.
Les erreurs serveur refusent références, unités, versions, bornes, doublons et
sources non confirmées. Les réponses tardives d'un autre contexte sont ignorées.

Périmètre : coefficients et bornes scalaires numériques, RHS numérique ou
paramètre partagé importé. Pas de nouveaux paramètres locaux, indices, SOFT ou
multiobjectif. [ADR 0018](decision-records/0018-visual-mathematical-model-builder.md),
[validation et captures](validation-umb-2.md).
