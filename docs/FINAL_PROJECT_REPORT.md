# Rapport final de validation locale — Optimization Brain

Date de validation : **3 décembre 2026**. Les contrôles ont été exécutés sur
`feature/umb-3-data-draft-workspace`, base HEAD `11e3841` et son arbre de travail,
avant la création du commit de livraison; ils ne constituent pas une CI GitHub.

## Verdict

- **READY FOR LOCAL DEMO**
- **NOT READY FOR CONTROLLED STAGING** — le staging actif est à la migration
  0009 tandis que le code local est à 0010; aucun HTTPS n'est validé.
- **NOT READY FOR PRODUCTION** — exploitation, HTTPS, supervision et validation
  opérationnelle de production ne sont pas démontrés.

## Checklist des exigences finales

| Exigence | État | Preuve / limite |
|---|---|---|
| Brain hors ligne, solveur et vérification indépendante | COMPLETE | pytest complet; benchmarks usine 4100, université 17, hôpital 1, projet 5, tous `OPTIMAL` avec plan vérifié |
| UMB-3 import, snapshots, brouillons et isolation | COMPLETE localement | pytest, Vitest et Playwright complets; code conservé sur la branche locale |
| Gouvernance NVIDIA dynamique par organisation | COMPLETE pour fournisseur simulé | Playwright admin : activation/désactivation, exports permis/refusés, révocation, rôles, quotas/isolation et réponse tardive; aucun appel NVIDIA hébergé |
| Phase 5C Sensitivity Lab | COMPLETE pour critères locaux testés | PostgreSQL, worker réel, variations, résultats vérifiés, diagnostics, idempotence, permissions, `INFEASIBLE`/`TIME_LIMIT` et parcours Playwright |
| Phase 6A multiobjectif/Pareto | COMPLETE pour parcours testés | points calculés côté API, vérifiés et affichés après validation; E2E Pareto réussi |
| Phase 6B CP-SAT et planification | PARTIAL | adaptateur entier/binaire et vérificateur testés; planification/calendriers spécialisés et E2E complet manquent |
| Phase 7 propositions IA et approbation | PARTIAL | accord propriétaire puis création DRAFT par APPROVER et publication séparée testés; redémarrage du processus API non exercé dans cette campagne |
| Phase 8 templates et benchmarks | PARTIAL | quatre templates présents et duplication DRAFT/permissions testées; résolution E2E d'un modèle issu d'un template à ajouter |
| Sauvegarde/restauration isolée | COMPLETE pour l'essai dédié | restauration antérieure vers `optimizer_brain_restore_test`; migration, identités, modèles, runs, empreintes et permissions vérifiés |
| Staging contrôlé, TLS et migration courante | BLOCKED | stack active répond, mais reste en 0009 et ne sert que HTTP; aucun redémarrage/migration du staging actif effectué |
| UX et accessibilité transversales | PARTIAL | E2E Chromium sur plusieurs largeurs et rôles; parcours exhaustif de chaque route, Safari/Firefox et certification WCAG non démontrés |
| Déploiement et exploitation de production | NOT IMPLEMENTED | aucun déploiement public, HTTPS, supervision production ou exercice de reprise de production |

## Résultats de validation

| Suite / contrôle | Résultat |
|---|---|
| Pytest complet, PostgreSQL réel | **869 passed, 13 skipped**, 613.91 s |
| Vitest | **334 passed**, 25 fichiers |
| Playwright complet | **115 passed**, 7.3 min, base E2E PostgreSQL dédiée et worker réel |
| Ruff | Passé sur `brain` et `tests` |
| mypy | Passé, 76 fichiers |
| Migrations PostgreSQL | Round-trip Alembic `base → head` réussi dans la base dédiée `optimizer_brain_test`; inclut 0008–0010 |
| TypeScript | `tsc -b` passé |
| ESLint | Passé |
| Build frontend | Passé; avertissement Vite non bloquant sur `use no memo` dans `react-compiler-runtime` |
| API / Studio staging | HTTP 200 / HTTP 200; PostgreSQL conteneur sain |
| Benchmarks | usine `4100`, université `17`, hôpital `1`, projet `5`; `OPTIMAL`, plan vérifié, portée limitée aux tolérances du solveur |

Les goldens usine et université sont aussi parcourus dans les tests UI. Le golden
collectif UMB-2 (`allocation=3`, objectif MIN `6 EUR`) avait été vérifié dans
une validation antérieure; il n'est pas produit par le script de benchmarks de
ce gate. Pareto et CP-SAT ont des tests ciblés; l'E2E final confirme le parcours
Pareto, mais pas un parcours d'horaires CP-SAT.

