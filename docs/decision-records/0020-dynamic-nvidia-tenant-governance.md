# ADR 0020 — Gouvernance NVIDIA dynamique par organisation

Date : 29 novembre 2026. Statut : première tranche implementée, essais hébergés interdits.

## Decision

La configuration NVIDIA applicable à une organisation est stockée dans
`nvidia_tenant_policies`. Chaque organisation est désactivée par défaut.
Seul un membre ADMIN peut activer ou modifier le modèle, les quotas et les
limites de sortie.

Les artefacts autorisés à quitter le serveur sont enregistrés dans
`nvidia_artifact_exports`, avec type, identifiant, empreinte exacte, usage,
acteur, horodatage et révocation. Une autorisation active exige une correspondance
exacte sur les trois dimensions. Une révocation ne supprime pas l'historique.

Tout appel 7A ou 7B exige :

1. une politique active pour l'organisation ;
2. une clé NVIDIA présente côté backend ;
3. une autorisation d'export exacte pour l'artefact concerné ;
4. le consentement booléen explicite de la requête ;
5. un quota persistant disponible.

Les variables `NVIDIA_ALLOWED_ORGANIZATIONS` et
`NVIDIA_PUBLIC_MODEL_HASHES` ne sont plus consultées. La clé, le modèle,
l'endpoint, le timeout et les limites restent des paramètres serveur. La clé
jamais exposée au navigateur.

## Securite

Les nouvelles tables sont isolées par organisation avec RLS PostgreSQL.
Les exports sont append-only : aucune suppression SQL n'est autorisée.
Les actions de configuration, consentement, export, révocation et reservation
sont auditées. Les rôles BUILDER/VIEWER/OUTSIDER ne peuvent pas configurer.

Le transport NVIDIA reste distant uniquement avec une autorisation explicite.
Les fournisseurs simulés restent seuls autorisés pour les tests automatiques.

## Limite

Cette tranche fournit la configuration, les autorisations et les appels fermés
existants. Elle ne fournit pas encore l'approval workflow persistant de
contraintes, la sensibilité, le multiobjectif, le CP-SAT ou la gestion complète
des templates.
