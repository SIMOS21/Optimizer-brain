# Assistant de formulation — première tranche 7B

Depuis une organisation, ouvrir **Modélisation → Assistant de formulation** et
choisir explicitement une version publiée. Le lien profond est
`/organizations/{org}/assistant`. Le mode expert ajoute la provenance technique,
sans droits supplémentaires.

1. Écrire une seule borne ou une demande de capacité publiée en français.
2. Prévisualiser localement. Corriger les informations manquantes si nécessaire.
3. Lire les données sortantes exactes. Confirmer qu'elles sont publiques ou
   synthétiques et consentir à cet envoi précis à NVIDIA.
4. Examiner la proposition non approuvée, son expression et ses contrôles.
5. Corriger (nouvelle prévisualisation/consentement) ou rejeter localement.

Exemple synthétique : « La production du produit A ne doit pas dépasser 30
unités. » peut sélectionner la variable existante `qty_A`. Le serveur produit
`1 × qty_A <= 30 [unit]`, HARD, non approuvé, avec le littéral exact extrait du
texte, son département et la version source. Ce n'est pas une décision optimisée.
« La ressource logistique ne doit pas dépasser sa capacité disponible » reprend
la règle canonique et ses paramètres publiés ; elle n'invente pas de capacité.
« Augmente le budget » demande une précision, sans montant supposé.

Une seule borne décimale exacte et un seul sens sont acceptés ; plusieurs
nombres/sens nécessitent une clarification. Une borne sans unité demande
l'unité, sauf variable sans dimension (`1`). Les notations numériques non
prises en charge ne doivent pas être interprétées comme une autre valeur.
SOFT, remplacements, relâchements, publications et expressions arbitraires sont
hors périmètre. Les paramètres d'une règle de ressource viennent du catalogue,
pas de la réponse NVIDIA.

## API

Deux POST authentifiés sous `/api/v1/organizations/{org}/constraint-assistant` :

- `/preview` : `model_version_id`, `expected_content_hash`, `message` (1–1200
  caractères). Contrôle source/propriétaires et fournit `outbound_json`, catalogue,
  littéraux, questions, `context_hash` et disponibilité. Aucun appel externe.
- `/generate` : mêmes champs, `context_hash`,
  `consent_to_external_processing: true`, `public_text_confirmed: true`.
  Réponse `FormulationResult` 7B.1 : PROPOSAL, CLARIFICATION_REQUIRED ou REJECTED.

La proposition contient la vraie `Constraint` du DSL, coefficients et borne
exacts, paramètres/provenance, modèle/version/hash/snapshot, auteur et empreinte.
`can_create_draft=false`, `approval_gate=OWNER_APPROVAL_WORKFLOW_MISSING` et
`impact=UNKNOWN_NO_SOLVE` sont constants. Aucun endpoint d'écriture associé.
Consulter OpenAPI pour les champs complets et les erreurs fermées. Une réponse
hors schéma NVIDIA devient une erreur 502, sans exposition du contenu brut.

## Configuration et limites

Réutiliser le [guide NVIDIA](nvidia-nim-gateway.md) : même modèle
`nvidia/nemotron-3.5-lightning-30b-a3b`, endpoint hébergé, secret serveur,
listes explicites org/empreintes, timeout/tokens/quota. Désactivé par défaut.
La disponibilité indique la configuration, pas un test de santé distant.
La prévisualisation locale et les parcours historiques restent disponibles
sans clé. Les quotas 7A et 7B sont partagés ; aucune relance automatique.

Ne jamais saisir de secret, jeton, SQL, document privé ou identifiant étranger.
Le scanner n'est pas une garantie de confidentialité sur tout texte arbitraire.
Les noms/descriptions/documents métier ne sont pas exportés ; les identifiants
techniques du manifeste public/synthétique sélectionné le sont au besoin pour
la compréhension. Seule l'intention active est envoyée, pas toute la conversation.

Le propriétaire est contrôlé mais n'a pas donné son accord. Aucun workflow
d'accord pour une **nouvelle** contrainte n'existe encore. Les accords de politique
Scenario Lab ne le remplacent pas. Aucun DRAFT, publication, solveur, gain ou
preuve d'optimalité n'est produit par cette tranche. Les conflits statiques sont
des preuves exactes incomplètes sur une hypothèse non approuvée, pas un IIS.
Voir [ADR 0016](decision-records/0016-read-only-constraint-proposals.md) et le
[rapport de validation](validation-phase-7b.md).

Le [diagnostic ciblé du refus usine](diagnostic-nvidia-7b-factory.md) décrit la
matrice hors ligne et la projection temporaire de métadonnées `observe()`.
Aucun appel hébergé n'est exécuté ou autorisé par cet outil. Un nouvel essai
exige un nouvel accord explicite ; ne jamais relancer un ancien pilote par défaut.

## Validation sans réseau NVIDIA

```powershell
python -m pytest -q tests/test_constraint_assistant.py tests/test_formulation_api.py
npm.cmd --prefix frontend test -- --run tests/constraint-assistant.test.tsx
python -m scripts.studio_e2e --env-file .local/e2e.env --skip-build --assistant-fixture assistant.spec.ts formulation.spec.ts
```

Le dernier parcours exige PostgreSQL E2E isolé déjà configuré selon le guide
Studio. Le faux fournisseur est réservé à cette fabrique de tests ; aucune
option de faux fournisseur n'est ajoutée au déploiement de production. Exécuter
séparément la suite E2E historique sans `--assistant-fixture` : NVIDIA y est retiré
de l'environnement. Aucun reset/purge automatique de la base de démonstration.
