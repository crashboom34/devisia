# Runbook opérateur — Centre IA V1.1

Ce document est un **plan de livraison**, pas une autorisation. Il n’exécute aucun changement distant, ne demande aucune clé au lecteur et n’autorise aucun appel payant. Demander le GO explicite du propriétaire juste avant la première mutation distante, après vérification de la cible, de la sauvegarde, de l’exclusion de la phase 2 et du retour arrière disponible.

Le centre se trouve dans **Administration → Intelligence artificielle**, à `/admin/ai`. Seul un compte présent dans `admin_users` avec le rôle exact `super_admin` peut l’ouvrir. Le projet OpenAI, le projet Supabase et le projet Vercel sont trois ressources distinctes.

## Périmètre immuable

La livraison V1.1 contient exactement :

- les migrations `20261201120000_ai_control_center.sql`, puis `20261201120100_ai_estimate_review.sql` ;
- les quatre fonctions `admin-ai-control`, `generate-estimate`, `refine-project` et `regenerate-estimate` ;
- leurs imports sous `supabase/functions/_shared/`, `admin-ai-control/connection.ts` et le `deno.lock` racine ;
- le frontend du même SHA, après les migrations et les fonctions.

Sont exclus :

- `supabase/deferred/20261123140000_p0_b_financial_access_cutover.sql`, dite **phase financière 2** ;
- tout push global du dossier `supabase/migrations/` ;
- `finalize-estimate`, qui n’appartient pas aux quatre fonctions à livrer dans ce lot ;
- toute modification de secret Vercel hors inventaire ci-dessous ;
- tout benchmark connecté, génération OpenAI/OpenRouter ou autre exécution payante ;
- toute suppression de fonction, de ligne métier, de réservation ou d’événement d’usage pendant un retour arrière.

La production observée le 29 novembre est le projet Supabase `fwuwzoxanrmsobwfnbxe` avec **42 versions** approuvées. Cette identité doit être revérifiée au moment du changement ; le handoff n’est pas une preuve suffisante. Le dossier local contient davantage de migrations que la production et ne doit donc jamais servir directement à un `db push` de production.

## Conditions bloquantes et preuves recommandées

La livraison est bloquée si l’autorisation manque, si la cible ou le SHA est incertain, si la sauvegarde à 42 versions n’est pas vérifiée, si la phase 2 apparaît, si le lot contient plus de deux migrations, si le retour applicatif n’est pas disponible, si un secret risque d’être exposé ou si les plafonds ne sont pas actifs.

Les horodatages détaillés, captures non sensibles, empreintes supplémentaires et tableaux de suivi sont recommandés pour faciliter l’audit. Leur absence n’est pas à elle seule un NO-GO si les conditions de sécurité ci-dessus disposent d’une autre preuve fiable.

## Sources de vérité

| Sujet | Source de vérité | Contrôle ou preuve attendue |
| --- | --- | --- |
| Candidat applicatif | SHA Git autorisé et arbre propre | vérifier que le SHA couvre exactement le contenu livré ; branche et état sont utiles à l’audit |
| Base avant changement | profil `production_p0b_p1` dans `scripts/backup/migration_profiles.json` | 42 versions exactes, dans l’ordre |
| Phase 2 | liste racine `forbidden_versions` du même fichier | `20261123140000` absente du registre et du lot |
| Dépendances Edge | `deno.lock` racine | empreinte SHA-256 et `npm:openai@7.65.0` présents |
| Dépendances frontend | `package-lock.json` | `npm ci` sous Node 22 |
| Configuration IA | tables du centre IA | export structurel sans données client ni secret |
| Secrets fournisseur | coffre du projet Supabase Edge | noms et date de rotation seulement dans le reçu |
| Variables frontend | configuration Vercel | inventaire de noms seulement, jamais les valeurs |

Le profil de sauvegarde à 42 versions reste la référence **avant** cette livraison. Après application des deux migrations, le registre attendu comporte 44 versions. Le profil distinct `candidate_ai_control_v1` désigne la séquence attendue de 44 versions. Il est sélectionné explicitement pour le contrôle après livraison. Le test du garde vérifie séparément le refus des états à 42, à 43 et avec phase 2. Avant l’ouverture, contrôler le registre réel avec ce profil, puis produire et restaurer en isolation la première sauvegarde à 44.

## Inventaire des variables, sans valeur

