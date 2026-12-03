# Programme final — audit initial et matrice de traçabilité

Périmètre : brief « FINAL MASTER IMPLEMENTATION », lots A à H. Ce document est
un suivi de réalisation, pas une attestation de finalisation ou de production.

## Base vérifiée

PR #17 et #18 fusionnées. Main `07a14257ec9548adcfb1a42baba3f2daf825a677`.
Un seul worktree, aucun stash, aucun fichier suivi modifié initialement.
`tatus` non suivi, SHA-256
`29AE5A2C4ACCB7DC1AADC718EF108CAAECDFEFDDBDE17DE2913C4213183185F8`.
`.local/`, secrets et bases de démonstration ne sont pas réinitialisés.

La CI post-fusion [46200561442](https://github.com/SIMOS21/Optimizer-brain/actions/runs/46200561442)
n'est **pas verte** : un compteur textuel global du dashboard échoue. Python
Linux/Windows/PostgreSQL, contrats, build/lint/Vitest ont réussi. Le correctif
préalable [PR #19](https://github.com/SIMOS21/Optimizer-brain/pull/19),
`7252227`, renforce les vérifications métier d'isolation au lieu de rechercher
des chiffres dans les identifiants. Détails et incertitude sur l'élément trouvé
par l'ancien run : [revue CI](../review-master-baseline-ci.md).

Les fonctionnalités ne seront pas empilées sur une base déclarée verte à tort.
Le correctif 7252227 est maintenant validé : [push](https://github.com/SIMOS21/Optimizer-brain/actions/runs/46202158219)
et [PR](https://github.com/SIMOS21/Optimizer-brain/actions/runs/46202163181)
entièrement verts (Linux/Windows/PostgreSQL), 791 pytest/9 ignorés sur PostgreSQL,
323 Vitest, 86 Playwright et 19 assistants simulés. Main reste rouge tant que
la fusion humaine du correctif n'a pas eu lieu ; la branche A part explicitement
de la branche corrective validée.
Après validation de la correction, la PR A aura cette branche pour base explicite
tant qu'elle n'est pas fusionnée. Aucune fusion automatique.

## Inventaire initial réel

IMPLEMENTED = présent avec tests existants ; PARTIAL = sous-ensemble présent ;
MISSING = non trouvé dans les contrats/code inspectés ; BLOCKED = prérequis
extérieur effectivement non satisfait. Un test prévu n'est jamais une preuve
exécutée. Les chemins de tests ci-dessous désignent la couverture existante,
pas un succès supposé sur un SHA futur.

| ID | Exigence | État initial | Composants réels | Couverture / manque constaté | Lot |
|---|---|---|---|---|---|
| CORE-1 | DSL, unités, IR, compilation | IMPLEMENTED | brain/kernel/schema.py, compiler.py, ir.py, units.py | tests/test_kernel.py ; linéaire, un objectif | conserver |
| CORE-2 | HiGHS, statuts, bornes, tolérances | IMPLEMENTED | brain/solvers/contracts.py, highs.py, orchestrator.py | tests/test_generic_solver.py ; conversions documentées ADR 0002 | conserver |
| CORE-3 | Vérification indépendante | IMPLEMENTED | brain/kernel/verification.py, organization/reporting.py | tests/test_generic_solver.py, test_organization.py | conserver/étendre formellement en E |
| ID-1 | Organisations, membres, responsabilités | PARTIAL | platform/auth.py, service.py, models.py, CLI | test_platform.py ; provisioning privilégié, administration UI incomplète | H |
| ID-2 | Sessions, RBAC, PostgreSQL RLS | IMPLEMENTED | platform/auth.py, database.py, migrations 0001..0006 | test_platform.py, test_controlled_scenarios.py ; rôle SQL runtime de confiance | préserver tous lots |
| UMB-1 | Structure visuelle et graphe | IMPLEMENTED | features/project-builder/, platform/project_builder.py | test_project_builder.py, project-builder.test.tsx, E2E project-builder | A pour reprise |
| UMB-2 | Modèle visuel scalaire, DRAFT, publication | IMPLEMENTED | features/model-builder/, platform/service.prepare_model | test_model_builder.py, model-builder.test.tsx, E2E model-builder ; goldens 4100/17/6 | A pour reprise/données |
| A1 | CSV, mapping, qualité par ligne | MISSING | aucun import CSV métier trouvé dans brain/frontend/migrations | parser borné, API, UI et tests à créer ; XLSX facultatif | A |
| A2 | Catalogue de snapshots et consommateurs | PARTIAL | graphe/paramètres immuables et data_snapshot_id dans les modèles | pas de catalogue de données tabulaires ni de FK de consommation dédiée | A |
| A3 | Brouillons de formulaire serveur | MISSING | UMB-1/2 utilisent useState ; DRAFT mathématique append-only distinct | aucune reprise durable des libellés/étapes/champs partiels | A |
| A4 | Workspace de projet cohérent | PARTIAL | navigation UX V2, routes structures/modèles/exécution | état d'avancement/données/reprise à relier | A/H |
| EXEC-1 | Jobs sécurisés et worker | IMPLEMENTED | platform/worker.py, job_process.py, job_child.py | test_optimization_jobs.py, test_job_process.py, E2E execution | réutiliser |
| DIAG-1 | Contradictions et saturations | IMPLEMENTED | constraint_diagnostics/, platform/diagnostics.py | test_constraint_diagnostics.py, test_diagnostics_api.py ; incomplet, pas IIS | C réutilise |
| SCEN-1 | Copies et changements autorisés | IMPLEMENTED | platform/scenarios.py, change_policies.py, scenario_changes.py | test_scenarios.py, test_controlled_scenarios.py ; SET numérique sous politique | C réutilise |
| SCEN-2 | Comparaisons revérifiées | IMPLEMENTED | scenario_comparison/, platform/comparisons.py | test_scenario_comparison*.py, E2E comparison ; gain économique non démontré | C/D réutilisent |
| B1-3 | Gouvernance NVIDIA dynamique par tenant | PARTIAL | migration 0008, NvidiaTenantPolicy, NvidiaArtifactExport, routes/RLS/UI | couverture backend simulée existante; test Playwright ajouté mais PostgreSQL/E2E local de cette reprise non exécuté | B |
| B4-5 | Assistants, quotas et observation sûre | PARTIAL | llm_gateway/, constraint_assistant/, platform/explanations.py, formulation.py | test_llm_gateway.py, test_formulation*.py, E2E assistant/formulation ; fournisseur simulé CI | B/F |
| C1 | Sensibilité par simulations traçables | PARTIAL | migration 0009, `platform/sensitivity.py`, contrats API, jobs existants et UI | création gouvernée et idempotente testée sur SQLite; valeurs effectivement résolues, PostgreSQL/worker réel et E2E restent à valider | C |
| C2 | Analyse des contraintes observées | PARTIAL | `platform/diagnostics.py`, comparaisons revérifiées et détail d'étude | API rattache diagnostics aux runs persistés; exhaustivité des statuts, marges et parcours UI à vérifier PostgreSQL/E2E | C |
| C3-4 | Relaxation approuvée et UI | PARTIAL | politiques SET/approbations 5B, scénarios dérivés DRAFT, publication séparée | aucun relâchement HARD automatique; pas encore de workflow général de relaxation ni de tests PostgreSQL/E2E | C |
| D1 | Lexicographique / epsilon-constraint | MISSING | DSL 1.0 limite objectives à un élément ; HighsAdapter ne prétend pas au multiobjectif | orchestration/versionnement distincts, pas de somme pondérée implicite | D |
| D2 | Front de Pareto observé | MISSING | aucune implémentation trouvée | dominance et statut partiel à calculer sur points réellement résolus | D |
| D3-4 | CP-SAT et vérification temporelle | MISSING | seul HighsAdapter ; IR actuelle ne contient pas d'intervalles | extension formelle et adaptateur/vérificateur séparés nécessaires | E |
| E1 | Formulation guidée | PARTIAL | sélection d'alias, ADD_HARD_BOUND/RESOURCE_LIMIT, refus/clarification | test_constraint_assistant.py ; pas de traduction arbitraire | F |
| E2 | Cycle de proposition et approbation | MISSING | résultats 7B en lecture seule et mémoire navigateur | pas de registre SQL PROPOSED→APPROVED→DRAFT_CREATED | F |
| E3-4 | Explications fermées et sécurité LLM | PARTIAL | faits revérifiés, consentement, quotas, contrôle après appel | test_explanations_api.py, test_formulation_api.py ; pas de workflow d'écriture autorisée | B/F |
| F1-2 | Quatre templates et catalogue UI | PARTIAL | examples/organizations/factory et university ; generic_allocation | pas d'hôpital ni de catalogue universel de copies par tenant | G |
| F3 | Benchmarks reproductibles complets | PARTIAL | scripts/measure_* pour parcours UX | pas de campagne MILP/CP-SAT/multiobjectif/mémoire intégrée | G |
| F4 | Observabilité opérationnelle | PARTIAL | health API statique, vérification DB au démarrage, jobs, audit | santé DB en direct, métriques tenant-scopées et santé worker à compléter sans contenu privé | H |
| G1-2 | Sécurité / résilience globale | PARTIAL | tests RLS/RBAC, immutabilité, bail/fencing, kill des descendants | audit transverse et nouveaux périmètres à vérifier ; pas d'attestation générale | H |
| G3 | Backup/restauration testés | MISSING | aucun test de restauration isolée trouvé | ne jamais restaurer sur une base existante de démonstration | H |
| G4 | Staging reproductible HTTPS | PARTIAL | PostgreSQL local et commandes API/worker/frontend | proxy HTTPS, secrets, exploitation et smoke isolé à livrer ; exposition publique interdite | H |
| G5 | UX finale / navigateurs | PARTIAL | UX V2 et Chromium à quatre largeurs ; captures existantes | nouveaux espaces, Firefox/WebKit si disponibles ; Safari réel non présumé | H |
| BASE-1 | Base post-fusion entièrement verte | BLOCKED | main 07a1425, CI rouge E2E | PR #19 corrective verte sur 7252227 ; fusion humaine encore requise pour main | préalable |

## Séquence et dépendances

1. **Préalable CI**, puis A : données et formulaires versionnés, sans changement du Brain.
2. **B** : politiques IA persistantes désactivées par défaut ; réutilisation du transport/quotas.
3. **C** : simulations et relaxations explicites sur le registre de scénarios, pas de nouvelle résolution en React.
4. **D** : contrat multiobjectif additionnel et orchestration à étapes prouvées/qualifiées.
5. **E** : grammaire temporelle explicite, CP-SAT facultatif et vérificateur indépendant.
6. **F** : cycle humain persistant pour les propositions IA, puis DRAFT seulement.
7. **G** : catalogue de quatre templates et mesures reproductibles.
8. **H** : sécurité/résilience, backup isolé, staging local HTTPS et UX transversale.

Les migrations additionnelles auront une chaîne Alembic unique. Les PR empilées
nommeront leur branche parente et ne seront pas annoncées fusionnables isolément
dans main. Les tests utilisent uniquement optimizer_brain_test et
optimizer_brain_e2e ; restaurations futures uniquement dans un nouveau périmètre
isolé explicitement vérifié. Aucun appel NVIDIA réel ni déploiement public/coût cloud.

## Contrôles communs de livraison

Chaque lot : pytest et PostgreSQL dédiés, Ruff/format/mypy, contrats OpenAPI/TS,
build/lint/Vitest, parcours Playwright pertinents, goldens, migrations quand
concernées, documentation/ADR, commit/push/PR, CI réellement contrôlée. Chaque
critère du brief sera relié ici à son test effectif et à son rapport d'exécution.
Le statut final restera PARTIAL tant qu'une exigence obligatoire manque.
