# Optimization Brain - progression locale

Derniere reprise : 3 decembre 2026, quality gate final.
Cette entree est la source de statut la plus recente. Les comptes rendus dates
plus bas sont conserves comme historique et ne remplacent pas les resultats
ci-dessous.

## Correctifs pre-livraison apres revue

- CP-SAT refuse les variables entieres sans bornes finies et controle maintenant
  les capacites dans `solve`, y compris quand l'adaptateur est appele directement.
- L'endpoint epsilon de la plateforme requiert un Bearer authentifie, borne a
  une execution simultanee par processus et refuse une somme de limites
  configurees superieure a 120 secondes. La validation de budget est partagee
  avec la route de developpement local.
- Tests observes apres ces changements : **113 passed, 22 deselected** sur
  `test_generic_solver.py` et la variante SQLite de `test_platform.py`; la
  variante PostgreSQL n'a pas ete executee car `BRAIN_TEST_DATABASE_URL` et
  `BRAIN_TEST_MIGRATION_DATABASE_URL` ne sont pas configures dans cet
  environnement. Ruff cible, mypy sur 76 fichiers et TypeScript passent.
- Ces resultats n'actualisent pas le dernier gate PostgreSQL complet (869
  passed, 13 skipped) : celui-ci precede les correctifs ci-dessus.
- La PR prerequisite #19 est fusionnee sur `main` (`c8cc741`); son workflow
  GitHub Actions `47151200882` est observe `success`. La PR de livraison cible
  donc `main`, pas la branche intermediaire de la PR #19.
- Le commit `82ca8cbd` est pousse sur la branche; la CI GitHub `47154594843`
  est en cours. Le controle `ruff format --check` a ensuite revele un formatage
  non conforme dans quatre fichiers Python; formatage applique, puis suite
  cible relancee (**113 passed, 22 deselected**), Ruff, mypy et TypeScript verts.
- La CI `47155011910` du commit `85e8eea` a execute avec succes pytest Linux,
  pytest PostgreSQL, OpenAPI, generation de types, build, lint et Vitest. Le job
  Linux a ensuite echoue au controle Ruff format sur 12 fichiers; le job Windows
  a ete annule par fail-fast et le parcours E2E PostgreSQL etait encore actif a
  la derniere lecture. Les 12 fichiers ont ete formates et le controle exact
  `ruff format --check` passe localement; les tests touches passent (**71
  passed, 1 skipped, 76 deselected**), avec Ruff et mypy verts.
- Fichiers corriges : `brain/solvers/cpsat.py`, `brain/multiobjective.py`,
  `brain/platform/api.py`, `frontend/src/api/openapi.json`,
  `tests/test_generic_solver.py`, `tests/test_platform.py` et ce journal.
- Prochaine action : committer et pousser ces corrections de formatage, verifier
  la CI du dernier SHA et fournir le lien direct de creation de PR (aucun outil
  d'ecriture GitHub n'est disponible ici).

## Etat Git au gate local (avant livraison autorisee)

- Branche locale : `feature/umb-3-data-draft-workspace`
- HEAD : `11e3841`
- Le worktree contient les modifications locales existantes; rien n'a ete
  stage ou reverti. `git diff --cached --name-only` est vide.
- `tatus` reste non suivi, SHA-256
  `29AE5A2C4ACCB7DC1AADC718EF108CAAECDFEFDDBDE17DE2913C4213183185F8`.
- `.local/`, la sauvegarde PostgreSQL, les bases, secrets et historiques sont
  preserves. Le seul repertoire pytest temporaire cree pour ce gate a ete retire.
- Au moment du gate, avant l'autorisation de livraison recue le 3 decembre,
  aucun commit/push/PR/merge ni changement de branche n'avait ete effectue.

## Quality gate final observe le 3 decembre 2026