### Supabase Edge — secrets opérateur

- `OPENAI_API_KEY` : clé restreinte au projet OpenAI de Devisia ;
- `OPENAI_PROJECT_ID` : identifiant de projet, si l’organisation en utilise un ;
- `OPENAI_ORG_ID` : identifiant d’organisation, si nécessaire ;
- `OPENROUTER_API_KEY` : secret historique facultatif, uniquement si une route OpenRouter autorisée reste active.

`SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont fournis par le runtime Edge. Ils ne doivent être ni copiés dans Vercel, ni inscrits dans un fichier de recette, ni saisis comme secrets fournisseur.

### Vercel — seuls noms référencés par le dépôt

- `NEXT_PUBLIC_SUPABASE_URL` ;
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

Ne pas ajouter `OPENAI_*`, `OPENROUTER_API_KEY` ou `SUPABASE_SERVICE_ROLE_KEY` à Vercel. Ne pas lancer `vercel env pull`. L’opérateur compare seulement les noms présents dans le périmètre Vercel concerné avec cet inventaire et consigne « présent/absent », sans exporter ni capturer les valeurs.

Le 1er décembre, la recherche côté frontend a trouvé les deux variables publiques Supabase et le marqueur système `NODE_ENV`. Les clés fournisseur et la clé de service Supabase seraient superflues pour ce frontend si elles existaient sur Vercel. L’inventaire distant des noms n’a pas abouti avec la CLI locale faute de session Vercel. Aucune valeur n’a été exportée et aucune variable n’a été supprimée.

Sous Windows, repérer une extension masquée sans lire le contenu avec `Get-ChildItem -LiteralPath supabase/functions -Force -Name` : si `.env.txt` apparaît, ne pas l’ouvrir ni le traiter comme `.env`. Confirmer ensuite la protection avec `git check-ignore supabase/functions/.env supabase/functions/.env.txt .env.local` ; aucun de ces fichiers ne doit être ajouté à Git.

### Saisie locale, qualification uniquement

1. Créer ou ouvrir `supabase/functions/.env` dans un éditeur local, jamais `.env.txt`.
2. Saisir `OPENAI_API_KEY=` puis la valeur fournie directement par le propriétaire. Ajouter `OPENAI_PROJECT_ID=` et `OPENAI_ORG_ID=` seulement s’ils sont requis. Ne pas afficher le fichier dans le terminal et ne pas copier la valeur dans un ticket.
3. Vérifier les noms avec `Get-ChildItem -LiteralPath supabase/functions -Force -Name`, puis l’ignorance Git avec la commande ci-dessus.
4. Servir la pile de qualification avec `supabase functions serve --env-file supabase/functions/.env`. Utiliser une base locale ou un projet de qualification, jamais une clé de production sans autorisation distincte.
5. Après la recette, retirer le fichier secret du poste selon la procédure du propriétaire ou le conserver uniquement dans son emplacement protégé convenu.

`.env.local` ne contient que les deux variables publiques `NEXT_PUBLIC_SUPABASE_*` de l’environnement de qualification.

### Saisie production et séquençage OpenAI

1. Le propriétaire vérifie dans la plateforme OpenAI l’organisation, le projet, les crédits, leur expiration et les limites. Un abonnement ChatGPT et la facturation API restent distincts. [Avantage API des abonnements éligibles](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions)
2. Il crée ou choisit une clé de **projet** limitée à la liste des modèles et aux Responses. La clé n’est jamais transmise par chat, ticket, capture ou dépôt.
3. Un opérateur habilité saisit directement la valeur dans **Supabase → Edge Functions → Secrets**. Le reçu privé ne contient que le nom, le projet ciblé, l’heure UTC, l’acteur et une empreinte interne si le coffre en fournit une. [Gestion des secrets Supabase](https://supabase.com/docs/guides/functions/secrets)
4. `OPENAI_PROJECT_ID` et `OPENAI_ORG_ID` sont ajoutés au même endroit seulement s’ils sont requis. Une valeur OpenAI n’a aucune autre source de vérité.
5. La connexion est d’abord vérifiée par la liste des modèles via `admin-ai-control`. Cette opération ne crée pas de Response payante. Elle écrit seulement le diagnostic de connexion.
6. La clé précédente n’est révoquée qu’après vérification du nouveau secret. En cas d’échec, conserver l’arrêt d’urgence, restaurer le secret précédent dans le coffre et ne lancer aucune génération.

## Porte G0 — candidat et CI

Effectuer ces contrôles sur une copie propre, sans clé fournisseur et avec le réseau fournisseur interdit :

```text
npm ci
npm test -- --maxWorkers=2 --testTimeout=30000 --hookTimeout=60000
npm run lint
npm run typecheck
npm run build
npm audit
deno audit --lock=deno.lock
deno check --no-config --node-modules-dir=none --lock=deno.lock supabase/functions/admin-ai-control/index.ts supabase/functions/generate-estimate/index.ts supabase/functions/refine-project/index.ts supabase/functions/regenerate-estimate/index.ts
deno test --no-config --node-modules-dir=none --lock=deno.lock --allow-env supabase/functions/_tests/
deno run --no-config --node-modules-dir=none --lock=deno.lock scripts/ai-benchmark-run.mjs
```

La commande de benchmark ci-dessus effectue uniquement le calcul hors ligne. Ne jamais ajouter `--live-verified-rates` dans cette livraison. Le test navigateur local exige `PLAYWRIGHT_PATH` et `PLAYWRIGHT_CHROMIUM_PATH`, puis `node tests/ai-control-center.e2e.mjs` ; il utilise uniquement `127.0.0.1`.

Ce dépôt ne contient pas de workflow `.github` à la rédaction. En l’absence de CI distante, conserver les versions Node/Deno, commandes, codes de sortie, SHA et empreintes des deux lockfiles dans la preuve de qualification. Une future CI devrait reproduire les mêmes commandes avec réseau fournisseur bloqué et publier les rapports ; un simple build Vercel ne remplace pas ce gate.

Bloquer si un lockfile change après qualification, si un test est ignoré sans décision, si le build produit un autre SHA ou si une signature de secret est détectée.

## Porte G1 — sauvegarde des 42 migrations

Avant toute migration :

1. Utiliser le flux opérateur de `scripts/backup/` en lecture seule, TLS `verify-full`, PostgreSQL 17 et profil `production_p0b_p1`.
2. Vérifier l’identité `fwuwzoxanrmsobwfnbxe` dans le tableau de bord ouvert par le propriétaire. La corroborer, si le flux opérateur l’expose sans secret, avec l’identité retournée par la connexion contrôlée ; toute divergence est bloquante.
3. Exiger exactement les 42 versions du profil, dont `20261122120000` puis `20261123130000` en fin de séquence approuvée.
4. Échouer si `20261123140000` apparaît dans le registre, le dump ou le dossier de migration ciblé.
5. Produire base et rôles chiffrés, `receipt.json`, empreintes SHA-256 et enveloppe portable. Vérifier le déchiffrement authentifié et le catalogue avec `pg_restore`.
6. Restaurer la sauvegarde sur PostgreSQL 17 isolé, sans réseau, puis comparer registre, schéma, ACL, rôles, contraintes, RLS et volumes au reçu. Les octets Storage nécessitent un inventaire séparé.
7. Sur une copie isolée de cette restauration, avec sorties fournisseur coupées, répéter le lot SQL du SHA candidat. Contrôler le registre 42 → 43 → 44, les privilèges du rôle Edge, les calculs des devis acceptés et les deux admissions simultanées au dernier emplacement de quota. Garder la première restauration à 42 disponible pour le retour.
8. Conserver la sauvegarde précédente jusqu’à validation de la nouvelle. Noter RPO, RTO mesuré et emplacement du paquet hors poste.

Les détails qualifiés restent dans [Sauvegarde et surveillance](../operations/SAUVEGARDE_ET_SURVEILLANCE.md) et [Récupération hors Windows](../operations/RECUPERATION_HORS_WINDOWS.md). Une archive lisible sans restauration testée ne suffit pas.

## Porte G2 — lot SQL ciblé

Créer un répertoire opérateur neuf, hors du dépôt de travail. Avec la même version de Supabase CLI v3 qu’en répétition, récupérer et conserver l’historique de la cible (`supabase migration fetch --remote=<référence>`). Vérifier que ses 42 versions correspondent au profil approuvé. Deux identifiants historiques, `20251024111843` et `20251025091431`, n’ont pas leur fichier dans le checkout. [Procédure ciblée déjà utilisée](../operations/DEVISIA_P0B_P1_RELEASE.md#appliquer-un-seul-fichier-à-la-fois)

Copier ensuite **un seul nouveau fichier à la fois** dans cet historique : `20261201120000_ai_control_center.sql`, puis, après réception du premier passage, `20261201120100_ai_estimate_review.sql`. Pour chaque étape, comparer son SHA-256 au candidat, exécuter `supabase migration list --remote=<référence>` puis `supabase db push --dry-run --remote=<référence>`. Le dry run doit annoncer exactement la version de l’étape. Après autorisation, faire le push depuis ce même répertoire et relire le registre. Aucun fichier différé ni réparation d’historique dans cette séquence.

Avant le premier changement, isoler les anciennes fonctions de génération, régénération et affinage : bloquer leurs points d’entrée au niveau de la passerelle ou appliquer au fournisseur historique une suspension dédiée, avec l’accord du propriétaire et sans toucher aux autres intégrations. Vérifier le refus sur chaque point d’entrée historique, y compris les invocations directes hors frontend. Maintenir cette protection jusqu’à ce que seules les quatre versions attendues soient joignables. L’arrêt d’urgence en base ne s’applique qu’aux binaires qui appellent `reserve_ai_budget`. Si l’isolation des anciennes fonctions ne peut pas être démontrée, différer le changement.

Pendant la fenêtre autorisée :

1. relire une dernière fois projet, registre à 42, sauvegarde valide et absence de phase 2 ;
2. appliquer `20261201120000` seul, relever le registre à 43 et contrôler les privilèges ;
3. activer immédiatement `ai_system_settings.emergency_stop` avant d’exposer les fonctions ;
4. appliquer `20261201120100`, relever le registre à 44 et vérifier que les devis envoyés/acceptés restent actifs ;
5. conserver le reçu de chaque étape et arrêter à la première anomalie.

Le lot crée des tables, modifie des droits et remplace des procédures. Vérifier les accès des anciens binaires sur la restauration avant de les retenir pour un retour arrière. Diagnostiquer tout échec DDL avant reprise.

## Porte G3 — paquet des quatre fonctions

Déployer depuis la racine du même SHA, jamais depuis l’éditeur du tableau de bord. Pour chaque entrée, le bundle doit inclure son graphe d’imports `_shared` et utiliser le `deno.lock` qualifié :

| Ordre | Fonction | Dépendances déterminantes |
| --- | --- | --- |
| 1 | `admin-ai-control` | `connection.ts`, SDK fournisseur, registre des modèles |
| 2 | `generate-estimate` | gateway, budget, routeur, prompts, validation et persistance |
| 3 | `refine-project` | gateway, routeur, prompts et règles BTP déterministes |
| 4 | `regenerate-estimate` | délègue à `generate-estimate`, donc se livre en dernier |

Avant déploiement, vérifier :

- `deno.lock` version 5 et son empreinte inchangée ;
- `npm:openai@7.65.0` épinglé, sans URL de base pilotée par variable ;
- `npm:@supabase/supabase-js@2.58.0` résolu ;
- aucun secret dans le bundle, le diff ou les journaux ;
- CORS avec `Idempotency-Key` pour les parcours métier ;
- authentification et contrôle `super_admin` de `admin-ai-control` ;
- arrêt d’urgence toujours actif.

Conserver pour chaque fonction : SHA applicatif, empreinte du lock, identifiant/version de déploiement, heure UTC, code retour et opérateur. Si une fonction échoue, ne pas poursuivre vers le frontend.

## Porte G4 — frontend et variables Vercel

1. Relever le déploiement production `READY` actuellement servi, son SHA et ses alias. Ce déploiement est le candidat de retour applicatif.
2. Vérifier uniquement la présence des deux noms `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Ne lire ni recopier leurs valeurs.
3. Vérifier que le build du SHA candidat est celui qualifié en G0.
4. Déployer le frontend seulement après les deux migrations et les quatre fonctions.
5. Vérifier l’état `READY`, le SHA et l’alias avant de faire une recette. Un aperçu Vercel ou un autre projet Supabase ne vaut pas production.

