# Préalable du programme final — CI du main UMB-2

Base : `07a14257ec9548adcfb1a42baba3f2daf825a677`, PR #18 fusionnée.
[CI post-fusion 46200561442](https://github.com/SIMOS21/Optimizer-brain/actions/runs/46200561442)
en échec : Linux/Windows, pytest PostgreSQL, contrats, build/lint/Vitest réussis ;
85 parcours Playwright réussis, 19 assistants ignorés, un échec du dashboard.

L'assertion en échec était `page.getByText("4100").toHaveCount(0)` après avoir
déjà vérifié le run universitaire et l'objectif 17. Cette recherche textuelle
non exacte porte aussi sur les UUID, empreintes et durées du mode expert.
Le journal ne conserve pas l'élément correspondant : sa nature exacte dans
cette exécution passée reste inconnue ; aucune fuite de données n'est affirmée
ni exclue uniquement à partir de ce compteur.

Un nouveau test Vitest reproduit de façon déterministe le faux positif avec
un run universitaire vérifié dont l'UUID contient 4100. L'objectif reste 17,
les décisions sont universitaires et les ressources 9/9 et 2/2 ; la recherche
globale trouve pourtant cette sous-chaîne dans l'identité opaque.

La correction de l'E2E remplace ce compteur ambigu par les contrôles métier :
run/modèle/snapshot universitaire exacts, objectif 17, décisions universitaires,
absence de qty_A/qty_B, ressources universitaires et absence des trois charges
industrielles, absence de tout lien d'artefact vers le tenant usine. Le test
de réponse tardive inter-tenant existant reste intact. Aucun seuil, retry ou
timeout n'est augmenté ; aucune assertion de permission n'est retirée.

Le code du produit, le kernel, HiGHS, le vérificateur, l'API et les règles de
sécurité ne changent pas. Aucun nouveau lot fonctionnel n'est commencé sur une
base déclarée verte à tort. Cette PR préalable sera la base explicite des PR
empilées si elle n'est pas encore fusionnée au moment de la suite du programme.

Validation locale ciblée : **23 Vitest dashboard réussis**, **3 Playwright
dashboard réussis** avec API/PostgreSQL E2E isolés ; TypeScript/build réussis.
Suite Vitest complète : **323 réussis**, 22 fichiers, 20,80 s ; lint réussi.
Le premier passage complet, exécuté pendant d'autres validations locales, a
dépassé les 1000 ms de chargement du mock paresseux de OrganizationMap ; le
passage sans build/E2E simultanés réussit, sans modification de ce test ni délai
augmenté. Cette observation locale reste distincte de l'échec CI du sélecteur.
E2E final après les contrôles supplémentaires de ressources : **3 réussis**, 4,6 s.
CI du correctif : résultats à consigner dans la PR avant de prendre cette base
pour les lots fonctionnels. Les suites Python ne sont pas relancées localement
pour ce changement exclusivement de tests frontend ; leur CI reste obligatoire.

`.local/`, `tatus`, bases et historiques préservés. Aucune fusion automatique.