| Controle | Resultat observe |
|---|---|
| Pytest complet avec PostgreSQL reel | **869 passed, 13 skipped**, 613.91 s; seules `optimizer_brain_test` et les bases SQLite temporaires ont ete utilisees |
| Vitest | **334 passed**, 25 fichiers |
| Playwright complet | **115 passed**, 7.3 min, PostgreSQL E2E isole et worker reel; aucune compilation seule n'est comptee |
| Playwright NVIDIA | 2 parcours inclus dans les 115, fournisseur simule uniquement, aucun appel heberge |
| Ruff / mypy | Ruff passe sur `brain` et `tests`; mypy passe sur 76 fichiers |
| TypeScript / ESLint / build | Tous passes; Vite conserve un avertissement non bloquant sur la directive `use no memo` d'une dependance |
| Benchmarks et verification independante | usine `4100`, universite `17`, hopital `1`, projet `5`; tous `OPTIMAL`, plan verifie, preuve limitee aux tolerances du solveur |
| Staging Docker deja actif | API HTTP 200, Studio HTTP 200, PostgreSQL healthy; API/worker/Studio/PostgreSQL en marche |
| Donnees de preservation | empreinte `tatus` identique; sauvegarde locale presente; aucun fichier staged |

Les 13 skips pytest sont documentes exactement dans
[`FINAL_PROJECT_REPORT.md`](../FINAL_PROJECT_REPORT.md) : 12 cas parametrés
SQLite qui requierent explicitement PostgreSQL et dont les chemins PostgreSQL
ont ete executes dans cette campagne, plus un test de semantique POSIX
`TIME_WAIT` indisponible sous Windows. Ils ne sont pas comptabilises comme des
tests reussis.

### Checklist de statut

| Perimetre | Etat | Preuve / limite |
|---|---|---|
| UMB-3 | COMPLETE localement | Suite pytest, Vitest et E2E complete; historique du commit local `11e3841` |
| NVIDIA multi-tenant | COMPLETE pour la gouvernance simulee | E2E activation/desactivation, autorisations, export/refus, revocation, roles et isolation; aucun fournisseur heberge |
| Phase 5C Sensitivity Lab | COMPLETE pour les criteres locaux testes | PostgreSQL, worker reel, variations, comparaison, diagnostics, permissions, idempotence, INFEASIBLE/TIME_LIMIT et E2E |
| Phase 6A multiobjectif | COMPLETE pour les parcours testes | Pareto resolu par API et rendu uniquement apres verification independante |
| Phase 6B CP-SAT | PARTIAL | Adaptateur entier/binaire et verification testes; planification/calendriers de domaine et E2E complet restent a faire |
| Phase 7 assistant approuve | PARTIAL | Approbation proprietaire puis DRAFT par APPROVER et publication separee testes; redemarrage de processus API non exerce dans cette campagne |
| Phase 8 templates | PARTIAL | Catalogue et duplication protegee E2E; resolution E2E d'un modele issu de chaque template non completee |
| Backup / restore isole | COMPLETE pour la base d'essai | Restauration anterieure vers `optimizer_brain_restore_test`, migrations, identites, modeles, runs, empreintes, RLS et permissions verifiees |
| Staging controle | BLOCKED | Le staging actif reste a la migration 0009 tandis que la tete du code est 0010; aucun HTTPS valide; pas de redemarrage ni migration sur ce staging actif |
| UX globale | PARTIAL | 115 E2E couvrent plusieurs parcours, roles et largeurs; exploration exhaustive de chaque route, Safari/Firefox et conformite WCAG non demontrees |
| Production | NOT IMPLEMENTED | Pas d'HTTPS/deploiement public, de supervision production ni d'attestation operationnelle complete |

Verdict : **READY FOR LOCAL DEMO**; **NOT READY FOR CONTROLLED STAGING** tant
que la migration 0010 et HTTPS ne sont pas valides sur un staging isole;
**NOT READY FOR PRODUCTION**.

## Chantiers