## Porte G5 — fumée sans inférence payante

Garder `emergency_stop=true` et ne pas créer de Response fournisseur.

- Envoyer une prérequête `OPTIONS` aux quatre fonctions ; attendre un succès CORS et l’en-tête `Idempotency-Key` lorsque prévu.
- Appeler `admin-ai-control` sans authentification ; attendre `401` et aucune donnée sensible.
- Vérifier qu’un administrateur ordinaire est refusé et qu’un `super_admin` ouvre `/admin/ai`.
- Contrôler la lecture des fournisseurs, modèles, abonnements, règles, modes, consommations et budgets.
- Confirmer en base que le budget global existe, que l’arrêt d’urgence est actif et qu’aucune réservation/usage n’a été créé par ces contrôles.
- Depuis le super administrateur, tester **uniquement la connexion OpenAI** : liste des modèles, pas de génération. Vérifier le projet attendu, l’absence de secret dans la réponse et le diagnostic horodaté.
- Avant une synchronisation, exporter le registre des modèles sans `api_key`. Après synchronisation, vérifier qu’aucun modèle inconnu n’est actif, qu’aucun prix nul n’est traité comme gratuit et que les libellés personnalisés n’ont pas été écrasés.
- La mutation de routage se recette sur le plan de test isolé. Sauvegarder la règle, son ID et son ordre de priorité. Vérifier le modèle obtenu à la demande suivante, rétablir les valeurs initiales et relire la règle et ses entrées d’audit avant toute ouverture. En production, si un plan exclusivement synthétique n’est pas disponible, conserver la preuve obtenue en qualification et effectuer uniquement la vérification en lecture seule.

