# ADR 0016 — Propositions de contraintes non approuvées et preuves exactes

Date : 2026-11-28. Statut : accepté pour la première tranche 7B.

## Contexte

7A sélectionne des faits déjà vérifiés ; il ne peut pas formuler une nouvelle
règle. Le DSL ne connaît que HARD et le compilateur refuse une origine non
approuvée. Les accords de 5B-2 portent sur les changements autorisés par une
politique publiée, pas sur l'ajout de contraintes. Aucun accord ne peut être
déduit du rôle de créateur, d'une session ADMIN ou d'une réponse NVIDIA.

## Décision

Ajouter une frontière optionnelle `brain/constraint_assistant`, distincte du
kernel. Le fournisseur reçoit une intention publique/synthétique consentie,
un catalogue minimal et des alias numériques extraits du texte. Sa sortie
`7B.1` sélectionne uniquement une opération et des alias. Ni DSL complet,
coefficient libre, borne libre, unité libre, action ni texte explicatif libre.

Deux constructions fermées sont disponibles :

- `ADD_HARD_BOUND` : une variable existante, coefficient identité `1`, opérateur
  explicite et une unique valeur décimale du texte, avec unité compatible.
- `ADD_HARD_RESOURCE_LIMIT` : reprise exacte de la contrainte canonique `<=`
  d'une ressource et de son paramètre de capacité publié. Une borne explicite
  ou un sens opposé ne peut pas être ignoré.

Tout autre cas nécessite une clarification ou un refus. Il s'agit d'une tranche
limitée, sans traduction générale des expressions linéaires ou non linéaires.
Les identifiants et descriptions métier ne sont jamais des instructions serveur.
La sélection linguistique peut se tromper : une proposition reste à confirmer.

Le serveur construit une `Constraint` réelle, `approved=False`, puis un
`ConstraintProposal` avec version, snapshot, empreintes source/proposition,
département, auteur et preuves numériques. Les chaînes décimales deviennent
des `Fraction` exactes ; les échelles d'unités sont rationnelles. React affiche
les chaînes serveur sans calcul de marge, valeur ou résultat.

Le compilateur existant est appelé sur une copie non approuvée et doit refuser
avec `UNAPPROVED`. **Ce refus n'est pas une validation sémantique complète** :
le compilateur s'arrête avant l'analyse des termes de la nouvelle contrainte.
La frontière de formulation effectue donc explicitement les contrôles de
référence, propriétaire, unité et preuve numérique sur ces deux constructions.
Elle ne contourne jamais ce refus en passant `approved=True`.

Pour les seuls diagnostics statiques, une extension de l'IR source est construite
en mémoire avec cette ligne exacte et une origine explicitement non approuvée.
Les intervalles et lignes parallèles du diagnostic existant sont réutilisés.
Seuls conclusion et findings sont exposés ; cette hypothèse n'est ni un modèle
compilé approuvé, ni une entrée solveur, ni un artefact persistant. L'empreinte IR
du rapport de proposition désigne exclusivement l'IR **source**. Aucune nouvelle
empreinte de compilation hypothétique n'est annoncée. Une absence de
contradiction reste `NO_CONCLUSION`, sans faisabilité, IIS ou optimalité.

## Gouvernance et sécurité

Tous les membres actifs peuvent consulter une proposition ; cela ne confère
aucune permission d'écriture, y compris aux VIEWER. Un propriétaire enregistré
doit être actif avec un rôle ADMIN, BUILDER ou APPROVER ; ce contrôle constate
une autorité disponible, **pas son accord**. Le contexte est reconstruit après
l'appel externe avec réauthentification et contrôle des propriétaires.

Les routes sécurisées restent sous tenant/RLS et reconstruisent les artefacts
publiés avec les contrôles d'intégrité existants. Les listes d'autorisation
org + content_hash sont fermées. Prévisualisation exacte et deux confirmations
booléennes sont requises pour tout envoi. Le scanner de données sensibles est
une défense complémentaire, pas un DLP général : seules des intentions déjà
publiques/synthétiques attestées sont admissibles.

Le transport, la limite de concurrence et le quota persistant sont partagés
avec 7A. Les erreurs consomment aussi leur réservation. Aucun retry automatique.
La réservation journalise une empreinte, jamais le prompt. Aucun nouvel outil,
endpoint de publication, solveur, table ou migration. L'historique conversationnel
reste en mémoire dans React, limité aux 20 derniers tours du modèle/tenant.
Une clarification renvoie seulement l'intention active et sa précision, visible
dans le prochain consentement. Navigation et démontage annulent/ignorent les
réponses tardives ; une requête déjà partie peut néanmoins consommer son quota.

## Conséquences

Le parcours s'arrête à PROPOSITION → CONTRÔLES → ACCORD MANQUANT. Aucune création
DRAFT n'est proposée. Un futur workflow explicite d'accord des propriétaires
est nécessaire avant d'envisager DRAFT puis publication. Les modèles publiés,
historiques, kernel, HiGHS, vérificateur et politiques RLS/RBAC restent inchangés.
