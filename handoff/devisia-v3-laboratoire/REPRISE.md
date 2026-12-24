# Devisia BTP V3 • reprise locale

Ce dossier est un laboratoire autonome. Extraire le ZIP hors des worktrees et des dossiers surveillés par Connect. Le mandat original est dans MISSION-CODEX.txt. Lire aussi docs/operations/BTP-SUITE-V3-EXECUTION.md.

## Rejouer

Depuis le dossier extrait, employer Python 3.10+ et Node 24. Aucune installation de package nécessaire. Sous PowerShell :

~~~powershell
$env:PYTHONUTF8='1'
python -B verify_all.py
~~~

Le programme contrôle les 22 empreintes du manifeste dans reference, rejoue verify.py et compare les moteurs, y compris les refus. Il lance ensuite les tests Node. Respecter les octets LF dans reference. Les tests Node seuls se lancent avec `node --test tests/flow.test.mjs`. Un tsconfig est fourni pour le compilateur TypeScript local du projet. Le contrôle statique reste à faire avant intégration.

## Consigne à transmettre à Codex sur le PC

Ouvre D:\Devisia-Connect-v22. Lis MISSION-CODEX.txt dans ce dossier extrait et exécute ce mandat en conservant toutes ses restrictions. Commence par identifier et sécuriser la base locale, les travaux en cours et les consignes STOP-BENCH. Vérifie le SHA fd469ef1bd1dd5cf793e6b8579073ae2f87353a8 et les éventuels descendants. Utilise un worktree indépendant. Rejoue python -B verify_all.py dans le laboratoire. Utilise les modules src comme propositions de calcul après revue, adapte-les aux contrats du dépôt et conserve les tests. Ne remplace aucun moteur historique en bloc. Ne mélange pas les fichiers de démonstration et les données de l'application. Poursuis ensuite l'intégration, les contrôles d'accès, les migrations locales, les 40 étapes et la qualification demandée. Aucun push, déploiement, accès distant à une base ou usage de données professionnelles.

## Contrats

Voir reference/README.md, les exemples JSON et tests/flow.test.mjs. Les entrées numériques sont des entiers sûrs ou des chaînes décimales positives ou nulles avec point, au plus 12 chiffres entiers et 10 fractionnaires. Les prix de vente, dépenses et budgets de Profit sont au centime. Les fractions restent exactes dans les fonctions. La restitution des taux unitaires et quantités est limitée à 10 décimales. Pour les calculs chaînés à haute précision, conserver le prix de colis et son contenu plutôt que de réutiliser un taux arrondi. Le banc compare les valeurs numériques avec une tolérance absolue de 0,00000000005 et les autres champs à l'identique. La parité vaut seulement pour les cas rejoués.

- material utilise des profils indicatifs. Contrôler les caractéristiques sur chaque fiche avant toute validation métier.
- observe compare une série homologuée et des lignes déjà rapprochées. Ses propositions d’avoir restent à relire.
- reconcile opère sur une seule ligne de commande. Les lignes de documents doivent avoir des clés immuables et des quantités déjà normalisées. Les avoirs sont des avoirs de prix affectés. Vérifier les retours, factures manquantes et l’affectation des frais en amont. L’écart est net par ligne. Ne pas additionner ses alertes et celles de observe pour la même pièce.
- purchaseTask transfère le réalisé et le solde d’engagement déjà calculé. Dans cet adaptateur seulement, ordered contient le solde ouvert et billed_on_order vaut zéro. Ne pas réintégrer la commande brute en parallèle. Sans cet adaptateur, profit suit le contrat Python. L'usage du montant facturé comme part de commande libérée est incorrect si les prix diffèrent.
- estimate suppose que les charges communes sont déjà réparties une seule fois. audit attend une liste de contrôles préparée par le responsable. L’outil ne valide aucune règle fiscale ou structurelle.
- profit conserve max_discount_pct pour comparaison avec la référence. Utiliser safeDiscount pour vérifier le seuil après arrondi de la vente au centime. null signifie qu’aucune remise positive ou nulle ne convient.

La cohérence du champ org ne remplace jamais les droits serveur. Aucun branchement à un compte ou à une base.