| Chantier | Etat | Preuve |
|---|---|---|
| UMB-3 | COMPLETE localement, commit local 11e3841 | Gate courant : 869 pytest, 334 Vitest, 115 Playwright |
| NVIDIA multi-tenant dynamique | COMPLETE pour le fournisseur simule | Tests PostgreSQL/SQLite et 2 parcours Playwright; aucun appel heberge |
| Phase 5C | COMPLETE pour les criteres locaux testes | PostgreSQL, worker reel, resultats verifies, INFEASIBLE/TIME_LIMIT, isolation et E2E |
| Phase 6A | COMPLETE — lexicographique, epsilon-constraint et Pareto | DSL jusqu'à 10 objectifs, HiGHS lexicographique, endpoint epsilon-constraint vérifié indépendamment, filtrage Pareto serveur et graphique/tableau Studio |
| Phase 6B | PARTIAL — CP-SAT fondation | Adaptateur entier/binaire et verification testes; affectations et calendriers de domaine ne sont pas livres |
| Phase 7 | PARTIAL — workflow DRAFT approuve | Accord proprietaire et creation APPROVER testes; redemarrage OS du serveur API non exerce dans le gate |
| Phase 8 | PARTIAL — templates, benchmarks et Docker | Quatre templates et duplication presentes; resolution E2E d'un modele issu d'un template et migration du staging restent a valider |
| H finalisation | BLOCKED / PARTIAL | Staging HTTP sain mais schema 0009, code 0010; TLS/HTTPS et revue UX exhaustive manquent |

## NVIDIA multi-tenant - decisions en cours

- La cle NVIDIA reste globale backend uniquement et ne sort jamais des API.
- Chaque organisation possede une politique SQL active/desactivee.
- Les exports NVIDIA sont des autorisations explicites par artefact et empreinte.
- Tout appel exige un consentement booléen explicite dans la requete.
- RBAC ADMIN + RLS PostgreSQL sont obligatoires pour configurer et revoquer.
- Les assistances 7A/7B reutilisent le service dynamique commun.
- Les listes `NVIDIA_ALLOWED_ORGANIZATIONS` et `NVIDIA_PUBLIC_MODEL_HASHES` ne seront plus consultées par le code.

## Journal historique du 1 decembre 2026 — implementation initiale 5C

L'etat et les prochaines actions de ce journal ont ete supersedes par le quality
gate final ci-dessus. Les details ci-dessous restent utiles pour retracer les
decisions et validations de la tranche initiale.

### Phase 5C — tranche implementee, non complete

- `POST /sensitivity-studies` valide un run de reference revérifié, une politique publiee et des valeurs distinctes dans la plage autorisee.
- Chaque valeur cree une version de scenario CONTROLLED_CHANGES et des objets graphe/modele DRAFT. Rien n'est publie ou calcule automatiquement.
- L'execution est separee et exige la publication explicite des graphes et modeles. Les jobs utilisent le worker existant et des cles idempotentes.
- Le detail reconstruit les comparaisons revérifiées et les diagnostics depuis les runs persistés. Pas d'interpolation ni de resultat calcule dans React.
- Ajout de contrôles de provenance entre etude, variation, politique, preview, graphe, modele, job et run.
- Migration additive `0009_sensitivity_studies` ajoute la persistance append-only et RLS PostgreSQL.
- UI ajoutee au Studio avec création, revue des DRAFT, publication séparée, lancement, suivi et affichage des résultats serveur.
- Aucun endpoint général de relaxation HARD n'a été ajouté. Les changements restent bornés par les politiques/approbations 5B.

### Validation observee pour cette reprise

