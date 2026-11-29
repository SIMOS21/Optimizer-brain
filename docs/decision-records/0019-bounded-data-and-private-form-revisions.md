# ADR 0019 — Données bornées et révisions privées de formulaires

Date : 2026-11-29. Statut : proposé, lot A / UMB-3.

## Contexte

UMB-1 prépare une structure et des variables ; UMB-2 compile des formulations
linéaires exactes. Leurs formulaires étaient volatils. `data_snapshot_id` est
un libellé historique, pas une clé étrangère vers un catalogue de fichiers.
Le remplacer casserait les anciens modèles et leur reconstruction.

## Décision

Trois tables additives, migration `0007_workspace` : `data_snapshots`,
`graph_data_snapshots`, `workspace_revisions`. Aucun changement de DSL, IR,
HiGHS, vérificateur, run ou payload mathématique historique.

### Import CSV

CSV UTF-8, séparateur explicite, décodage base64 strict, limites 2 MiB,
5 000 lignes (1 000 variables), 64 colonnes, 2 048 caractères/cellule.
Une lecture sans mapping permet de choisir les colonnes ; la validation
typée suivante ne déduit aucun type, unité, propriétaire ou coefficient.
Une cellule est du texte, jamais une formule, un chemin ou une expression.
Les nombres utilisent les contrats `Number` existants (`Decimal`) puis
`Fraction` pour domaines et plages : aucune conversion binary64 à l'import.
L'algorithme parcourt le fichier et ses champs, avec index de références et
ensembles d'identifiants ; coût O(octets + lignes × champs + ressources).
Les erreurs affichées sont bornées à 500 ; le compte total reste exact.

La confirmation est liée par empreinte au fichier, mapping, version, source,
graphe exact, auteur et organisation. Le serveur revalide avant insertion.
La confirmation exige le booléen JSON `true` : le nombre `1` n'est pas accepté
comme substitut, même si `Literal[True]` seul le permet dans Pydantic.
Le snapshot conserve seulement les colonnes retenues sous forme typée,
en-têtes, mapping, qualité, empreinte du fichier et provenance ; ni base64
ni échantillon brut. Classification PRIVATE, sans consentement NVIDIA.
Snapshot normalisé limité à 1 MiB ; catalogue limité à 100 MiB/organisation,
contrôlé en octets sous verrou organisationnel.

### Consommation et immutabilité

La préparation explicite copie les données dans un nouveau graphe DRAFT,
avec liens SQL aux snapshots. Les variables restent des préparations :
aucune relation visuelle ne devient une équation. Graphes puis modèles doivent
être publiés séparément selon les rôles existants. Le compilateur reste seul
responsable des équations et unités.

Les déclarations de paramètres et variables d'un modèle consommateur doivent
correspondre exactement à celles des snapshots liés. Les consommateurs directs
se déduisent des liens et des FK immuables modèle → graphe ; une table de liens
modèle redondante ne serait pas une source de vérité supplémentaire utile.
« Consommé » signifie déclaré, pas nécessairement utilisé dans l'objectif.
Les scénarios gardent leur propre filiation existante ; le catalogue n'annonce
pas de dépendance indirecte qui n'aurait pas été reconstruite.

Une structure déjà issue d'un import n'est pas réimportée implicitement :
repartir de la structure originale et sélectionner tous les snapshots voulus.
Un changement d'unité est refusé, même dimensionnellement convertible.
Un graphe de scénario gouverné ne peut pas être recopié par ce parcours.
Modifier les paramètres d'un graphe déjà utilisé par un modèle publié exige
la politique de scénario existante ; ce catalogue ne relâche aucune règle.

Les triggers interdisent UPDATE/DELETE des nouvelles tables. Un lien de données
ne peut plus être ajouté après publication du graphe ou création d'un modèle.
Création graphe + liens + audit dans la même transaction, sans commit interne.
Les hashes détectent une incohérence ; ce ne sont pas des signatures contre
un administrateur SQL capable de réécrire toutes les preuves.

### Formulaires privés

Contrats fermés `STRUCTURE_FORM` et `MATH_FORM`, version UMB3.1. Champs partiels
autorisés comme textes bornés, y compris `-`, sans validation mathématique
prématurée. Listes, métadonnées, éditeurs inachevés, libellés et étape conservés.
Un formulaire mathématique épingle le graphe exact. Aucun jeton, consentement,
résultat de validation, publication ou demande de job n'est sérialisé.

Révisions append-only, auteur issu exclusivement de la session. RLS forcée :
organisation ET `brain.user_id` transactionnel fourni par le serveur authentifié.
Même ADMIN ne lit pas le formulaire privé d'un autre utilisateur via l'API.
Le rôle SQL runtime reste une autorité de confiance, comme pour la RLS existante.
Lecture privée possible pour les membres actifs ; écriture ADMIN/BUILDER.

Comparaison révision/empreinte sous verrou, avec `mutation_id` lié au contenu.
Une répétition retourne la révision d'origine, même si une révision ultérieure
existe : l'UI ne l'appelle jamais « dernière version ». Conflit 409 sans écraser.
Limites : 256 KiB/révision, 256 révisions/brouillon, 10 MiB/utilisateur/organisation.
La copie vers une nouvelle identité est explicite, sans suppression de l'ancien.

Sauvegarde manuelle visible et reprise après reconnexion ; pas d'autosauvegarde
ou de stockage navigateur. Une réponse perdue réutilise exactement la demande
initiale ; les saisies ultérieures restent en mémoire jusqu'à l'enregistrement
suivant. Les réponses tardives sont ignorées au démontage et changement de tenant.
Les éditeurs à valeurs initiales dérivées sauvegardent tout leur état afin de
préserver aussi les champs préremplis non retouchés.

## Migration et limites

Monter les migrations avec le rôle migrateur avant de démarrer API et worker ;
ils refusent une révision différente. Aucun reset de base existante. La migration
est additive ; son downgrade supprime **les trois nouvelles tables et leur
contenu**, pas les tables historiques. Ne pas l'utiliser en exploitation pour
revenir à l'ancien binaire sans sauvegarde et procédure de récupération vérifiée.
Les essais de downgrade sont réservés à des bases jetables dédiées.

XLSX, import incrémental dans un graphe déjà préparé, édition générique des
contraintes par fichier, export NVIDIA et purge des anciennes révisions ne font
pas partie de ce lot. Une donnée validée ne garantit ni faisabilité ni support
des grandes valeurs par le backend numérique ; ces contrôles restent ultérieurs.
