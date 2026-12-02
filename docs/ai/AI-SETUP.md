# Livraison du centre IA commercial V1.1

**Décision au 2 décembre 2026 — NO GO production.** Ce runbook commence après l’accord du propriétaire et la levée des blocages documentés. Les contrôles ont lieu sur `fwuwzoxanrmsobwfnbxe`, projet Supabase de Devizia. Le frontend de production se trouve sur `devisia.vercel.app`. Le périmètre comprend quatre migrations, quatre fonctions Edge et le frontend du SHA approuvé. [Résultats de qualification](AI-TEST-REPORT.md) · [Inventaire et repli Edge](AI-REPLI-EDGE.md)

## 1. Figer le candidat et la cible

1. Dans la [PR 31](https://github.com/crashboom34/devisia/pull/31), relever le SHA de tête approuvé, la base `main` et le résultat de **Qualification Devizia** sur cette révision. Si la base ou les lockfiles ont changé, vérifier le nouveau candidat. Livrer depuis un checkout propre. Conserver les SHA-256 de `package-lock.json`, `deno.lock` et des quatre fichiers SQL.
2. La [CI versionnée](../../.github/workflows/qualification.yml) fixe Node, Deno, les actions et Playwright. Elle exécute lint, TypeScript, Vitest, garde Python, contrôles et tests Deno hors réseau, calculateur FinOps, build Next, recherche de signatures dans le JavaScript navigateur, Chromium avec services simulés et audits de dépendances. Les seuls paramètres Supabase de CI sont synthétiques. Le replay PostgreSQL sur sauvegarde réelle reste privé.
3. Vérifier la cible, la liste des fonctions et les alias au moyen des consoles de gestion. Au relevé du 2 décembre, le déploiement Vercel `dpl_5Lf1Pkotz4tmkjefMyCiL2reEfi2`, SHA `a63e1b84fe4d5e2506de3d810a7cc7e3caab7b04`, est READY. Conserver son URL immuable `devisia-7jeldtaln-alexs-projects-8cfc52b5.vercel.app`. Les alias observés sont `devisia.vercel.app`, `devisia-alexs-projects-8cfc52b5.vercel.app` et `devisia-git-main-alexs-projects-8cfc52b5.vercel.app`. Si l’état servi a changé, identifier et qualifier son nouveau point de retour.
4. Le propriétaire vérifie dans la console OpenAI l’organisation et le projet correspondant à sa clé existante, les crédits réellement disponibles et leur expiration, le plafond fournisseur, les paramètres de conservation et de traitement compatibles avec ses dossiers. Conserver seulement une confirmation datée des réglages. Le tarif, la facturation API et une éventuelle prestation liée à ChatGPT relèvent du compte propriétaire. [Avantage API des abonnements éligibles](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions) · [Contrôles de données](https://developers.openai.com/api/docs/guides/your-data)

## 2. Vérifier la sauvegarde et fermer les anciens parcours

1. Utiliser exclusivement le [flux opérateur existant](../operations/SAUVEGARDE_ET_SURVEILLANCE.md) avec son accès production en lecture seule, TLS verify-full, profil `production_p0b_p1`. Relever le reçu, les empreintes des archives chiffrées, la fenêtre de capture, la dernière écriture à couvrir et la restauration PostgreSQL 17 isolée. Conserver les sauvegardes utiles hors Git. Si la fenêtre ou les données ont évolué, refaire la capture et vérifier le point de retour avant la première mutation.
2. Exiger exactement les 42 versions du profil se terminant à `20261123130000`. Exclure `20261123140000` de la base, du staging et de chaque dry run. Comparer les contrôles d’intégrité, rôles, privilèges, fonctions, contraintes, RLS et volumes. Les métadonnées SQL Storage et les octets des objets ont des couvertures différentes. Vérifier la couverture des fichiers requise par la situation réelle.
3. Inventorier et empreindre les anciennes versions. Les chemins `generate-estimate` v41 et `refine-project` v6 appellent directement OpenRouter. `regenerate-estimate` v11 délègue. `llm-proxy` v6 est actif et son paquet exact manque. `finalize-estimate` v4 et `get-user-ai-model` v4 restent hors lot. `admin-ai-control` est une création.
4. Avant le SQL, suivre la [procédure de fermeture](AI-REPLI-EDGE.md) sur tous les alias et toutes les URL Supabase directes. Soit récupérer et qualifier le paquet v6 exact avant tout remplacement par maintenance, soit établir un blocage amont validé, y compris sur l’URL native. Conserver le proxy en maintenance ou bloqué après ouverture. Tester avec une identité synthétique autorisée et uniquement une sonde qui ne peut faire partir aucune inférence. Conserver l’inventaire et les reçus de refus, puis seulement continuer. L’arrêt d’urgence SQL agit exclusivement sur le nouveau chemin.

## 3. Appliquer le SQL ciblé sous fermeture

La première répétition sur la sauvegarde fraîche a échoué avec SQLSTATE 42703. La table historique `public.ai_models` ne comportait pas `updated_at`. La transaction a été annulée avec registre à 42. Les deux migrations IA de décembre sont déjà appliquées en QA persistante. Le nouveau prérequis, placé avant elles, ajoute la colonne si elle manque. La dernière version configure les trois abonnements commerciaux. Les profils 40/42/44 et le candidat 45 restent disponibles. Le profil de sortie est `candidate_ai_control_v1_1_commercial_compatible` à 46. La phase financière 2 demeure exclue.

Dans un répertoire opérateur neuf, utiliser la CLI Supabase v3, relever sa version, exécuter `supabase migration fetch --remote=fwuwzoxanrmsobwfnbxe` puis comparer les 42 versions au profil. Cette étape récupère aussi les deux fichiers historiques absents du checkout. Pour chaque ligne du tableau, copier **seulement** le fichier indiqué dans cet historique, contrôler son SHA-256 puis lancer successivement les commandes ci-dessous. Arrêter en cas d’écart, y compris si le dry run présente plusieurs fichiers. [Procédure ciblée du projet](../operations/DEVISIA_P0B_P1_RELEASE.md) · [CLI Supabase v3](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3)

```text
supabase migration list --remote=fwuwzoxanrmsobwfnbxe
supabase db push --dry-run --remote=fwuwzoxanrmsobwfnbxe
supabase db push --remote=fwuwzoxanrmsobwfnbxe
supabase migration list --remote=fwuwzoxanrmsobwfnbxe
```

| Fichier à ajouter | Registre attendu | Contrôle immédiat |
| --- | --- | --- |
| `20261201115900_ai_control_center_prerequisites.sql` | 43 | Confirmer la colonne `ai_models.updated_at` de type timestamptz et les données du catalogue. Conserver la fermeture des anciens chemins. |
| `20261201120000_ai_control_center.sql` | 44 | Activer immédiatement `emergency_stop` sur la ligne globale via l’accès opérateur autorisé. Relire le drapeau, le budget global de 30 USD et les privilèges RPC. Garder les anciennes routes fermées. |
| `20261201120100_ai_estimate_review.sql` | 45 | Contrôler places de quota, droits de persistance et conservation des devis commerciaux actifs. |
| `20261202120000_ai_commercial_policy.sql` | 46 | Contrôler le marqueur de migration, les trois abonnements, règles et capacités, l’absence d’Astra et de secours commercial initial, puis le dernier profil complet et l’absence de la phase 2. |

Pour une QA qui a déjà reçu les migrations IA de décembre, comparer son registre propre aux fichiers effectivement appliqués. La CLI permet `--include-all` pour une version antérieure manquante. L’utiliser uniquement dans un staging limité et en dry run d’abord, avec le seul prérequis annoncé. Cette option est inutile sur la production à 42. Une exécution sur un clone synthétique au schéma incomplet ne lui attribue aucune version historique de production.

Le journal de migration est écrit par l’outil d’application. Ne pas réparer ou fabriquer de version. Si un contrôle échoue, garder les entrées fermées, capturer l’état et reprendre au premier écart expliqué. Respecter les réglages administratifs déjà enregistrés lors d’un rejeu.

## 4. Secrets et déploiement ciblé

- La référence locale existante est `supabase/functions/.env`, nom `OPENAI_API_KEY`. Vérifier l’exclusion via `git check-ignore supabase/functions/.env supabase/functions/.env.txt .env.local`. Aucun essai de cette phase ne nécessite de charger ce fichier.
- Après accord, le propriétaire ou son opérateur vérifie le **nom** du secret dans **Supabase → Edge Functions → Secrets**. Si la valeur n’y a jamais été provisionnée, saisir la clé Devizia déjà existante directement dans le coffre. Renseigner `OPENAI_PROJECT_ID` et `OPENAI_ORG_ID` seulement si nécessaires. Conserver les autres identifiants, y compris OpenRouter. Le reçu mentionne projet, nom et heure. [Gestion des secrets Supabase](https://supabase.com/docs/guides/functions/secrets)
- L’inventaire Vercel sans déchiffrement du 2 décembre confirme `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY` en développement, aperçu et production. `OPENAI_API_KEY` figure également en aperçu et production. Ce nom y est redondant pour le frontend. Cette livraison conserve les variables et leur valeur. Éviter tout export des secrets Vercel.
- Reconstituer depuis le SHA approuvé le répertoire `supabase/functions` avec `_shared`, les quatre entrées, `admin-ai-control/connection.ts` et le graphe verrouillé. Vérifier les imports résolus de chaque fonction avec Deno en mode gelé (commande exacte dans la CI). Conserver le lock du candidat et son empreinte dans le paquet opérateur. Contrôler le bundle effectivement produit par la CLI et ses versions de dépendances, dont OpenAI 7.65.0 et Supabase JS 2.58.0. Si l’outil ignore le lock racine, fournir une configuration/lock dans le staging de la fonction et vérifier le même graphe avant promotion. Un seul fichier TypeScript ne suffit pas pour le retour.
- Déployer dans l’ordre ci-dessous depuis le checkout approuvé en gardant la vérification JWT activée. Après chaque commande, comparer projet/slug, nouvelle version, options JWT et empreinte de déploiement au reçu de la fenêtre. Aucune option de suppression ou de déploiement global. [Ciblage des fonctions](https://supabase.com/docs/reference/cli/supabase-functions-deploy)

```text
supabase functions deploy admin-ai-control --remote=fwuwzoxanrmsobwfnbxe
supabase functions deploy generate-estimate --remote=fwuwzoxanrmsobwfnbxe
supabase functions deploy refine-project --remote=fwuwzoxanrmsobwfnbxe
supabase functions deploy regenerate-estimate --remote=fwuwzoxanrmsobwfnbxe
supabase functions list --remote=fwuwzoxanrmsobwfnbxe
```

## 5. Promouvoir le frontend puis contrôler sans inférence

1. Après validation SQL et Edge, produire le build de production du SHA approuvé avec les variables publiques du projet. Dans Vercel, promouvoir ce déploiement après comparaison du SHA, de l’état READY et des alias. L’intégration Git peut promouvoir automatiquement une fusion sur main. Coordonner la fusion éventuelle et l’affectation des domaines dans la même fenêtre approuvée. Vérifier à nouveau le SHA et les quatre versions Edge après la bascule. [Promotion Vercel](https://vercel.com/docs/deployments/promoting-a-deployment)
2. Sous arrêt d’urgence, sonder CORS et authentification, le refus aux administrateurs ordinaires, le panneau Super Administrateur et le registre. Contrôler l’absence d’usage ou réservation créé par ces lectures. Les refus sur les anciens chemins doivent toujours être en place.
3. Une fois la lecture du fournisseur autorisée, cliquer sur **Tester la connexion**, puis synchroniser le catalogue depuis le panneau. Ces lectures se distinguent des Responses. Comparer l’identité du projet et l’inventaire avant/après. Seuls Luna, Terra et Sol devraient être activés pour les trois offres après confirmation d’accès, disponibilité, prix entrée/sortie, contexte, date et sorties structurées. Les modèles nouvellement découverts attendent une qualification. Conserver Astra au catalogue expérimental. Vérifier les UUID OpenAI et les allowlists côté serveur. Les trois parcours refusent une indisponibilité selon leur règle explicite.
4. Contrôler le budget global mensuel de **30 USD**, les seuils 50/75/90/100 %, le plafond par appel, les plafonds de plan/entreprise/utilisateur configurés, le mois UTC, les places de devis et les réservations en suspens. L’application ne connaît pas la facture ni le solde de crédits OpenAI. Une réservation ambiguë demeure retenue jusqu’à preuve de non-envoi ou de consommation.
5. Pour une recette métier réellement payante, le GO doit préciser l’enveloppe totale, les identités synthétiques et les plans. Calculer à l’avance une borne sur les requêtes exactes (tokens d’entrée conservateurs, plafond de sortie, prix vérifiés, marge de réservation). S’arrêter à l’épuisement de l’enveloppe ou à la première réservation ambiguë. Vérifier Luna sur Starter, Terra sur Business, Sol sur Pro, puis le brouillon régénéré distinct et inactif. L’ancien exercice de permutation Luna/Terra sur un même plan est historique. Garder l’arrêt d’urgence jusqu’au GO d’ouverture.
6. Ouvrir progressivement après contrôle des reçus. Suivre en continu pendant 30 minutes puis le jour ouvré suivant erreurs, latences, quota, coût, réservations, écarts de modèles et versions de devis. Fermer immédiatement les nouvelles admissions en cas d’écart.

## 6. Revenir au service antérieur en préservant les écritures

1. Activer l’arrêt d’urgence, rétablir les gardes d’accès directes et suspendre les nouvelles admissions. Noter l’heure UTC, le dernier request ID et les traitements en vol. Photographier les compteurs métier et le ledger dans le reçu privé.
2. Dans Vercel → Deployments → **Instant Rollback**, choisir le déploiement READY vérifié à l’étape 1, confirmer son SHA et le retour des domaines. Relever les alias réellement servis. En local, le retour entre builds teste les routes HTTP. L’affectation des domaines Vercel se vérifie dans la fenêtre réelle. [Instant Rollback Vercel](https://vercel.com/docs/instant-rollback)
3. Revenir à la version Edge compatible qualifiée ou à la réponse de maintenance sur les chemins fournisseurs. La restauration d’une ancienne fonction qui appelle directement OpenRouter requiert le maintien du blocage d’egress ou d’ingress déjà démontré. Garder les RPC et le schéma à 46. Si une seule des quatre fonctions a été livrée, isoler aussi cette version et conserver les autres gardes.
4. Comparer les données avant et après retour. Garder chaque réservation, usage, brouillon, lignée et devis commercial, y compris ceux créés après le point de sauvegarde. Réconcilier les réservations en vol par request ID et preuve fournisseur. Une reprise complète de base exige un accord distinct, gel des écritures, sauvegarde d’incident, restauration isolée et réconciliation de toutes les écritures postérieures avant décision.
5. Archiver dans le reçu privé la cible, le SHA, les empreintes des fichiers, le résultat de CI, les comptes du registre, les versions Edge/Vercel, les contrôles métier, les coûts constatés et le motif de clôture. Les reçus publics n’incluent ni identifiant client, ni contenu de devis, ni secret.