### Correctifs de securite pre-livraison

La revue pre-commit a identifie puis corrige deux limites qui n'etaient pas
couverts par le quality gate precedent :

- CP-SAT refuse maintenant les variables entieres sans deux bornes finies, et
  l'adaptateur revalide ses capacites avant tout appel direct au solveur. Il ne
  peut donc plus certifier l'optimum d'un modele artificiellement borne.
- L'endpoint epsilon de la plateforme exige une authentification Bearer et
  limite a une exploration simultanee par processus. La requete est rejetee en
  422 si la somme des limites configurees depasse 120 secondes. La route de
  developpement local reste distincte, mais partage la validation de budget.

Verification de ces correctifs : **113 tests passes**, 22 variantes PostgreSQL
deliberees exclues de cette execution; Ruff cible, mypy (76 fichiers) et
TypeScript passent. Les URLs de test PostgreSQL dediees n'etaient pas configurees
pour cette reprise. Les 869 tests du quality gate precedent restent donc le
resultat complet anterieur, pas une validation PostgreSQL de ces correctifs.

### Tests ignorés

Les **12** skips suivants sont des variantes SQLite dont le comportement exige
PostgreSQL; leurs chemins PostgreSQL ont été exécutés dans la suite :

- `tests/test_explanations_api.py:281` : sérialisation inter-processus.
- `tests/test_formulation_api.py:311` : verrou de concurrence par organisation.
- `tests/test_optimization_jobs.py:89, 110, 172, 201, 247, 279, 448, 502` :
  file/RLS, worker, `SKIP LOCKED`, transitions concurrentes, timeouts, bail,
  soumissions concurrentes et régression de flush RLS.
- `tests/test_sensitivity_lab.py:278, 336` : statuts solveur et worker réel.

Le 13e skip est `tests/test_studio_e2e.py:85`, car la sémantique POSIX
`TIME_WAIT` n'est pas disponible sous Windows. Ces skips ne sont pas présentés
comme des validations réussies. Pytest a également émis deux avertissements de
dépendances (`CallSpec2` et `starlette.testclient`/`httpx`).

## Staging, sécurité et préservation

Le staging Docker déjà actif répond sur API et Studio; PostgreSQL est `healthy`.
Il demeure en migration `0009_sensitivity_studies`, alors que la tête locale
inclut `0010_constraint_assistant_proposals`. Son proxy Studio sert HTTP, sans
HTTPS/TLS validé. Pour préserver l'environnement actif, aucune migration,
recréation de conteneur ou opération sur ses volumes n'a été effectuée.

Les tests PostgreSQL de cette campagne sont strictement dirigés vers
`optimizer_brain_test`; les parcours navigateur utilisent la base E2E dédiée.
Une restauration isolée avait été validée séparément vers
`optimizer_brain_restore_test`. Le rôle runtime `brain_app` observé sur le
staging n'est ni superuser ni `BYPASSRLS`; des vérifications antérieures ont
confirmé RLS forcée sur les tables NVIDIA/Sensitivity.

Le scan des 500 dernières lignes des logs API, worker, Studio et PostgreSQL n'a
trouvé aucun motif reconnaissable de credential. L'inspection des configurations
d'images locales n'a pas révélé de variable sensible intégrée. Ces contrôles
ciblés ne sont pas une attestation cryptographique de l'absence de secrets dans
toutes les couches ou tous les logs historiques. Aucun fournisseur NVIDIA
hébergé n'a été appelé.

Le fichier non suivi `tatus` conserve son empreinte connue; `.local/`, les bases,
la sauvegarde, secrets, modèles, snapshots, scénarios et historiques n'ont pas
été supprimés. Au moment du gate local, aucun fichier n'était staged. Le statut
ultérieur de livraison doit être lu dans l'historique Git de la branche.

## Actions nécessaires avant de relever le verdict

1. Tester le workflow d'approbation après un redémarrage réel de l'API sur une
   base isolée et ajouter le parcours modèle-du-template → résolution vérifiée.
2. Construire un staging distinct avec migration 0010, HTTPS, worker,
   authentification et smoke tests sans toucher au staging actif.
3. Compléter les parcours CP-SAT de planification, l'audit UX de toutes les
   routes et les navigateurs non Chromium disponibles.
4. Répéter backup/restore sur la révision finale et documenter monitoring,
   secrets, reprise et sauvegardes avant toute qualification de production.

Détails de continuité : [progression locale](finalization/LOCAL_PROGRESS.md),
[validation de la Phase 5C](finalization/validation-phase-5c.md) et
[audit/traçabilité](finalization/audit-and-traceability.md).
