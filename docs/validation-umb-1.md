# Validation — UMB-1 Universal Project Builder

Date : 2026-11-28. Base : `990ddd05a6fa4cc375ec84deff4922da7f8ee1da`,
PR #16 fusionnée, [CI main 46161255206](https://github.com/SIMOS21/Optimizer-brain/actions/runs/46161255206)
réussie. Branche : `feature/umb-1-universal-project-builder`.

## Audit et périmètre

AGENTS, spécification complète, roadmap, guide Studio 4B, Organization Graph,
contrats Pydantic/API et composants React existants examinés avant modification.
Audit Git : branche 7B de diagnostic sans modifications suivies, un seul worktree,
aucun stash ou travail NVIDIA dynamique trouvé dans les branches locales/distantes.
L'utilisateur confirme que cette évolution est seulement prévue et autorise UMB-1
sans cette dépendance. Main synchronisé sans reset ; branche dédiée créée.

`tatus` reste non suivi, SHA-256
`29AE5A2C4ACCB7DC1AADC718EF108CAAECDFEFDDBDE17DE2913C4213183185F8`.
Configurations et secrets `.local/` préservés ; nouveaux journaux et artefacts
de validation restent privés/ignorés. Les tests PostgreSQL de reset utilisent
uniquement `optimizer_brain_test` ; les parcours UI ajoutent leurs données
synthétiques à `optimizer_brain_e2e`, sans purge. La base de démonstration et ses
historiques ne sont pas réinitialisés.

## Architecture avant / après

Avant : formulaire d'organisation et registre de départements, mais import JSON
nécessaire pour démarrer une structure. GraphCanvas/OrganizationMap, GraphCreate,
publication et stockage immuable existaient déjà.

Après : deux routes React paresseuses (`/projects/new`,
`/organizations/{org}/project-builder`) et un parcours en sept étapes. Organisation
nouvelle ou existante, registre des départements et responsables, ressources,
capacités/unités, relations, variables préparées, carte et résumé, validation et
enregistrement DRAFT. Les contrôles graphiques et la consultation des snapshots
réutilisent les composants existants. Mode métier par défaut, JSON expert facultatif.