- Docker/PostgreSQL local est opérationnel sur le conteneur et le volume existants. Les tests ont été limités à `optimizer_brain_test` et `optimizer_brain_e2e`; `optimizer_brain` n'a pas été utilisé.
- Migration PostgreSQL courante : `0009_sensitivity_studies`. RLS activée et forcée sur les tables NVIDIA et sensibilité; aucun volume n'a été supprimé.
- Tests PostgreSQL ciblés migration, plateforme, explications, formulation et Sensitivity Lab : **118 passed, 1 skipped**.
- Tests `tests/test_sensitivity_lab.py` sur PostgreSQL : **2 passed**. Les runs usine vérifiés donnent référence **4100**, capacité 45 **3500** avec A=40/B=5, et capacité 60 **4400** avec A=40/B=20. Consommations, capacités, marges nulles et états saturés sont assertionnés.
- Idempotence concurrente de création d'étude PostgreSQL : deux requêtes simultanées retournent la même étude et les mêmes scénarios.
- Playwright NVIDIA avec fournisseur simulé : **2 passed**, sans appel réseau vers NVIDIA hébergé.
- Playwright Sensitivity Lab sur PostgreSQL avec le worker réel : **1 passed**. Le parcours crée une politique approuvée, publie séparément les graphes/modèles, exécute les deux variations et vérifie les runs et diagnostics serveur.
- Le redémarrage définitif de l'E2E reprend le conteneur PostgreSQL existant sans suppression de volume; il est ensuite resté `running healthy`.
- Reprise Playwright corrigée: les publications de graphe et modèle attendent maintenant leurs réponses HTTP puis le rafraîchissement visible du modèle. **1 passed** en 30 secondes.
- Suite Sensitivity Lab complète: **4 passed, 2 skipped** sur SQLite/PostgreSQL. Les seuls skips correspondent aux branches nécessitant le dialecte PostgreSQL.
- Test PostgreSQL dédié ajouté pour `TIME_LIMIT_NO_SOLUTION`: les deux variations sont enregistrées comme `TIME_LIMIT`, sans plan vérifié ni objectif présenté comme optimal.
- Test PostgreSQL dédié ajouté pour la variante université: `room_slots=0` donne `INFEASIBLE`, `room_slots=1` reste vérifiable et optimal; le golden université 17 reste vérifié sur la référence.
- Capture du parcours validé : `frontend/test-results/screenshots/sensitivity-factory.png` (sortie locale générée par Playwright).
- Le parcours répété a révélé une collision de clé créée par `useId()` lors d'un nouveau chargement de page; la clé d'étude utilise désormais un UUID cryptographique et est renouvelée après succès.
- Test frontend Sensitivity Lab : **1 passed**; TypeScript `typecheck` : **passed**. Build Vite exécuté dans le runner Playwright; seul avertissement de directive `use no memo` de `react-compiler-runtime`.
- Suite Python complète: **851 passed, 12 skipped** avec les URLs PostgreSQL locales dirigées uniquement vers `optimizer_brain_test`.
- Suite Python finale Phase 6: **854 passed, 12 skipped** avec PostgreSQL uniquement sur `optimizer_brain_test`.
- Suite Python finale du 3 décembre 2026: **858 passed, 12 skipped** avec SQLite/PostgreSQL test.
- Playwright NVIDIA: **2 passed** sur PostgreSQL E2E avec fournisseur simulé.
- Playwright Sensitivity Lab: **1 passed** sur PostgreSQL E2E avec worker réel.
- Docker Desktop démarré; conteneur PostgreSQL existant `optimizerbrain4a-postgres-1` resté sain sur 55432 sans suppression de volume.
- Migration PostgreSQL E2E préparée à `0009_sensitivity_studies`.
- Staging Docker séparé: PostgreSQL 55433, API 8000, Studio 5181; migration terminée à 0009.
- Staging validé avec `brain_app` : `NOSUPERUSER=false`, `NOBYPASSRLS=false`; DML SELECT/INSERT/UPDATE/DELETE autorisé, TRUNCATE/references refusés.
- Docker Compose syntaxe et build validés. Aucun appel NVIDIA hébergé réel.
- Suite Vitest complète: **334 passed**.
- Ruff: **passed** sur `brain` et `tests`; ESLint: **passed**; TypeScript `typecheck`: **passed**; build frontend: **passed**.
- Mypy global: **passed** sur 73 fichiers après correction des 10 diagnostics reproductibles dans `optimizer.py`, `diagnostics.py`, `demo.py` et `api.py`.
- Tests ciblés après correction mypy: **80 passed, 5 skipped**.
- Phase 6A/6B: lexicographique, epsilon-constraint, Pareto et CP-SAT CP-SAT testés; suite finale 858 passes.
- Phase 7: accord propriétaire puis création DRAFT APPROVER testés sur SQLite/PostgreSQL; aucune publication ou optimisation automatique.
- Phase 8: catalogue à quatre templates testé sur SQLite/PostgreSQL; usine 4100, université 17, hôpital 1 et projet 5 vérifiés par solveur réel.
- Docker staging: PostgreSQL 55433, API 8000, Studio 5181, migration 0009, rôle runtime `brain_app` sans superuser/BYPASSRLS et sans TRUNCATE.
- Aucun appel à un fournisseur NVIDIA hébergé n'a été effectué.
- Aucun commit, push, PR, merge, changement de branche ou nettoyage n'a été effectué. `.local/`, `tatus`, secrets, bases et historiques sont préservés.

