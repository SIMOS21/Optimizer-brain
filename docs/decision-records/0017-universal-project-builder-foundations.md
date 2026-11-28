# ADR 0017 — Création visuelle de structure et préparation locale des variables

Date : 2026-11-28. Statut : adopté pour UMB-1.

## Audit et base

Base `990ddd05a6fa4cc375ec84deff4922da7f8ee1da`, PR #16 fusionnée,
CI main 46161255206 réussie. Aucun changement suivi local, un seul worktree,
`tatus` non suivi préservé. Branche `feature/umb-1-universal-project-builder`.
La politique NVIDIA multi-tenant dynamique annoncée n'existe ni dans les
branches présentes ni dans un stash ; l'utilisateur confirme qu'elle est
prévue pour une phase distincte. Aucune dépendance UMB-1 à ce travail.

Les API sécurisées savent déjà créer organisations/départements et snapshots
GraphCreate, mais leur interface demande du JSON pour démarrer un graphe.
Le modèle complet OrganizationModel exige un objectif et des fragments. Le
registre Department et DepartmentNode.owner_id décrivent deux responsabilités
différentes : responsabilité authentifiée en base et identité descriptive.

## Décision

Ajouter deux routes React paresseuses : `/projects/new` et
`/organizations/{org}/project-builder`. Le premier écran crée un espace ou
réutilise un espace autorisé. Le second déroule sept étapes : organisation,
départements, ressources/capacités, relations, variables locales, prévisualisation,
validation/enregistrement. Thème UX V2 et GraphCanvas existants conservés ; les
graphes enregistrés restent consultés par OrganizationMap et GraphPage.

Les organisations et départements sont enregistrés par actions explicites
distinctes. Le retour arrière ne prétend pas les annuler. Aucun endpoint de
suppression ou d'édition du registre n'est inventé. Les champs sont corrigeables
avant leur enregistrement ; une ligne de ressource/variable locale peut être
corrigée ou retirée. Les nouvelles structures n'importent aucun template métier.

Le graphe et les paramètres respectent GraphCreate. Les identifiants de paramètre
et de liaison future proposés à partir d'un identifiant de ressource sont des
clés structurelles visibles et modifiables, pas des équations. shared_with
définit un périmètre autorisé ; USES_RESOURCE et DEPENDS_ON restent explicitement
déclarés par l'utilisateur. Aucun coefficient de consommation n'est déduit.
Toutes les ressources de cette préparation restent UNMODELED, sans utilisation
ou marge calculée.

Une confirmation explicite atteste les données et leur provenance avant de
mettre les booléens déclaratifs approved à true, comme exigé par GraphCreate.
Cela ne constitue ni une publication, ni l'accord authentifié d'un propriétaire.
La publication reste une action distincte APPROVER/ADMIN avec confirmation.

## Validation sans modèle artificiel

Ajouter un POST sécurisé et sans écriture
`/api/v1/organizations/{org}/project-builder/validate` :

- Entrée : document GraphCreate et liste `{name, variable}` de préparations.
- Même contrôle de tenant/rôle ADMIN/BUILDER et même `_validate_graph` que
  l'enregistrement existant. Schémas Variable/Number et parse_unit du kernel.
- Préparation limitée aux variables non indexées à bornes scalaires : références
  de département, unicité, ordre des bornes, bornes entières des domaines discrets,
  unité sans dimension et domaine [0,1] pour BINARY, avec Fractions exactes.
- Sortie : portée STRUCTURE_AND_VARIABLE_PREPARATION, document canonique,
  empreinte du graphe seul, variables normalisées, LOCAL_ONLY et UNMODELED.

Le kernel n'expose pas de validateur public autonome des domaines sans objectif.
La frontière applicative contrôle donc explicitement ces invariants limités,
sans appeler ses classes privées, fabriquer un objectif ou annoncer une
compilation. UMB-2 devra compiler le vrai modèle complet. Les noms explicatifs
restent associés à la préparation, pas ajoutés aux champs du DSL.

L'empreinte document_hash concerne le graphe/paramètres uniquement. Ce n'est
pas une empreinte de modèle incluant les variables locales. Celles-ci restent
en mémoire jusqu'au départ de la page ; aucune table, stockage navigateur ou
persistance serveur de fragments n'est ajouté. Cette limite est visible à la
saisie, au résumé et après enregistrement.

## Exactitude et répétitions

Les capacités et bornes sont saisies et envoyées comme chaînes. La validation
renvoie le document normalisé et ordonné qui sera envoyé au POST /graphs.
Cela évite un faux conflit à la relecture pour `1e2`/`1E+2`, les espaces de
libellé ou l'ordre des départements. Deux motifs de sortie Decimal Pydantic
excluent à tort la notation scientifique effectivement sérialisée. Le client
accepte cette notation dans Parameter-Output.value et Variable-Output.lb/ub,
comme il le faisait déjà pour les tolérances de vérification. Les entrées,
unités, valeurs et validations mathématiques ne sont pas relâchées ; aucun
nombre n'est converti en flottant JavaScript.

Les mutations ont un verrou synchrone, un AbortController et un ticket invalidé
au démontage/changement de tenant. Une écriture déjà arrivée au serveur ne peut
pas être annulée par cette protection d'affichage. Une réponse perdue de création
d'organisation/département invite à relire le registre, sans créer une autre
identité automatiquement. Le graphe utilise l'idempotence existante
organisation/clé/version/contenu : document figé et répétition explicite identique
après réponse indéterminée, puis GET de relecture. Une erreur HTTP définitive
avant accusé d'enregistrement permet une correction et impose une revalidation.
Une erreur après accusé, ou pendant une répétition incertaine, conserve l'avertissement.

## Sécurité et conséquences

Les règles existantes sont conservées : tout compte authentifié peut créer un
nouvel espace dont le serveur le rend ADMIN ; ce droit n'est pas déduit du rôle
dans un autre tenant. Un VIEWER dans un espace existant ne peut y créer de
département/graphe ou publier. ADMIN enregistre les départements ; BUILDER peut
préparer un graphe avec ceux déjà présents. Le sélecteur suggère les membres
actifs ADMIN/BUILDER/APPROVER et ne change aucun rôle. Les noms des autres membres
ne sont pas inventés : l'API actuelle ne renvoie que leurs identifiants et rôles.

Aucun changement RLS/RBAC, du kernel, du compositeur, de HiGHS, du vérificateur,
des scénarios, modèles publiés ou historiques. Aucune migration ni nouvelle
dépendance. NVIDIA 7A/7B, configuration, quotas et autorisations d'export inchangés.
Le parcours fonctionne avec NVIDIA entièrement désactivé et ne fait aucun appel
hébergé. Aucune fonctionnalité UMB-2, Phase 5C ou Phase 6 n'est commencée.
