# Devisia • Laboratoire V3

Distribution autonome des cinq moteurs métier. Les 43 fichiers du laboratoire sont ceux de l'archive initiale. Ce guide et SHA256SUMS-LAB ont été ajoutés pour la récupération depuis GitHub. Les chemins de travail du mandat concernent le poste Windows. Le récit du laboratoire décrit la situation avant publication.

## Reprise avec Codex

1. Récupérer uniquement ce dossier depuis la branche `handoff/devisia-v3-laboratoire`, en vérifiant le commit communiqué. Utiliser une extraction Git sans conversion de fins de ligne. Aucune fusion avec le projet.
2. Contrôler les 44 entrées de `SHA256SUMS-LAB` et les 22 entrées de `reference/SHA256SUMS`. Ne pas modifier le laboratoire de référence.
3. Lire [le mandat complet](MISSION-CODEX.txt), [la reprise](REPRISE.md), [le suivi](docs/operations/BTP-SUITE-V3-EXECUTION.md) et [les contrats](reference/README.md).
4. Avec Python 3.10+ et Node 24, depuis le dossier contenant ce guide, lancer `python -B -X utf8 verify_all.py`. Sous Windows définir aussi `$env:PYTHONUTF8='1'` pour les processus enfants. Aucune installation npm nécessaire pour ces tests.
5. Contrôler les résultats dans [le journal de référence](TESTS.txt). Le fichier RAPPORT.html se consulte localement.

Pour une extraction avec Git, depuis un dépôt ayant récupéré le commit, utiliser `git archive --format=zip --output=CHEMIN_NEUF SHA:handoff/devisia-v3-laboratoire` puis extraire dans un dossier vide. Git travaille localement. Les chemins des fichiers extraits commencent directement à la racine du laboratoire.

## Périmètre

Les extensions Estimator et Observator complètent les bases installées. Préserver Connect V2.2 et les travaux locaux plus récents. Le code de l'application intégré, les données professionnelles et les secrets sont exclus de ce dossier. Les essais isolés ne qualifient ni les permissions serveur, ni les migrations, ni la production.