Il n’existe pas de faux fournisseur sélectionnable dans le runtime Edge. Les transports simulés sont injectés uniquement par les tests Deno. Ne jamais créer une variable cachée qui détourne une fonction de production vers un mock.

## Porte G6 — budgets avant ouverture

La migration crée un plafond global mensuel de **30 USD** (`30_000_000` micro-USD), bloquant. Il s’agit d’un garde applicatif, pas d’une limite de facture OpenAI.

Avant de lever l’arrêt d’urgence :

- confirmer le budget et la date d’expiration des crédits dans l’organisation OpenAI ;
- définir un plafond par appel non nul et, si nécessaire, des plafonds entreprise/abonnement/utilisateur ;
- vérifier les seuils 50/75/90/100 %, le fuseau mensuel UTC et le comptage des réservations ;
- confirmer que les modèles OpenAI actifs ont des prix entrée/sortie positifs, une source et une date vérifiées ;
- confirmer que seuls les modèles `:free` OpenRouter explicitement gratuits ont un prix nul ;
- vérifier que les réservations ambiguës restent bloquées jusqu’à rapprochement justifié par un super administrateur.

La première génération payante n’appartient pas à ce runbook sans nouveau GO. Si elle est autorisée ultérieurement, utiliser un dossier synthétique, une clé d’idempotence neuve, un plafond par appel minimal et l’enveloppe expressément approuvée. Pour la recette V1.1 prévue, cette enveloppe est **0,10 USD cumulée pour deux appels synchrones**, Luna puis Terra, sans fallback ni OpenRouter.

