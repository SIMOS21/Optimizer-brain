# Validation — Phase 7B, assistant de formulation en lecture seule

Date : 2026-11-28. Base `main` : `5a94e43b38f47d350dd6bcd7223d77377fa1c0a5`.
La CI de cette base est [réussie](https://github.com/SIMOS21/Optimizer-brain/actions/runs/46153616055).
Branche : `feature/phase-7b-nvidia-constraint-assistant`.

## Audit et architecture

Instructions AGENTS, spécification 5.2/11, roadmap, ADR 0015, guide NVIDIA,
validation hébergée 7A, contrats Pydantic, composition, publications, accords
Scenario Lab et propriété départementale examinés avant édition. Branche créée
après synchronisation et CI verte. Aucun autre worktree ajouté. `tatus` préservé
(SHA-256 `29AE5A2C4ACCB7DC1AADC718EF108CAAECDFEFDDBDE17DE2913C4213183185F8`).
Pas de modification des fichiers privés `.local/` existants, des bases de démo,
des historiques ou des modèles publiés. Les bases de tests restent séparées.

Avant : 7A expliquait uniquement des faits historiques sélectionnés par alias.
Après : frontière optionnelle `brain/constraint_assistant` pour préparer le
catalogue, extraire les littéraux exacts et contrôler une sélection NVIDIA 7B.1.
Deux POST sécurisés `/constraint-assistant/preview` et `/generate`, sans nouvelle
table/migration. Le transport, quota persistant et sémaphore sont partagés avec
7A ; son protocole et ses réponses restent inchangés. OpenAPI et TypeScript
régénérés depuis les contrats serveur.

React charge la nouvelle route `/organizations/{org}/assistant` paresseusement.
Conversation limitée aux 20 derniers tours en mémoire, consentement par envoi,
messages locaux de clarification, carte serveur, correction/rejet, provenance
et détails expert. Changer d'organisation ou de version efface cette session
et invalide les réponses en attente. Aucun calcul mathématique dans React.

## Contrat et contrôles

NVIDIA sélectionne une opération fermée, une cible, son département, un opérateur
et un alias numérique. Le serveur construit la vraie Constraint HARD non
approuvée, avec modèle/version/empreinte/snapshot, auteur et provenance.
Les décimaux restent des chaînes ; Fraction et échelles d'unités sont exactes.

Exemple : « La production du produit A ne doit pas dépasser 30 unités. » →
sélection de `qty_A` → `1 × qty_A <= 30 [unit]`. La borne vient du texte, le
coefficient identité du constructeur fermé. Autre opération : recopier la limite
canonique d'une ressource et ses paramètres publiés, sans changer sa capacité.

Contrôles : JSON sans doublons/non-finis, schéma strict, aucune clé supplémentaire,
références et département dans le catalogue, propriétaire actif avec rôle adapté,
unité/dimensions compatibles, valeur issue du texte ou paramètre publié,
versions/empreintes et reconstruction historique. Réauthentification et contrôle
des propriétaires après NVIDIA. L'auteur n'est jamais présumé approbateur.
Le compilateur refuse toujours `UNAPPROVED` ; ce refus n'est pas présenté comme
un contrôle sémantique complet. Les deux constructions fermées sont contrôlées
avant les diagnostics exacts, sans compiler artificiellement une règle approuvée.

Les diagnostics réutilisent intervalles et lignes parallèles sur une hypothèse
en mémoire avec provenance non approuvée. `qty_A >= 41` démontre un conflit
avec sa borne existante ; `qty_A <= 30` reste `NO_CONCLUSION`. Ni faisabilité,
ni IIS, ni optimalité, ni gain annoncé. Seuls les findings sont exposés, pas
une empreinte de modèle compilé fictif. Voir [ADR 0016](decision-records/0016-read-only-constraint-proposals.md).

Refus/clarifications testés : cible inconnue, département incorrect, unité EUR
sur une quantité, borne absente, nombres/sens multiples, unité composée non
prise en charge, signe moins Unicode ambigu, valeurs excessives, coefficient
inventé, SOFT, publication, SQL, secret/jeton/UUID étranger, sortie malformée,
propriétaire/session/membership révoqués, source DRAFT, source/contexte changé,
tenant étranger, absence de clé, désactivation, timeout et quota partagé.
Une unité seule peut compléter une unité manquante, sans remplacer une unité
explicitement donnée. Aucun appel solveur lors de la proposition (garde sur les
deux points d'entrée HiGHS/MVP réellement utilisés).

## Validations locales

Python complet final : **672 réussis, 10 ignorés** en 333,80 s, SQLite et PostgreSQL
17 réels, dont les derniers cas de clarification/authentification. Une première
passe antérieure aux derniers cas comptait 660 réussis et 10 ignorés.
Vitest : **296 réussis**, 20 fichiers. TypeScript, build, ESLint, Ruff et mypy
(61 sources) réussis. Deux avertissements externes Python (dépréciations) et
l'avertissement de directive du runtime React au build restent sans changement
de dépendances.

Playwright avec API/PostgreSQL réels et fournisseur **simulé** : **19 réussis**
(8 historiques 7A + 11 nouveaux 7B). Deux secteurs, consentement clavier,
VIEWER lecture seule, correction/rejet, clarification, timeout sans retry,
réponse tardive après changement de tenant, aucun lancement/publish/scénario.
Vues 1440, 1280, 768, 390 px, mouvement réduit et absence de débordement
horizontal contrôlés. Parcours historiques NVIDIA désactivé, exécutés séparément :
**67 réussis** en 4,2 min ; les 19 tests optionnels y sont volontairement ignorés
puis tous exécutés dans la campagne dédiée de 29,9 s.

Captures du build compilé, fournisseur simulé explicite, examinées visuellement :

- [Usine desktop 1440](screenshots/phase-7b/formulation-factory-1440.png)
- [Usine mobile 390](screenshots/phase-7b/formulation-factory-390.png)
- [Université desktop 1440](screenshots/phase-7b/formulation-university-1440.png)
- [Université mobile 390](screenshots/phase-7b/formulation-university-390.png)

Les huit captures couvrent aussi 1280 et 768 px. Tests clavier/focus existants
et parcours Chromium ; pas de certification d'accessibilité ni de campagne
lecteur d'écran ou Safari prétendues.

## Deux essais NVIDIA authentifiés, explicitement autorisés

Modèle `nvidia/nemotron-3.5-lightning-30b-a3b`, endpoint
`https://integrate.api.nvidia.com/v1/chat/completions`, 2026-11-28.
Secret lu uniquement côté processus serveur isolé. Autorisation bornée à une
organisation et l'empreinte exacte de son modèle synthétique à chaque essai.
Contenu source reconstruit et comparé aux exemples du dépôt avant transmission.
Deux appels maximum, pas de retry. Fournisseur désactivé ensuite.

| Cas | HTTP NVIDIA / API | Latence fournisseur mesurée | Schéma 7B.1 | Résultat des contrôles |
|---|---|---:|---|---|
| Usine | 200 / 200 | 743,73 ms | Conforme | REJECTED : aucune proposition acceptée |
| Université | 200 / 200 | 810,21 ms | Conforme | PROPOSAL non approuvée, variable existante et borne exacte conformes |

Le refus usine n'est **pas** compté comme formulation réussie. Les métadonnées
de ce premier essai n'ont pas conservé les codes des contrôles refusés ; aucune
cause précise n'est attribuée rétrospectivement. Les réponses brutes NVIDIA ne
sont pas conservées. Le refus seul ne permet pas de distinguer une sélection
inadaptée d'un refus légitime de gouvernance, même avec HTTP 200 et JSON valide.
Voir le [diagnostic hors ligne](diagnostic-nvidia-7b-factory.md). Les modèles sources et runs
historiques sont inchangés après les deux appels ; aucun solveur n'a été invoqué.
Une première tentative de préparation a échoué localement sur la configuration
du mot de passe E2E, avant tout appel externe ; elle n'est pas une inférence.

## Limites et suite

Lecture seule obligatoire : pas de workflow d'accord des propriétaires pour de
nouvelles contraintes. Pas de DRAFT, publication, modification/relâchement HARD,
nouvelle expression arbitraire, RAG, historique persistant, solveur automatique
ou décision opérationnelle. Kernel, HiGHS, vérificateur, RBAC/RLS inchangés.
Goldens historiques usine 4100 EUR et université 17 conservés par régressions.

Le scanner est complémentaire au consentement et à l'autorisation des seuls
modèles publics/synthétiques ; ce n'est pas une détection universelle de secrets.
Le contexte publié peut contenir des identifiants techniques publics. Une
interprétation française plausible n'est pas une preuve de l'intention métier.
Le quota est partagé en base ; la concurrence est bornée par processus comme 7A.
Annuler la requête navigateur n'annule pas nécessairement l'appel externe.

CI : contrôles Python Linux/Windows et PostgreSQL, types générés, frontend et
deux campagnes E2E séparées configurés dans le workflow. Leur résultat sur le
SHA livré sera vérifié sur la PR ; aucun succès CI n'est présumé dans ce document.
Prochaine action : revue de la PR, puis amélioration ciblée de la sélection
linguistique si un nouvel essai explicitement autorisé conserve les codes de
refus. Concevoir séparément le workflow d'accord avant tout passage DRAFT.
Aucune fusion automatique, aucune Phase 5C/6.
