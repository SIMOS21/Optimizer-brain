# OPTIMIZATION_BRAIN_FINAL_DELIVERY — suivi de réalisation

**Statut global : PARTIAL — programme de finalisation en cours.**
Ce document ne déclare ni achèvement fonctionnel ni aptitude générale à la
production. [Audit et traçabilité](finalization/audit-and-traceability.md).

## Livraisons et preuves

Les phases 0 à 4C, diagnostics 5A, scénarios 5B et comparaisons, UX V2,
assistants 7A/7B en lecture seule et UMB-1/2 existent dans main. Les limites des
contrats linéaires et numériques restent celles des ADR 0001 à 0018.
Goldens déjà exécutés : usine 4100 EUR, université 17 ; collectif UMB-2 allocation
3 et objectif MIN 6 EUR, vérifiés par le pipeline indépendant.

La CI du main 07a1425 est rouge sur une assertion textuelle E2E. Correctif
préalable : [PR #19](https://github.com/SIMOS21/Optimizer-brain/pull/19),
7252227 ; rapport [review-master-baseline-ci.md](review-master-baseline-ci.md).
Ses CI push et PR sont vertes sur 7252227 (791 pytest / 9 ignorés PostgreSQL,
323 Vitest, 86 Playwright + 19 assistants simulés). Main nécessite toujours une
fusion humaine ; le lot A utilise cette branche corrective comme base explicite.

| Lot obligatoire | État du programme | PR / preuve de livraison |
|---|---|---|
| A — UMB-3 données et reprise | PARTIAL | code en cours de validation ; [contrats et limites](data-workspace-umb3.md), ADR 0019 |
| B — Gouvernance NVIDIA dynamique | NOT IMPLEMENTED | ancien mécanisme statique conservé avant adaptation |
| C — Sensibilité / relaxation | NOT IMPLEMENTED | diagnostics/scénarios existants réutilisables |
| D — Multiobjectif | NOT IMPLEMENTED | contrat existant à objectif unique |
| E — CP-SAT / scheduling | NOT IMPLEMENTED | aucun backend CP-SAT livré |
| F — Workflow IA approuvé | NOT IMPLEMENTED | propositions actuelles en lecture seule |
| G — Templates / benchmarks | PARTIAL | deux exemples synthétiques existants, pas de catalogue à quatre templates |
| H — Durcissement / exploitation / UX | PARTIAL | sécurité et worker existants, nouveaux contrôles à exécuter |

## Sécurité et limites réelles

Authentification Argon2id et sessions opaques révocables ; RBAC par organisation,
RLS forcée et historique append-only testés sur les périmètres existants. Ces
tests ne certifient pas toute configuration de déploiement. Le rôle SQL runtime
et l'opérateur de migration restent des autorités de confiance.

NVIDIA facultatif et export fermé par défaut ; aucun nouvel appel hébergé
autorisé dans ce programme. Les fakes de CI ne démontrent pas une disponibilité
du fournisseur réel. Aucune clé dans React, Git ou les rapports.

L'optimalité du MILP reste qualifiée par les tolérances, conversions et preuves
du solveur. La compilation ne prouve pas la faisabilité. Le vérificateur ne
fabrique ni borne, gap, causalité, IIS ou gain économique.

## Non testé / prérequis d'exploitation

Pas de validation revendiquée des nouveaux lots avant leurs campagnes effectives.
Pas de garantie de charge de production, certification WCAG ou test Safari réel.
Pas de restauration destructrice ni exposition réseau publique. HTTPS, secrets,
backup/restauration isolée, surveillance, tests avancés et guides d'exploitation
restent des livrables du lot H.

`.local/`, `tatus`, bases, modèles, snapshots, scénarios, politiques et runs
existants doivent rester préservés durant tous les lots. Aucune PR n'est fusionnée
automatiquement. La matrice finale COMPLETE/PARTIAL/BLOCKED/NOT IMPLEMENTED
sera mise à jour uniquement à partir du code et des résultats effectivement obtenus.
