# ADR 0021 — Études de sensibilité gouvernées

## Statut

Adoptée pour la première tranche locale. La Phase 5C reste PARTIAL tant que la
validation PostgreSQL, le worker réel et les parcours Playwright ne sont pas
exécutés.

## Contexte

Les services 5A/5B fournissent déjà des diagnostics, des politiques de
changements numériques, des scénarios versionnés, des comparaisons vérifiées
et une file de jobs. Une étude de sensibilité doit réutiliser ces contrôles
plutôt que calculer dans le navigateur ou modifier directement un modèle publié.

## Décision

- Une étude immuable lie un modèle publié, un run de référence dont le plan a
  été indépendamment revérifié, une politique publiée et une règle autorisée.
- Chaque valeur distincte est validée par le moteur de preview 5B et crée un
  scénario contrôlé ainsi que ses graphes/modèles dérivés en DRAFT.
- La publication reste une action séparée. L'exécution exige que chaque modèle
  dérivé soit publié et crée des jobs via le service d'exécution existant.
- Les clés idempotentes lient une valeur à son job. Les objectifs, décisions,
  comparaisons et diagnostics n'apparaissent qu'à partir des runs persistés.
- Les contrôles de lecture vérifient la cohérence entre l'étude, la règle,
  l'empreinte de preview, le scénario, le graphe, le modèle et le run.
- La migration 0009 ajoute une table append-only avec contrainte tenant et RLS
  PostgreSQL. Aucun code du kernel, de HiGHS ou du vérificateur n'est remplacé.

## Limites

Cette tranche traite les valeurs numériques couvertes par les politiques 5B.
Elle ne calcule pas de dérivées, de bornes analytiques universelles ni de
causalité; elle n'interpole pas entre les points et ne crée pas de relâchement
HARD automatique. Les marges affichées dépendent des diagnostics des runs
effectivement enregistrés. La validation PostgreSQL, le worker et Playwright
restent à exécuter avant de déclarer la phase complète.
