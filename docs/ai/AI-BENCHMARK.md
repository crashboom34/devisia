# Benchmark BTP reproductible

Trois dossiers synthétiques confrontent les quatre modèles sur le même schéma strict et les mêmes consignes. Le premier vérifie le métré et la fourniture par le client. Le deuxième vérifie l’extraction d’une offre et l’incertitude sur le transport. Le troisième vérifie qu’un CCTP incomplet conserve les données absentes. Le jeu reste volontairement petit. Il ne permet pas de déduire une supériorité générale.

## Exécuter hors ligne

```sh
node scripts/ai-benchmark.mjs --cases
node scripts/ai-benchmark.mjs
node scripts/ai-benchmark.mjs observations.json
deno run --no-config --node-modules-dir=none --lock=deno.lock scripts/ai-benchmark-run.mjs
```

Le premier programme affiche le protocole, ou évalue une liste d’observations. Une observation contient `model`, `caseId`, `status` (success ou error), `output` conforme au schéma demandé et les mesures disponibles `latencyMs`, `inputTokens`, `outputTokens`, `cachedTokens`, `reasoningTokens`, `estimatedUsd`. Chaque combinaison modèle/cas est unique. Une mesure absente reste vide. La notation distingue validité du schéma, nombre de champs exacts sur cinq, réussite métier intégrale et taux d’erreur. Le scoreur conserve chaque résultat par tâche pour éviter qu’une moyenne masque une invention de quantité.

## Essai réel facultatif

La commande Deno ci-dessus affiche le devis maximal préalable. Pour les douze tentatives, il est de **0,448362 USD**, sous les hypothèses tarifaires du registre au 1er décembre 2026. Chaque dossier est borné à 4 096 tokens d’entrée (marge de formatage incluse) et 400 de sortie. L’enveloppe couvre une écriture en cache à 2,5 fois le prix d’entrée et 10 % de supplément régional. L’adaptateur envoie un texte court, sans outil, avec traitement Standard. Les évolutions de prix imposent de réviser ce calcul.

Après vérification des tarifs, de l’accès du projet et de l’enveloppe restante de cette phase, l’opérateur peut lancer depuis un seul poste de qualification :

```sh
deno run --no-config --node-modules-dir=none --lock=deno.lock --env-file=supabase/functions/.env --allow-env --allow-read --allow-write --allow-sys=homedir --allow-net=api.openai.com scripts/ai-benchmark-run.mjs --live-verified-rates
```

Le runner réutilise l’adaptateur de production. Il réserve chaque tentative sur disque dans le profil opérateur, sous `.devisia/benchmark-v1/`, avant le départ réseau. Un redémarrage garde les tentatives déjà engagées, y compris les résultats ambigus. Garder ce dossier pour toute la phase. La première erreur interrompt la série en cours. Le coût affiché par observation provient des tokens déclarés et du tarif publié. Le relevé fournisseur fait foi pour la facturation. Si un autre essai réel a déjà consommé une partie de la limite de 1 USD, déduire sa dépense avant tout lancement.

## Résultat historique de V1 hors ligne

Lors de la livraison V1, la clé locale du projet était absente et les 12 cellules fournisseur restaient non mesurées. Aucun classement de qualité, coût moyen réel ou avantage d’un modèle n’en découle. Les tests de notation vérifient des réponses synthétiques correctes, inexactes, invalides et manquantes.

## Qualification connectée V1.1 du 1er décembre 2026

Le premier appel réel sur Luna a renvoyé la réponse attendue en 3 816 ms avec 18 tokens d’entrée et 5 de sortie. Ensuite, le runner du commit `5ab52fd` a exécuté ses douze essais. Le maximum recalculé aux tarifs Standard court contexte, pour les douze essais seuls, était de **0,448362 USD**. Le coût calculé d’après l’usage retourné atteint **0,0137252 USD**. Les réponses et les mesures de chaque appel sont conservées dans [le relevé synthétique](AI-MESURES-V1-1.json).

| Modèle | Cas exacts sur 3 | Champs exacts sur 15 | Tokens entrée / sortie | Latence moyenne | Coût des 3 cas (USD) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Luna | 2 | 14 | 512 / 194 | 2 244 ms | 0,0001482 |
| Terra | 2 | 14 | 512 / 175 | 2 086 ms | 0,001387 |
| Sol | 3 | 15 | 569 / 106 | 1 702 ms | 0,002198 |
| Astra | 2 | 14 | 569 / 136 | 3 016 ms | 0,009992 |

Les douze réponses respectent le schéma. Les trois écarts concernent uniquement « sacs » au lieu de « sac ». Les quatre modèles ont conservé la quantité de douze sacs et l’absence de métré dans le CCTP. L’égalité stricte du protocole a été maintenue pour préserver la comparaison avec V1. Une normalisation métier du pluriel donnerait 12 cas sur 12.

### Quatre questions métier complémentaires par modèle

Le même adaptateur a reçu quatre dossiers courts exigeant une description et des points de travail en français. Analyse de leurs sorties sur quatre critères : conservation du lot et de la fourniture, précision des questions de chantier, fidélité des deux postes (12 et 9 m²), identification des trois anomalies avant signature (doublon, fourniture client et TVA à justifier). Les prompts, le schéma, les sorties et les mesures sont dans le relevé. Ces essais évaluent du texte synthétique hors du frontend. Le contrôle complexe est une sonde de capacité ; le produit ne possède pas encore de parcours autonome de contrôle technique complet.

| Modèle | Réponses structurées réussies | Tokens entrée / sortie | Latence moyenne | Coût des 4 sondes (USD) |
| --- | ---: | ---: | ---: | ---: |
| Luna | 4/4 | 544 / 392 | 1 459 ms | 0,0002504 |
| Terra | 4/4 | 544 / 316 | 2 553 ms | 0,002124 |
| Sol | 4/4 | 592 / 363 | 2 742 ms | 0,004814 |
| Astra | 4/4 | 592 / 361 | 3 265 ms | 0,019176 |

Les seize réponses ont conservé les faits demandés. Aucun montant ni référence normative inventé dans cet échantillon. Luna pose ses deux questions d’affinage et cite le niveau du sol fini. Terra formule les deux vérifications plus brièvement. Sol explicite le fil d’eau, la pente et les raccords sol-mur. Astra précise le point de raccordement et l’emprise de la douche. Tous signalent correctement la TVA à justifier. Les recommandations par usage, la taille limitée de l’échantillon et les simulations de volume sont détaillées dans [FinOps](AI-FINOPS.md).

Pour l’appel minimal, les douze cas et les seize sondes, on compte **29 inférences**, toutes avec télémétrie et sans erreur, pour **0,0400939 USD** calculé. Aucun token d’entrée mis en cache n’a été observé. Les réservations maximales correspondantes étaient de 0,000599, 0,448362 et 0,338778 USD. Une enveloppe séparée de 0,10 USD était réservée à la recette navigateur. Le plafond combiné était donc de **0,887739 USD** pour cette série. Les deux appels supplémentaires de la recette applicative (0,005855 USD) sont comptés dans [le rapport de qualification](AI-TEST-REPORT.md). La facture et les crédits promotionnels ne sont pas accessibles par ces mesures.
