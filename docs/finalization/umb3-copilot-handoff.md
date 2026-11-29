# UMB-3 - reprise Copilot du 29 novembre 2026

## Etat repris

- Branche locale : `feature/umb-3-data-draft-workspace`
- Base corrective : commit `7252227`
- PR #19 reste ouverte et non fusionnee.
- Le journal Codex joint sous `Pasted markdown.md` n'etait pas present sur le
  disque; la passation et la branche locale ont ete utilisees comme source
  verificable.

## Correctif PostgreSQL des quotas

Le calcul de stockage JSON utilise maintenant `octet_length` sur PostgreSQL et
une longueur binaire SQLite. Il compte les octets UTF-8 effectivement stockes
sans interpreter les sequences d echappement JSON.

Couverture verifiee :
- texte JSON multilignes ;
- caracteres Unicode ;
- backslash echappe ;
- reprise privee de brouillon avec retour a la ligne ;
- RLS PostgreSQL, CAS, idempotence et historique immuable.

## Validations reelles

- UMB-3 donnees/brouillons : 53 passed.
- Suite Python complete : 843 passed, 10 skipped.
- Vitest complet, 2 workers : 332 passed.
- Playwright/PostgreSQL/worker reel : 89 passed, 19 skipped.
- Ruff : passed.
- mypy : 69 fichiers, passed.
- TypeScript typecheck : passed.
- ESLint : passed.
- Build frontend : passed.

Les parcours UMB-3 incluent l import CSV, la reprise apres reconnexion, le
refus d import, l isolation tenant et la resolution reelle. Les references
mathematiques usine, universite et collectif sont conservees par les tests.

## Limites

- Les tests NVIDIA restent hors appel heberge reel. Aucun secret NVIDIA n'est
  utilise ni ajouté aux commits.
- La PR UMB-3 n'a pas encore ete creee dans cette tranche.
- Les captures existantes doivent etre inspectees avant attestation finale.
- PostgreSQL de test a ete demarre via le volume Docker local existant;
  les bases de demonstration n'ont pas ete purgees.

## Prochaine action

1. Inspecter les captures UMB-3 et la matrice de traces.
2. Inspecter exactement les fichiers staged.
3. Creer le commit UMB-3 sur la branche existante.
4. Pousser la branche et ouvrir une PR distincte, dependante de PR #19.
