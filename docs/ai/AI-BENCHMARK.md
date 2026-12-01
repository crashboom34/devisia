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

## Résultat de cette livraison

Aucune clé locale du projet. Les 12 cellules fournisseur sont non mesurées. Aucun classement de qualité, coût moyen réel ou avantage d’un modèle n’en découle. Les tests de notation vérifient des réponses synthétiques correctes, inexactes, invalides et manquantes.