### Fichiers Phase 5C ajoutés ou modifiés dans cette tranche

- `brain/platform/sensitivity.py`, `brain/platform/sensitivity_contracts.py`, `brain/platform/api.py`
- `brain/platform/models.py`, `brain/platform/database.py`, `migrations/versions/0009_sensitivity_studies.py`
- `frontend/src/features/sensitivity/SensitivityLab.tsx`, `frontend/src/styles/sensitivity-lab.css`
- `frontend/src/api/client.ts`, `frontend/src/api/types.ts`, `frontend/src/api/openapi.json`, `frontend/src/api/generated.d.ts`
- `frontend/src/features/organizations/Workspace.tsx`, `frontend/src/app/Navigation.tsx`
- `tests/test_sensitivity_lab.py`, `tests/conftest_platform.py`, `frontend/tests/sensitivity-lab.test.tsx`
- `frontend/tests/e2e/sensitivity-lab.spec.ts`, `frontend/tests/e2e/support/worker.ts`, `frontend/tests/e2e/controlled-scenarios.spec.ts`
- `frontend/tests/e2e/nvidia-governance.spec.ts`
- `docs/decision-records/0021-governed-sensitivity-studies.md`
- `docs/finalization/validation-phase-5c.md`, `docs/finalization/LOCAL_PROGRESS.md`
- `docs/roadmap.md`, `docs/FINAL_PROJECT_REPORT.md`, `docs/finalization/audit-and-traceability.md`
- `tests/test_platform.py` (attente de la révision Alembic courante 0009)

### Prochaines actions precises

1. Rejouer le workflow d'approbation apres un redemarrage reel de l'API sur un environnement isole, sans toucher au staging actif.
2. Construire un staging isole a la migration 0010 avec HTTPS, smoke tests, worker et role PostgreSQL non privilegie.
3. Ajouter le parcours E2E d'un modele duplique depuis un template jusqu'a une resolution verifiee; completer les parcours CP-SAT de planification.
4. Completer l'audit UX par route et documenter les navigateurs non testes; ne pas revendiquer WCAG sans audit correspondant.
5. Repeter la sauvegarde/restauration isolee sur cette revision et mettre a jour ce journal avec les preuves avant tout verdict staging.

## Validation NVIDIA du 29 novembre 2026

- Migration `0008_nvidia_dynamic` ajoute les politiques et autorisations par tenant.
- Tables : `nvidia_tenant_policies`, `nvidia_artifact_exports`.
- RLS PostgreSQL, RBAC ADMIN, révocation append-only et audit.
- Les assistants 7A/7B resolvent maintenant la politique effective depuis PostgreSQL/SQLite.
- Les listes statiques organisation/hash ont ete retirees du provider et des contextes.
- Aucun appel NVIDIA authentifie reel n'a ete execute.
- Tests : 847 passed, 10 skipped; 333 Vitest passed.
- Ruff, mypy, ESLint, typecheck et build frontend passes.
- Test frontend du panneau NVIDIA : 1 passed.
- Playwright NVIDIA : 2 passed sur base E2E PostgreSQL avec fournisseur simulé, aucun appel réseau hébergé.

## Fichiers NVIDIA principaux

- `migrations/versions/0008_nvidia_dynamic.py`
- `brain/platform/models.py`
- `brain/platform/nvidia_governance.py`
- `brain/platform/api.py`
- `brain/platform/explanations.py`
- `brain/platform/formulation.py`
- `brain/llm_gateway/provider.py`
- `brain/llm_gateway/context.py`
- `brain/constraint_assistant/context.py`
- `frontend/src/features/organizations/NvidiaGovernance.tsx`
- `frontend/src/features/organizations/Workspace.tsx`
- `frontend/src/app/Navigation.tsx`
- `frontend/src/api/client.ts`
- `frontend/src/api/openapi.json`
- `frontend/src/api/generated.d.ts`
- `docs/decision-records/0020-dynamic-nvidia-tenant-governance.md`
