# Diagnostic ciblé NVIDIA 7B — refus usine

Date : 2026-11-28. Référence : `e7411bda179bcdbb88ef848a4bedc6a0052b491b`,
PR #15 fusionnée dans `main` (`cbfbb4f581f8bd25407ffa5693b1bbfabc19b91a`).

## Conclusion et degré de preuve

**La cause du refus hébergé antérieur reste inconnue.** Les seules métadonnées
conservées prouvent HTTP NVIDIA/API 200, schéma conforme, résultat REJECTED,
absence de DRAFT, sources/runs inchangés et désactivation après l'essai.
Ni sélection, ni code de refus, ni état historique des propriétaires ne sont
disponibles. Aucun contenu NVIDIA n'est reconstruit ou attribué à cet essai.
Le refus ne suffit pas à prouver une erreur linguistique du fournisseur.

La demande exacte de l'essai peut être reconstruite depuis le pilote local
(sans l'exécuter) : « La production du produit A ne doit pas dépasser 30 unités. »
Le document usine immuable utilisé en E2E correspond exactement au projet
`examples/organizations/factory/project.json` (égalité canonique contrôlée).
Le catalogue algorithmique est :

| Alias | Cible synthétique | Département alias / clé | Unité / domaine |
|---|---|---|---|
| v0 | qty_A | d3 / sales | unit / INTEGER |
| v1 | qty_B | d3 / sales | unit / INTEGER |
| r0 | finance_resource | d0 / finance | EUR / RESOURCE_CAPACITY |
| r1 | logistics_resource | d1 / logistics | unit / RESOURCE_CAPACITY |
| r2 | production_resource | d2 / production | hour / RESOURCE_CAPACITY |

Littéral `n0 = "30"`, unité `unit`, opérateur explicite `<=`, aucune clarification
locale. Avec l'opération ADD_HARD_BOUND et la sélection `v0 / d3 / <= / n0`,
`evaluate()` retourne une PROPOSAL non approuvée : `1 × qty_A <= 30 [unit]`.
La répétition est déterministe ; le modèle source ne change pas.

Lecture PostgreSQL E2E sous le compte applicatif, sans login créé, sans écriture,
sans fournisseur ni solveur : tous les propriétaires du catalogue sont
**actuellement** actifs et autorisés ; cette même sélection produit PROPOSAL.
Ce constat actuel n'est pas un témoignage de leur état lors de l'ancien essai.

**Point d'attention reproductible :** l'exemple JSON du prompt système contient
`target_alias="v0"` et `department_alias="d0"`. Ce couple n'est pas valide pour
le catalogue usine (`v0` appartient à `d3`). Soumettre cet exemple à evaluate()
produit exactement DEPARTMENT_NOT_ALLOWED. Cela démontre un risque d'exemple
mal adapté si le fournisseur le copie ; cela ne démontre pas qu'il l'a copié.
Le prompt et les validations restent inchangés en l'absence de la sélection
réelle. Aucun contournement pour obtenir une acceptation.

## Chemins de refus et couverture

Les hypothèses injectées dans les tests ci-dessous sont des données de test,
jamais une transcription de la réponse NVIDIA perdue.

| Code | Déclencheur vérifié |
|---|---|
| UNKNOWN_REFERENCE | Alias absent ; ou ressource sélectionnée pour une borne de variable |
| DEPARTMENT_NOT_ALLOWED | Département ne correspondant pas à la cible, dont v0/d0 |
| OWNER_AUTHORITY_UNAVAILABLE | Propriétaire absent/inactif/sans autorité disponible |
| AMBIGUOUS_SELECTION | CLARIFY contenant une sélection ; ou informations encore manquantes avec contrainte |
| SENSE_NOT_SUPPORTED_BY_REQUEST | Sens différent de celui explicitement demandé |
| UNIT_MISMATCH | Borne EUR appliquée à une quantité unit |
| CAPACITY_OVERRIDE_FORBIDDEN | Opération ressource ignorant une borne explicite ou un sens opposé |
| OPERATION_NOT_ALLOWED | Mauvais type de cible, sens différent de <=, alias numérique sur capacité canonique |
| CAPACITY_NOT_REQUESTED | Absence du mot capacité dans un contexte interne artificiellement incohérent |
| UNSUPPORTED_RESOURCE | Contrainte interne artificiellement détachée du paramètre canonique de capacité |
| KERNEL_VALIDATION_FAILED | Injection d'une erreur compilateur différente de UNAPPROVED |
| APPROVAL_GATE_INVALID | Injection d'un compilateur qui laisserait passer la proposition non approuvée |

Les quatre derniers scénarios défensifs sont signalés comme injections de faute
interne ; ils ne sont pas des anomalies reproduites sur les sources valides.
Une analyse AST vérifie que la liste fermée des codes d'observation couvre les
12 codes distincts actuellement émis par `refused()`. Les assertions des tests
exercent chaque code, y compris les différentes branches partageant un code.
Alias numérique absent/inconnu et unité manquante conduisent à CLARIFICATION_REQUIRED,
pas à une borne supposée. Les tests de refus répètent l'évaluation pour vérifier
l'égalité des rapports.

## Observation temporaire préparée, aucun nouvel appel autorisé

Le module pur `brain/constraint_assistant/observation.py` fournit `observe()`.
Il n'a ni transport, ni logger, ni accès aux secrets, ni persistance automatique.
Il n'est pas branché en permanence dans l'API ; aucune nouvelle route ou option
d'activation n'est introduite. Lors d'un prochain essai **explicitement autorisé**,
le pilote temporaire pourra conserver en mémoire :

- HTTP fournisseur et API réellement observés (jamais déduits l'un de l'autre).
- Durée fournisseur finie, mesurée ; valeur absente si non mesurée.
- Conformité 7B.1 : true si sélection validée, false après rejet du schéma,
  null si le parseur n'a pas encore été exécuté.
- Opération, opérateur et alias sélectionnés provenant du catalogue courant.
- Statut applicatif et codes fermés des seuls contrôles refusés.

Les alias inconnus sont remplacés par null avec le nom du champ concerné.
Leur texte n'est jamais conservé. Un département connu mais incorrect, comme
d0 pour v0, reste visible avec DEPARTMENT_NOT_ALLOWED : c'est la distinction
nécessaire pour diagnostiquer sans exposer d'identifiant arbitraire.
Les codes inconnus sont comptés, sans texte. Aucun message de contrôle, prompt,
réponse NVIDIA brute, identifiant de tenant/modèle/utilisateur, hash source,
valeur métier ou secret ne figure dans la projection. Un résultat d'un autre
contexte est refusé. Les données d'observation restent éphémères par défaut.

Intégration dans le pilote futur, après autorisation, sans changer evaluate() :

```python
# Le pilote existant mesure HTTP/durée aux frontières transport/API.
# Il utilise parse_selection() ; en cas de rejet, selection=None et schema_rejected=True.
# Ne jamais journaliser ou écrire la réponse brute manipulée en mémoire.
metadata = observe(
    preview,
    selection=validated_selection,
    result=validated_result,  # None si l'évaluation n'a pas eu lieu
    provider_http=observed_provider_status,
    api_http=observed_api_status,
    provider_duration_ms=measured_duration_ms,
    schema_rejected=schema_was_rejected,
)
# Consulter metadata uniquement ; aucun enregistrement automatique.
```

**Aucun nouvel appel NVIDIA effectué pour ce diagnostic.** La présence d'une
clé ou les deux appels autorisés pour l'essai précédent ne valent pas nouvel
accord. Un prochain essai devra préciser nombre d'appels, organisation et
content_hash synthétiques autorisés, prévisualisation consentie, collecte de
ces seules métadonnées puis désactivation. Aucun retry automatique.

## Modifications et validation

Aucune anomalie reproductible de evaluate(), context.py ou formulation.py
n'identifie le refus antérieur. Aucun correctif de prompt, unité, propriété,
provenance, compilation ou validation appliqué. Ajouts limités au collecteur pur,
aux tests et à ce rapport. Aucun changement frontend, contrat HTTP, migration,
kernel, HiGHS, vérificateur, DRAFT ou publication.

Commandes ciblées :

```powershell
python -m pytest -q tests/test_formulation_diagnostics.py tests/test_constraint_assistant.py tests/test_formulation_api.py tests/test_llm_gateway.py tests/test_explanations_api.py
python -m ruff check brain tests migrations scripts
python -m mypy
```

Validation locale finale : **507 réussis, un ignoré** en 76,39 s, SQLite et
PostgreSQL 17 réels inclus. Commande ci-dessus étendue aux suites
`test_kernel.py`, `test_generic_solver.py`, `test_organization.py`,
`test_constraint_diagnostics.py`, `test_scenario_comparison.py`, `test_solver.py`
et `test_api.py`. Ruff et formatage réussis ; mypy : 62 sources contrôlées.
Deux avertissements externes de dépréciation, sans échec. Pas de nouveau test
frontend local requis : aucun code UI, contrat HTTP ou parcours n'est modifié.
La CI standard continue d'exécuter la suite Python complète et les campagnes
frontend existantes sur le nouveau commit ; son état sera indiqué dans la PR.

La CI du main de référence, [46159357097](https://github.com/SIMOS21/Optimizer-brain/actions/runs/46159357097),
est verte : Ubuntu, Windows et PostgreSQL. Les cas de diagnostic interdisent explicitement le réseau, le fournisseur et
les points d'entrée solveur. Les régressions de résolution existantes restent
séparées, hors ligne, pour conserver usine 4100 EUR et université 17.
