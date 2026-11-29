# UMB-3 — Données et reprise des projets

Le Studio ajoute **Données de mon projet**, accessible dans chaque organisation
à `/organizations/{id}/data`. Le Brain fonctionne toujours hors ligne et sans LLM.

## Parcours

1. Créer l'organisation et ses départements avec le constructeur de structure.
2. Enregistrer le graphe DRAFT, puis le faire publier par ADMIN/APPROVER.
3. Dans Données, choisir cette structure publiée et un CSV UTF-8.
4. Lire ses colonnes, choisir Paramètres / Variables / Capacités, puis associer
   explicitement les colonnes et l'unité. Les capacités désignent des ressources
   existantes. Les domaines de variables sont CONTINUOUS, INTEGER, BINARY.
5. Renseigner identifiant, version et source ; valider les lignes. Corriger les
   erreurs avant de confirmer le mapping et créer le snapshot immuable.
6. Sélectionner les snapshots de la même structure, une nouvelle version de
   graphe et un libellé de données. Prévisualiser les valeurs, confirmer, créer
   le graphe DRAFT. Le graphe d'origine n'est pas modifié.
7. Publier ce graphe séparément. Ouvrir le constructeur mathématique ; copier
   explicitement ses variables préparées, puis définir imports, consommations,
   contraintes et objectif. Les variables liées doivent correspondre exactement
   au snapshot. Aucun terme mathématique n'est inventé depuis la carte.
8. Compiler, enregistrer le modèle DRAFT, publier, puis lancer explicitement la
   résolution dans l'Optimization Center. Le worker et la vérification restent
   ceux des phases précédentes.

Exemple de CSV de paramètres, unité `unit`, mapping `id → code`, `value → amount` :

```csv
code,amount
demand,3
```

Exemple de variables, unité `unit`, mapping explicite des six colonnes :

```csv
code,label,team,domain,low,high
allocation,Allocation synthétique,atelier,CONTINUOUS,0,4
```

Le département `atelier` doit déjà appartenir au graphe source. La source,
l'unité et la version sont saisies séparément, sans déduction depuis le fichier.
Un CSV seul ne peut pas remplacer ou supprimer une contrainte.

## Sauvegarder les formulaires

Les deux constructeurs proposent **Enregistrer mon brouillon privé**. Cette
sauvegarde conserve aussi les champs encore invalides/inachevés, les libellés
métier et l'étape. Après reconnexion, choisir le même espace et, pour un modèle,
le même graphe ; utiliser **Reprendre … (révision …)**. Aucune case de consentement
ni validation n'est reprise. Une compilation et les publications restent requises.

En cas de réponse perdue, **Réessayer le même enregistrement** conserve son
identité et son contenu. En cas de conflit concurrent, actualiser et reprendre
la révision serveur ou préparer explicitement une copie comme nouveau brouillon.
Les anciennes révisions restent lisibles par leur identifiant via l'API.
Une sauvegarde manuelle est nécessaire avant de quitter la page ; les saisies
postérieures à la dernière révision conservée ne sont pas garanties après fermeture.
Les formulaires d'avant création d'une organisation n'ont pas encore de périmètre
tenant et ne sont donc pas enregistrés sur le serveur.

## Contrats API sécurisés

Préfixe `/api/v1/organizations/{organization_id}`. Session Bearer en mémoire ;
aucun cookie ou jeton persistant ajouté. Contrats détaillés dans `/openapi.json`.

| Route | Effet | Rôles |
|---|---|---|
| POST `/data/csv-preview` | En-têtes, échantillon, limites ; aucune écriture | ADMIN/BUILDER |
| POST `/data/import-preview` | Validation typée exacte et empreinte | ADMIN/BUILDER |
| POST `/data/snapshots` | Confirmation puis snapshot immuable | ADMIN/BUILDER |
| GET `/data/snapshots` | Catalogue paginé sans lignes complètes | Tous les membres actifs |
| GET `/data/snapshots/{id}` | Données typées, provenance, consommateurs directs | Tous les membres actifs |
| POST `/data/graph-preview` | Préparation explicite, sans écriture | ADMIN/BUILDER |
| POST `/data/graphs` | Graphe DRAFT + liens + audit atomiques | ADMIN/BUILDER |
| GET `/graphs/{id}/data-snapshots` | Snapshots liés à ce graphe | Tous les membres actifs |
| POST `/workspaces` | Révision privée avec CAS et mutation idempotente | ADMIN/BUILDER |
| GET `/workspaces` | Dernières révisions privées, pagination | Auteur membre actif |
| GET `/workspaces/{revision_id}` | Révision privée immuable exacte | Auteur membre actif |

La classification PRIVATE ne cache pas les données aux membres autorisés de
l'organisation ; elle n'autorise aucun export externe. Les brouillons, eux,
sont privés à leur auteur, y compris vis-à-vis des autres administrateurs API.

## Installation et garanties

Migration Alembic `0007_workspace`, additive après `0006_5b2` ; appliquer avec
le rôle de migration configuré comme en Phase 4A, puis redémarrer API et worker.
Ne pas réinitialiser les bases de démonstration. Voir [ADR 0019](decision-records/0019-bounded-data-and-private-form-revisions.md)
pour les limites, la RLS, les algorithmes, l'immutabilité et le risque du downgrade.

Limites explicites : CSV uniquement, 2 MiB, 5 000 lignes (1 000 variables), 64
colonnes, cellule 2 048 caractères ; snapshot normalisé 1 MiB ; catalogue
100 MiB/organisation ; formulaire 256 KiB, 256 révisions, quota privé 10 MiB.
Les listes utilisent des pages, jamais une récupération implicite de tout le
catalogue. La copie de préparations privées dans le modèle lit actuellement la
première page de 20 brouillons ; les plus anciens restent repris dans leur
constructeur via sa pagination.

Ce lot n'assouplit aucune règle publiée. Pour changer des paramètres déjà
consommés par un modèle publié ou une structure de scénario, utiliser les
politiques du Scenario Lab. Les goldens et historiques ne sont pas migrés vers
de nouveaux payloads. Aucune disponibilité NVIDIA ni aptitude de production
n'est déduite de ces tests.