Un POST sécurisé supplémentaire valide en lecture seule GraphCreate et les
préparations de variables. Il réutilise le contrôle de graphe de l'enregistrement,
les schémas/validateur d'unités du kernel et des comparaisons rationnelles exactes
des bornes/domaines. Il ne compile pas un faux modèle avec objectif de convenance.
Le document normalisé et ordonné du serveur est celui enregistré puis relu.
Les détails sont dans [l'ADR 0017](decision-records/0017-universal-project-builder-foundations.md).

## Parcours personnalisé réellement testé

Les tests UI créent « Collectif des Rives » avec des clés distinctes par essai,
puis enregistrent **Coordination des Rives**, **Atelier partagé** et **Mobilité
douce**, avec le membre ADMIN courant choisi explicitement comme responsable.
Les référents descriptifs du graphe restent distincts et peuvent être non renseignés.

Une ressource « Temps partagé », propriété de Coordination, est autorisée à
l'Atelier et à Mobilité. Sa capacité saisie exactement est
`12.000000000000000001 hour`. L'utilisateur déclare explicitement une arête
USES_RESOURCE Atelier → ressource et une arête DEPENDS_ON Mobilité → Coordination.
La carte affiche uniquement ces relations, sans consommation ni coefficient.

Une variable CONTINUOUS « Heures préparées » est préparée pour l'Atelier, borne
basse `0.000000000000000001`, borne haute `12.000000000000000001`, unité hour.
Elle reste locale. La structure est validée au serveur, enregistrée DRAFT et relue.
Le test desktop publie ensuite uniquement après confirmation distincte ADMIN.
Les autres captures conservent le statut DRAFT. Aucun modèle, objectif ou run
n'est créé pendant ce parcours.

## Persistance réelle et limites visibles

| Élément | État réel |
|---|---|
| Organisation | Serveur après son bouton explicite ; choisir un espace existant n'en crée pas |
| Départements / responsable authentifié | Registre serveur après chaque enregistrement ADMIN |
| Référent descriptif, ressources, capacités, relations, provenance | Locaux avant sauvegarde, puis dans le snapshot GraphCreate DRAFT |
| Publication | État distinct après confirmation et contrôle serveur APPROVER/ADMIN |
| Variables / noms explicatifs | Préparation en mémoire seulement, perdue au départ/rechargement/changement de tenant |
| Fragments, objectif, contraintes de consommation, modèle complet | Non créés ; persistance canonique réservée à UMB-2 |
| Consommations, marges, résultats | Inconnus ; ressources qualifiées NON MODÉLISÉES, aucun calcul lancé |

Les retours arrière ne prétendent pas annuler une écriture d'organisation ou de
département. Les lignes locales peuvent être corrigées/retirées avant sauvegarde.
Le registre déjà enregistré n'est pas renommé/supprimé par une API inventée.
Les identifiants de paramètre et de liaison future sont visibles et modifiables ;
ce ne sont pas des équations ni des valeurs métier supposées.

Les API actuelles ne fournissent pas un annuaire nominatif complet : les autres
membres sont identifiés par leur identifiant et rôle, sans nom inventé. Le
sélecteur utilise les membres actifs du registre de rôles adaptés, sans attribution
de rôle. L'identité descriptive du graphe ne constitue pas une autorité authentifiée.

La création de nouvel espace conserve la politique existante pour **tout compte
authentifié**, y compris un compte VIEWER dans un autre tenant : seul le serveur
le rend ADMIN de son nouvel espace. Cela n'accorde aucun droit dans l'ancien
tenant, où VIEWER ne crée ni département/graphe ni publication. BUILDER utilise
les départements enregistrés sans pouvoir nommer de nouveaux responsables.

## Contrats et sécurité

Routes sous `/api/v1` : POST organisations, GET organisation et membres,
GET/POST départements, POST `organizations/{org}/project-builder/validate`,
POST graphes, GET graphe enregistré, POST publication de ce graphe.
Les contrats OpenAPI et TypeScript sont régénérés depuis le serveur.

Le nouveau validateur renvoie STRUCTURE_AND_VARIABLE_PREPARATION, LOCAL_ONLY,
UNMODELED et l'empreinte du graphe/paramètres seuls. Il n'annonce ni modèle
mathématique complet valide, ni faisabilité, ni optimalité. Les variables sont
limitées à des bornes scalaires, sans indices dans cette tranche.

Les nombres restent textuels exacts. Les sorties Pydantic `1E-18` sont désormais
acceptées comme telles par les champs Decimal de sortie des paramètres et bornes ;
les entrées et règles mathématiques ne sont pas relâchées. NaN/Infinity sont refusés.
La normalisation serveur évite les faux écarts de notation/ordre à la relecture.

Mutations protégées par verrou synchrone, AbortController et ticket de session.
Réponses tardives après changement de tenant ignorées. Après réponse perdue du
POST graphe : document figé, répétition explicite identique, idempotence serveur
existante et GET de relecture. Un conflit définitif avant accusé d'enregistrement
permet une correction de version avec nouvelle validation. Aucun retry automatique.

Aucune modification du kernel, HiGHS, vérificateur, compositeur, logique des
scénarios, RLS/RBAC, sessions, modèles publiés ou historiques. Aucune migration
ou dépendance ajoutée. Les sources approved restent une déclaration confirmée,
pas une publication ou un accord de propriétaire simulé.

NVIDIA 7A/7B, paramètres, autorisations d'export et quotas inchangés. Aucun appel
hébergé effectué. Les requêtes du parcours ne ciblent ni solver, ni modèle,
ni scénario, ni assistant. Les assistants existants sont testés séparément avec
leur fournisseur simulé explicite, sans clé réelle.

## Tests exécutés localement

- API ciblée + contrats Studio : **51 réussis** sur SQLite/PostgreSQL réels.
- Python complet : **747 réussis, 10 ignorés**, 341,29 s sous Windows/Python 3.14.
  Les ignorés correspondent aux variantes déjà non applicables et au test POSIX.
- Ruff, formatage Python, mypy : réussis, **63 sources** vérifiées par mypy.
- TypeScript, build et ESLint : réussis. Avertissement externe de directive du
  runtime React au build ; deux dépréciations externes Python, sans échec.
- Vitest final : **309 réussis**, 21 fichiers, dont le libellé de département normalisé par le serveur.
- Playwright NVIDIA désactivé : **76 réussis**, dont 67 historiques et 9 UMB-1 ;
  19 tests assistant volontairement ignorés dans cette campagne dédiée hors ligne.
- Campagne avec fournisseur simulé : **28 réussis** (19 assistants 7A/7B + 9 UMB-1).
- UMB-1 final après normalisation des noms et captures complètes : **9 réussis**, 20,2 s.

Tests de référence usine **4100 EUR** et université **17** conservés. Le parcours
personnalisé ne reçoit aucun objectif attendu artificiel : il ne crée pas de modèle.

Cas négatifs couverts : VIEWER/APPROVER sans création dans le tenant actif,
BUILDER sans création de département ni publication, unité invalide, références
inconnues/étrangères, variables dupliquées, domaines/bornes invalides, provenance
non confirmée, double clic, validation révoquée après édition, réponse tardive
inter-tenant, conflit de version et réponse de sauvegarde perdue.

Le premier passage UI a révélé le lien profond `/projects/new` perdu à la connexion ;
la liste des routes locales conservées a été corrigée. Les sélecteurs E2E utilisent
les noms accessibles des combobox ; l'aide de capacité est séparée de son libellé.
Les noms de département entourés d'espaces sont comparés à leur forme normalisée
par le serveur, sans signaler à tort un échec après une écriture réussie.
Les parcours complets repassent sans augmenter les timeouts ou ajouter de retries.

## Captures et livraison

Captures du Studio compilé, données synthétiques uniquement :

- [Prévisualisation 1440](screenshots/umb-1/umb-preview-1440.png)
- [DRAFT 1440](screenshots/umb-1/umb-draft-1440.png)
- [Prévisualisation 390](screenshots/umb-1/umb-preview-390.png)
- [DRAFT 390](screenshots/umb-1/umb-draft-390.png)

Le dossier contient aussi 1280 et 768 px. Navigation clavier, focus et mouvement
réduit exercés, absence de débordement horizontal vérifiée aux quatre résolutions.
Chromium seulement ; aucune certification d'accessibilité ou validation Safari/Firefox
prétendue. Pas de benchmark de très grandes structures annoncé.

Les CI push et PR du SHA livré seront vérifiées et liées dans la PR ; aucun succès
à distance n'est présumé avant leur exécution. Aucune fusion automatique.
Prochaine action : revue UMB-1, puis conception séparée d'UMB-2 pour les vrais
fragments/contraintes/objectifs et la persistance des variables. La politique
NVIDIA dynamique reste une phase distincte ; ni 5C ni 6 ne sont commencées.
