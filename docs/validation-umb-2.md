# Validation — UMB-2 Visual Mathematical Model Builder

Date : 2026-11-28. Base vérifiée :
`0108fe34ad889fae05003d214be4370cc4cda695`, PR #17 fusionnée et
[CI main 46184137812](https://github.com/SIMOS21/Optimizer-brain/actions/runs/46184137812)
réussie. Branche `feature/umb-2-visual-mathematical-model-builder`.

## Audit et architecture livrée

AGENTS, spécification complète, roadmap, guide UMB-1, ADR 0017, schémas du
kernel/compositeur, services, contrats API et parcours UI inspectés. Un seul
worktree, aucun changement suivi initial. Références synchronisées, main avancé
uniquement en fast-forward, branche créée depuis cette base.

Le compositeur existant possède déjà DepartmentFragment, VariableImport,
ParameterImport, ResourceUse, contraintes HARD et objectif unique. Le stockage
exige un graphe PUBLISHED exact, puis publication distincte du modèle.
Le travail ajoute les formulaires et la preview ; il ne remplace aucun moteur.

- `frontend/src/features/model-builder/` : saisie typée, lignes locales éditables,
  assemblage de fragments, import explicite, prévisualisation et enregistrement.
- Navigation et route paresseuse `/organizations/{org}/model-builder` ; modèle
  publié présélectionné par lien local dans Optimization Center, sans lancement.
- `brain/platform/service.py` : extraction du contrôle de création dans
  prepare_model, réutilisé par preview et création. Verrou de création conservé.
- `brain/platform/schemas.py` : ModelPreview ; `brain/platform/api.py` : unique
  nouvelle route POST `/api/v1/organizations/{org}/model-builder/preview`.
- Contrats OpenAPI/TypeScript régénérés ; sortie Decimal scientifique finie
  acceptée pour les coefficients/RHS sans conversion flottante JavaScript.

Entrée preview : ModelCreate existant, avec graph_snapshot_id et OrganizationModel.
Sortie : identité du tenant et du graphe, graph_content_hash, content_hash,
CompositionDocument réel, scope **COMPILED_NOT_SOLVED**. Sans modèle, audit, job,
run ou appel au solveur. La création réutilise POST /model-versions ; le Studio
enregistre la source canonique reçue, relit le DRAFT et compare les empreintes.

Variables dans le fragment propriétaire, imports explicites avec versions,
ResourceUse réels par contributeur et capacités du graphe publié intactes.
Une relation visuelle ne crée aucun coefficient. Les libellés métier restent
des métadonnées locales, hors contrat DSL ; aucune préparation UMB-1 restaurée.

## Université réellement saisie dans le Studio

Le parcours E2E saisit les variables binaires course_mathematics, course_languages,
course_science, leurs propriétaires, les six contributions explicites aux
ressources budget et rooms, les imports de Facilities et la contrainte minimale.
La preview reçue est contrôlée avant tout enregistrement. L'IR réelle contient :

```text
course_mathematics, course_languages, course_science ∈ {0,1}
6 course_mathematics + 4 course_languages + 3 course_science <= 9 EUR
1 course_mathematics + 1 course_languages + 1 course_science <= 2 unit
1 course_mathematics + 1 course_languages + 1 course_science >= 1
MAX 10 course_mathematics + 8 course_languages + 7 course_science [unit]
```

Le RHS DSL des capacités référence les paramètres publiés ; leur résolution en
9/2 provient du kernel, pas de React. Les assertions contrôlent aussi les termes
rationnels de l'IR. La source canonique, le graphe et les empreintes de la preview
et du DRAFT relu sont identiques. Aucun job avant publication et confirmation.

Résultat observé après lancement distinct avec worker réel :
**mathématiques=1, langues=0, sciences=1**, objectif **17 unit**,
budget **9/9 EUR**, créneaux **2/2 unit**, marges **0** et vérification indépendante
réussie. Les assertions lisent aussi le run conservé et ses mesures serveur.
Ce score synthétique n'est pas présenté comme un gain économique.

## Usine et organisation personnalisée

Usine reconstruite visuellement : variables entières qty_A/qty_B déclarées par
Sales ; imports explicites Production/Finance/Logistics ; contributions machine
(2,1), budget (100,200), livraison (1,1) avec unités ; objectif (80,60) EUR.
Après publication et lancement séparés : **qty_A=40, qty_B=15**, **4100 EUR**,
vérification indépendante réussie. L'historique de référence n'est pas modifié.

Collectif Azur synthétique : nouvelle organisation/département/graphe préparés
par les API sécurisées existantes, puis **modèle entièrement saisi dans les
formulaires**. Variable CONTINUOUS allocation, 0..10 unit, capacité partagée
5 hour et consommation 1 hour/unit ; égalité allocation=3, contrainte <= au
paramètre de capacité explicitement importé ; MIN 2 EUR/unit × allocation.
Après publication et lancement distincts : **allocation=3**, **6 EUR**, plan
indépendamment vérifié. Aucun secteur ou résultat codé en dur dans le produit.

## Sécurité, régression et incidents couverts

ADMIN/BUILDER créent les modèles ; ADMIN/APPROVER publient. VIEWER ne voit aucun
contrôle d'écriture dans son tenant et reste refusé hors tenant. Les règles
actuelles ne fournissent pas d'ACL fine par département : propriété déclarée
et approved ne sont pas des signatures d'approbateurs individuels. Aucun nouveau
droit, rôle, export ou contournement de RLS n'est introduit.

Tests backend : preview sans écriture/solveur/fournisseur ; équivalence exacte
preview/création ; graphe DRAFT ou différent refusé ; paramètres modifiés,
propriété incorrecte, variables dupliquées, références/imports manquants, unités,
bornes, coefficients invalides, objectif absent et sources non approuvées ;
SOFT/code libre refusés ; décimal 1E-18 conservé en rationnel 1/10^18 dans l'IR.
Deux créations PostgreSQL concurrentes identiques produisent une version et un
seul audit ; contenu différent sous la même version refusé.

Tests UI : compilation invalidée après édition, droits, double clic, réponse de
sauvegarde perdue avec répétition identique, refus définitif déverrouillant la
correction, réponse tardive après changement d'organisation, absence de job
implicite et unité refusée par le vrai compilateur. Le serveur conserve ses
contrôles lors de la répétition et de la publication.

Le premier test réel a révélé que la connexion retirait `?graph=…` du lien
profond. App conserve désormais la recherche uniquement sur les chemins locaux
déjà autorisés. Les premiers tests négatifs ont été corrigés pour ne pas supposer
un accès VIEWER à l'université ni des contraintes explicites dans le fixture usine.
Aucune permission ou validation n'a été relâchée pour les faire passer.

## Validations exécutées

- API/composition/contrats ciblés SQLite + PostgreSQL : **50 réussis**, 65,49 s.
- Vitest complet final : **322 réussis**, 22 fichiers, 30,47 s,
  dont normalisation Unicode de version et refus d'une réponse hors tenant.
- Playwright UMB-2 avant ajustement de lisibilité mobile : **10 réussis**, 49,7 s.
- TypeScript, build, ESLint, Ruff, formatage et mypy : réussis (63 sources mypy).
- Python complet avec PostgreSQL réel : **790 réussis, 10 ignorés**, 443,45 s
  sous Windows/Python 3.14. Les ignorés correspondent aux variantes déjà non
  applicables et au test POSIX. Les 14 tests historiques et goldens sont conservés.
- Playwright complet après ajustement mobile : **86 réussis, 19 ignorés**, 5,2 min.
  Les 19 assistants sont volontairement ignorés lorsque le fournisseur est désactivé.
- Campagne séparée sur le dernier build : **29 réussis**, 1,3 min
  (19 assistants 7A/7B simulés + 10 parcours UMB-2). Les captures de cette
  campagne sont celles livrées. Saisie/sauvegarde au clavier et défilement du
  tableau au clavier à 390 px réellement exercés, sans augmentation de timeout.

Deux dépréciations externes sous Python 3.14 et avertissement du runtime React
au build, sans échec. Aucun résultat CI du nouveau commit présumé avant exécution.
Les liens et résultats push/PR seront consignés dans la PR de revue.

## Captures et limites

Captures de compilation et DRAFT aux largeurs 1440, 1280, 768 et 390 px dans
`docs/screenshots/umb-2/`. Après inspection des premières captures, les tableaux
sur mobile ont reçu une largeur minimale lisible, un défilement horizontal
interne, un nom accessible et un focus clavier. Le document entier ne déborde pas.

- [Compilation desktop 1440](screenshots/umb-2/umb2-university-preview-1440.png)
- [DRAFT desktop 1440](screenshots/umb-2/umb2-university-draft-1440.png)
- [Compilation mobile 390](screenshots/umb-2/umb2-university-preview-390.png)
- [DRAFT mobile 390](screenshots/umb-2/umb2-university-draft-390.png)

Commandes reproductibles (URLs PostgreSQL de test et mot de passe E2E fournis
par environnement serveur, jamais versionnés) :

```powershell
python -m pytest -q
python -m ruff check brain tests migrations scripts
python -m ruff format --check brain/platform tests/test_model_builder.py
python -m mypy
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend test
python -m scripts.studio_e2e --env-file .local/e2e.env --skip-build
python -m scripts.studio_e2e --env-file .local/e2e.env --skip-build --assistant-fixture assistant.spec.ts formulation.spec.ts model-builder.spec.ts
```

Les tests PostgreSQL refusent toute base autre qu'optimizer_brain_test. La
campagne UI utilise optimizer_brain_e2e, avec ses ports/configuration distincts,
sans purge. Le fournisseur assistant de cette commande est explicitement simulé.

Variables scalaires uniquement. Coefficients/bornes numériques, RHS numérique
ou paramètre partagé importé. Pas de nouveaux paramètres locaux, indices, SOFT,
multiobjectif ou sauvegarde serveur du formulaire inachevé/libellé de variable.
Le modèle DRAFT enregistré contient réellement ses fragments, paramètres et
équations. Compilation ≠ faisabilité/optimalité ; les résultats ultérieurs
restent soumis aux tolérances et à la vérification indépendante existantes.
Chromium uniquement ; pas de certification globale d'accessibilité ou benchmark
de très grandes structures revendiqués.

Kernel, HiGHS, vérificateur, compositeur, migrations et NVIDIA 7A/7B inchangés.
Aucun appel NVIDIA hébergé ; pas de politique NVIDIA dynamique, 5C ou 6.
`.local/`, bases de démonstration et historiques préservés. `tatus` reste non suivi,
SHA-256 `29AE5A2C4ACCB7DC1AADC718EF108CAAECDFEFDDBDE17DE2913C4213183185F8`.

Choix détaillés : [ADR 0018](decision-records/0018-visual-mathematical-model-builder.md).
Utilisation : [guide UMB-2](visual-mathematical-model-builder.md).
Prochaine action : revue de la PR UMB-2, sans fusion automatique.
