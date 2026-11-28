# ADR 0018 — Construction visuelle de vrais modèles et preview sans écriture

Date : 2026-11-28. Statut : adopté pour UMB-2.

## Base et besoin

PR #17 fusionnée ; main `0108fe34ad889fae05003d214be4370cc4cda695`,
[CI 46184137812](https://github.com/SIMOS21/Optimizer-brain/actions/runs/46184137812)
réussie avant développement. Branche dédiée
`feature/umb-2-visual-mathematical-model-builder`. `tatus` non suivi préservé,
un seul worktree, aucun changement suivi à écraser. AGENTS, spécification,
roadmap, guide UMB-1, ADR 0017 et contrats réels examinés.

UMB-1 enregistre des graphes, sans fragments ni variables persistées. Le kernel
et le compositeur savent déjà déclarer des variables scalaires, des imports
versionnés, ResourceUse, contraintes HARD et un objectif global. ModelCreate
exige un graphe PUBLISHED exact. Il n'est pas nécessaire d'ajouter une grammaire,
un solveur, une migration ou une table de brouillons.

## Décision

Ajouter une route React paresseuse `/organizations/{org}/model-builder`.
Le graphe est choisi parmi les snapshots du tenant autorisé ; les versions DRAFT
restent visibles avec explication et lien vers la publication existante.
Seul un graphe publié ouvre le formulaire mathématique pour ADMIN/BUILDER.

Six étapes après ce choix : variables/imports, consommations, contraintes HARD,
objectif, compilation, DRAFT/publication. Chaque ligne locale est ajoutée,
corrigée ou retirée explicitement. Aucune récupération fictive des préparations
UMB-1. Les libellés de variables restent des métadonnées UI locales, hors DSL.

L'assemblage TypeScript remplit OrganizationModel sans calcul mathématique :
un fragment par département, identifiant du fragment = identifiant du département,
version des fragments = version du modèle saisie explicitement. Les versions
d'organisation et de département viennent du graphe choisi. Chaque variable
figure uniquement dans son fragment propriétaire. Les coefficients sont saisis,
jamais déduits d'une arête USES_RESOURCE ou d'un nom de ressource.

Les VariableImport et ParameterImport nécessitent une action explicite :
département importateur, identifiant, propriétaire, unité et version sont affichés.
Changer la version d'un fragment ne réécrit pas silencieusement ses imports :
ils doivent être revus/recréés. Les contraintes et consommations n'offrent que
les variables déclarées/importées dans ce fragment. Le compositeur reste
l'autorité et rejette aussi les références malveillantes ou devenues invalides.
L'objectif global peut référencer les variables déclarées, selon le contrat
existant, sans modifier leurs déclarations ni leurs règles propriétaires.

## Contrat de preview et identité

POST `/api/v1/organizations/{org}/model-builder/preview` prend ModelCreate.
Authentification et rôles identiques à la création. `service.prepare_model`
extrait exactement le contrôle auparavant effectué dans create_model :
tenant, lecture du graphe avec empreinte vérifiée, composition, graphe publié
et paramètres identiques, organisation, protection de filiation des scénarios.
La création appelle le même contrôle sous verrou d'organisation ; son paramètre
interne existant allow_draft_graph pour les scénarios n'est jamais exposé en HTTP.

La preview n'écrit ni modèle, ni audit, ni run, ni job. Elle retourne le
CompositionDocument canonique, les identités/empreintes du graphe et du contenu,
et `validation_scope=COMPILED_NOT_SOLVED`. Les erreurs de composition n'exposent
qu'un code fermé, sans prompt, exception brute ou texte utilisateur réfléchi.
Les autres routes gardent leur contrat d'erreur existant.

L'écran relit les équations DSL réellement composées et leur provenance via
ModelInspector existant. La transcription immédiate des formulaires est
explicitement qualifiée de saisie non compilée. Le JSON source/IR est réservé
au mode expert dans le constructeur. Aucune substitution, somme, conversion
d'unité, marge ou résultat n'est calculé dans React.

## Nombres et garanties

Bornes, coefficients et RHS restent textuels jusqu'à Pydantic/Number. Le
compositeur et le kernel existants assurent unités, références, agrégation et
arithmétique rationnelle de l'IR. Les patterns Decimal de sortie Term.coefficient
et Constraint.rhs acceptent désormais la notation scientifique finie réellement
émise par Pydantic, comme Parameter/Variable depuis UMB-1. Aucune modification
des entrées, de la précision ou du moteur. NaN et Infinity restent interdits.

Une compilation réussie n'est ni une preuve de faisabilité, ni un résultat
d'optimisation. Le lancement ultérieur utilise le worker/HiGHS et le vérificateur
indépendant existants, avec leurs tolérances et statuts réellement enregistrés.

## Persistance, permissions et répétitions

La confirmation d'enregistrement fige la source canonique renvoyée par preview,
puis POST /model-versions et GET du modèle vérifient contenu, graphe et empreinte.
L'idempotence organisation/clé/version/contenu et l'atomicité existantes sont
conservées. Après réponse perdue ou relecture incertaine, seul le même document
peut être répété explicitement. Un refus définitif avant tout accusé et toute
répétition incertaine permet la correction et impose une nouvelle compilation.

Verrou synchrone, AbortController et ticket de montage empêchent doubles clics
et affichage tardif. Le changement de tenant/graphe détruit le brouillon local ;
une requête déjà reçue par le serveur peut avoir écrit, ce qui est annoncé.
La session reste en mémoire. Les paramètres locaux de liens profonds sont
conservés à la connexion ; aucune URL externe de redirection n'est acceptée.

Publier est une seconde action confirmée ADMIN/APPROVER. L'identité, l'empreinte
et le document de la réponse sont vérifiés. Le lien vers Optimization Center
présélectionne uniquement un modèle appartenant au catalogue PUBLISHED du tenant.
Aucun job à la sauvegarde/publication/navigation : confirmation de lancement
existante obligatoire.

Les droits actuels sont par tenant : BUILDER crée de nouvelles versions globales,
la responsabilité déclarative d'un département n'est pas une ACL supplémentaire.
Le booléen approved est une déclaration explicite de provenance, pas une
signature d'un propriétaire authentifié. La publication reste l'accord audité
prévu par le serveur. UMB-2 n'ajoute ni délégation ni contournement de RBAC/RLS.

## Limites

Variables scalaires, bornes numériques, coefficients numériques, RHS numérique
ou paramètre partagé explicitement importé. Pas d'indices, nouveaux paramètres
locaux, SOFT, multiobjectif ou reprise persistante d'un formulaire inachevé.
Le modèle DRAFT final est réellement persisté avec toutes ses équations.
Pas de modification du kernel, HiGHS, vérificateur, migrations ou NVIDIA 7A/7B.
Aucun appel NVIDIA hébergé, politique NVIDIA dynamique, 5C ou 6.
