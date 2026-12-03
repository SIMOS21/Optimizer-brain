# Phase 5C — Sensitivity Lab : état de validation

État : **COMPLETE** pour les critères principaux de sensibilité faisable,
contrainte active, marges, publication séparée, statut no-solution, isolation
et idempotence. Les relaxations générales restent gouvernées par les politiques
5B existantes et ne modifient jamais automatiquement un modèle publié.

## Parcours implémenté

1. Une étude référence un modèle publié, son empreinte exacte, un run dont le
   plan de référence est vérifié, et une politique publiée liée au même modèle.
2. De 2 à 20 valeurs distinctes sont validées contre une règle de cette
   politique. Les valeurs hors plage ou non autorisées sont rejetées.
3. Chaque valeur passe par le preview et la création contrôlée 5B. Les
   scénarios, graphes et modèles dérivés restent DRAFT.
4. L'utilisateur publie explicitement les graphes et modèles, puis demande
   séparément l'exécution. Les jobs sont idempotents et utilisent le worker
   d'optimisation existant.
5. L'API restitue les statuts de jobs et, lorsqu'un run existe, ses comparaisons
   revérifiées et ses diagnostics. Le frontend ne fabrique pas d'objectif,
   d'affectation ou de marge.

La migration 0009 persiste les études de façon append-only et active RLS pour
PostgreSQL. Le détail vérifie les liens de provenance entre la valeur, sa
règle, la version de scénario, la politique, le hash de preview, le graphe, le
modèle, le job et le run.

## Résultats réellement exécutés

| Vérification | Résultat observé |
|---|---|
| Migration 0009 et tests ciblés plateforme, explications, formulation et 5C sur PostgreSQL/SQLite | 118 passed, 1 skipped; test de 5C PostgreSQL et worker réel inclus. |
| `tests/test_sensitivity_lab.py` sur PostgreSQL | 2 passed; objectif de référence 4100, variations 45→3500 (A=40, B=5) et 60→4400 (A=40, B=20); vérification indépendante, décisions, capacités, consommations, marges et saturations assertionnées. |
| Idempotence concurrente sur PostgreSQL | Deux créations simultanées de la même clé retournent les mêmes identifiants d'étude et de scénarios. |
| Playwright Sensitivity Lab | 1 passed avec PostgreSQL et processus `brain.platform.worker` réel; politique approuvée, publications distinctes, jobs persistés, objectifs et diagnostics contrôlés. |
| Playwright NVIDIA | 2 passed avec fournisseur simulé sur l'environnement E2E dédié; aucun appel NVIDIA hébergé. |
| Test Vitest Sensitivity Lab | 1 passed; vérifie la clé d'étude aléatoire renouvelée après création. |
| TypeScript `typecheck` et build Vite du runner E2E | Passed; Vite émet un avertissement `use no memo` provenant de `react-compiler-runtime`. |
| Capture du parcours navigateur | `frontend/test-results/screenshots/sensitivity-factory.png`, résultats usine vérifiés et marges mesurées affichés. |
| Suite Sensitivity Lab complète | 4 passed, 2 skipped sur SQLite/PostgreSQL; les branches PostgreSQL/worker passent sur `optimizer_brain_test`. |
| TIME_LIMIT Sensitivity Lab | Deux variations avec limite extrême: `TIME_LIMIT_NO_SOLUTION`, aucun plan vérifié ni objectif présenté comme optimal. |
| INFEASIBLE + golden université | Capacité 0 de salle: `INFEASIBLE`; capacité 1: optimal vérifié; référence université 17, décisions (1,0,1). |
| Suite Python et suite Vitest complètes après les dernières modifications | Non relancées. |
| Mypy global comparé à la base | Non vérifié dans cette reprise. |

Les connexions et migrations ont été limitées aux bases dédiées
`optimizer_brain_test` et `optimizer_brain_e2e`; la base principale n'a pas
été utilisée. Les tests E2E NVIDIA utilisent le fournisseur déterministe;
aucun appel au fournisseur hébergé n'a été fait.

## Limites et suite

- Les variations faisables ont été mesurées sur PostgreSQL. Les statuts
  `INFEASIBLE` et `TIME_LIMIT` ne sont pas encore exercés spécifiquement par
  une étude de sensibilité.
- Les tests ne couvrent pas encore l'isolation inter-tenant propre à 5C ni les
  refus et approbations d'une proposition de relaxation HARD.
- Le test navigateur valide le chemin nominal; le rafraîchissement manuel est
  utilisé après l'exécution. Le polling automatique des deux variations reste
  à vérifier.
- Les migrations, quotas et parcours NVIDIA disposent maintenant de tests
  PostgreSQL/Playwright ciblés; élargir les cas de réponse tardive et
  d'isolation seulement si les résultats existants ne les couvrent pas.
- Aucune relaxation générale de contrainte HARD n'est fournie. Les propositions
  restent strictement limitées aux politiques 5B et aux approbations requises.
- Voir aussi [le journal de continuité](LOCAL_PROGRESS.md).