Le préflight doit reconstruire l’objet exact envoyé au gateway — instructions du registre, prompt synthétique, schéma structuré, effort et `maxOutputTokens` de la route plafonné par le modèle — puis calculer `octets UTF-8 de JSON.stringify(requête) + 1024` tokens d’entrée conservateurs. Avec les prix vérifiés par million, la borne en micro-USD est `ceil(2,5 × (tokens_entrée × prix_entrée + max_output × prix_sortie))`. Additionner Luna et Terra et bloquer avant tout appel si le total dépasse 100 000 micro-USD, si le contexte court est dépassé ou si un prix/source/date manque.

## Porte G7 — recette métier autorisée ultérieurement

Après GO payant séparé seulement :

1. relever la règle initiale et sa priorité pour le plan, la fonctionnalité et la complexité de test ; utiliser deux demandes synthétiques équivalentes et deux UUID d’idempotence distincts ;
2. depuis le panneau, affecter Luna à cette règle, désactiver son secours et vérifier que le mode de la demande respecte le routage administré ; attendre la finalisation de la première demande ;
3. modifier la même règle dans le panneau en sélectionnant Terra ; envoyer immédiatement la seconde demande dans les mêmes conditions, sans choisir le modèle dans le corps client et sans redéploiement ;
4. exiger deux réservations finalisées et deux événements de succès avec Luna puis Terra, identifiants fournisseur présents, aucun secours et au plus 100 000 micro-USD cumulés ;
5. arrêter si une réservation reste ambiguë, si un usage manque ou si un troisième appel apparaît ;
6. restaurer la règle de test initiale et vérifier sa valeur et son audit ;
7. pour une future régénération autorisée, vérifier que le devis commercial reste actif et la proposition IA reste un brouillon inactif ;
8. réactiver l’arrêt d’urgence à la fin tant que l’ouverture générale n’est pas signée.

## Porte G8 — ouverture et surveillance

Le GO final exige : G0 à G7 acceptées, sauvegarde restaurable, registre à 44, phase 2 absente, quatre fonctions du même SHA, frontend `READY`, budgets vérifiés et propriétaire disponible pendant la surveillance.

Après ouverture, relever pendant 30 minutes puis le jour ouvré suivant : taux d’erreur, latence, réservations en attente, coûts, refus de budget, erreurs RLS/RPC et identifiants de requête. Ne journaliser ni prompts, ni devis client, ni jetons d’accès. Fermer immédiatement les nouveaux appels avec `emergency_stop=true` en cas de coût incohérent, 5xx persistant, divergence de devis ou erreur d’isolation.

## Retour arrière par étape

| État atteint | Action réversible | Données à préserver |
| --- | --- | --- |
| Avant SQL | arrêter sans mutation | reçus de qualification |
| Après migration 1 ou 2 | activer/maintenir l’arrêt d’urgence ; ne pas écrire de down SQL ; diagnostiquer ou corriger en avant | registre, audit, tables IA |
| Après fonctions, avant frontend | redéployer les quatre versions Edge précédentes qualifiées ou laisser les nouvelles inaccessibles ; ne pas supprimer une fonction sans accord | diagnostics et réservations |
| Après frontend, sans écriture IA | repointer l’alias Vercel vers le déploiement `READY` précédent et remettre les fonctions compatibles | tables, droits et procédures du lot conservés |
| Après réservations ou Responses | arrêt d’urgence immédiat ; conserver les holds ; rapprocher chaque appel avec une preuve fournisseur | réservations, usages, request IDs, coûts |
| Après création de brouillons | revenir au frontend/fonctions compatibles sans supprimer les propositions ; vérifier le devis commercial actif | brouillons, lignée, audit métier |
| Après écritures métier générales | geler les écritures concernées ; faire une sauvegarde d’incident ; inventorier toutes les écritures depuis le point de retour | intégralité des écritures postérieures |

Un ancien frontend peut être remis après vérification de sa compatibilité avec les deux migrations sur la restauration isolée. Un ancien binaire qui appelle directement OpenRouter doit être réévalué : il peut contourner la nouvelle réservation budgétaire. Ne le remettre qu’avec arrêt d’urgence fournisseur ou plafond externe approprié.

Une restauration de base est le dernier recours. Elle exige une autorisation distincte, l’arrêt des écritures, une restauration d’abord isolée, un inventaire des écritures postérieures au backup et leur réconciliation. Restaurer le snapshot à 42 migrations effacerait les nouvelles écritures et ne doit jamais être utilisé comme « undo » automatique.

Les réservations ambiguës ne sont pas expirées automatiquement. Un super administrateur peut seulement :

- libérer une réservation avec preuve que rien n’a été envoyé ;
- finaliser l’usage avec preuve de l’appel observé ;
- laisser la réservation bloquée si la preuve manque.

## Reçu de livraison minimal

Le reçu privé, hors Git, contient sans secret :

- approbations, opérateurs, heures UTC et cible ;
- SHA Git, arbre, Node, Deno, CLI Supabase et empreintes des lockfiles ;
- résultat CI/local de G0 ;
- reçu de sauvegarde à 42, test de restauration et RPO/RTO ;
- empreintes des deux migrations, registre 42 → 43 → 44 et preuve d’absence de phase 2 ;
- noms des secrets Supabase présents, jamais leurs valeurs ;
- versions des quatre fonctions et du déploiement Vercel avant/après ;
- budgets et état de l’arrêt d’urgence avant/après ;
- résultats de fumée, request IDs et coûts nuls ou autorisés ;
- décision GO/NO-GO et, si utilisé, résultat du retour arrière.

Les champs liés à une condition bloquante doivent être complétés avant le GO. Les éléments purement descriptifs peuvent être ajoutés après la fenêtre sans prolonger une indisponibilité, à condition de ne pas masquer une incertitude de sécurité.
