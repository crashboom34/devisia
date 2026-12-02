# Recette AI Control Center V1.1

Date de qualification : 1er décembre 2026

Branche : `codex/ai-control-center-v1`

Révision qualifiée : `7a29b46f84208bb38b25947d32f5423446493eb6`

État : **PASS — recette administrative, changement de routage à chaud et deux inférences bornées validés**

## Périmètre et environnement

La recette utilise le frontend Next.js réel, PostgreSQL 17, GoTrue, PostgREST, Caddy et le runtime Edge Supabase officiel `v1.79.2`, tous isolés en local. Elle ne vise aucune ressource de production.

- Frontend : `http://127.0.0.1:3301/admin/ai`
- API/Auth/REST/Edge : `http://127.0.0.1:55121`
- Fiche de connexion privée hors Git : `D:/Devisia-v11-qa-backend-20261201/state/qa-accounts.json`
- Artifacts de recette hors Git : `D:/Devisia-ai-qa-tools-20261201/qualification-v1-1/admin`

Aucune valeur de clé ou de mot de passe n’est reproduite dans ce rapport. Le harnais navigateur a lu uniquement la fiche privée de comptes synthétiques `qa-accounts.json`, hors Git ; elle ne contient pas la clé fournisseur. L’injecteur séparé, contrôlé par l’opérateur parent, a été le seul lecteur de `OPENAI_API_KEY` et l’a injectée en mémoire sans l’afficher. Le navigateur et le harnais n’ont jamais pu lire cette clé. Aucun fichier `.env` ou `.env.txt` n’a été lu ou modifié par l’agent de recette.

## Niveaux de preuve

1. **Interface, RLS et configuration — PASS.** Navigateur réel, frontend réel, sessions GoTrue synthétiques, PostgREST/RLS et base réels.
2. **Prise en compte du routage sans redéploiement — PASS.** Mutation de la même règle depuis l’interface, sélection immédiate par le routeur réel, rechargement, rollback et audit.
3. **Préflight économique exact — PASS, sans réseau fournisseur.** Prompt, schéma de réponse, modèle, effort, limite de sortie et fonction de réservation réels.
4. **Diagnostic et deux inférences OpenAI — PASS.** Un GET de diagnostic et exactement deux POST Responses ont été exécutés, dans l’enveloppe et sans fallback.

## Résultats navigateur

Commande exécutée avec Node.js 22 et Chromium Playwright, contre les services locaux réels :

```text
PASS — 7 onglets
PASS — CSV : 1 205 événements + en-tête
PASS — modèle avant : gpt-6-luna
PASS — modèle après : gpt-6.1-terra
PASS — fallback : 0
PASS — rechargement et persistance de la sélection
PASS — rollback de la règle
PASS — 2 mises à jour d’audit, métadonnées uniquement
PASS — compte admin non-super refusé et redirigé
```

Le routeur a lu la règle `quote_generation`, pour le même abonnement et la même complexité 1, à `2026-12-01T12:39:20.417Z`, puis à `2026-12-01T12:39:31.064Z` après le changement Luna → Terra. Les deux lectures ont été effectuées dans le même processus de recette et avec le même SHA-256 de source du routeur : `67d1be02d3e1e11b62c97a0c61db0182a2e1954d527b3c3b53558f1a8612dffe`. Aucun serveur Next ni runtime n’a été redéployé entre les deux lectures.

Artifacts probants :

- `super-admin-routing.png` : règle Terra persistée après rechargement ;
- `non-super-admin.png` : redirection du rôle non-super ;
- `ai-usage.csv` : 1 206 lignes, dont 1 205 événements.

## Préflight budgétaire fournisseur

Le texte est synthétique et identique pour les deux demandes : une ligne de peinture de 12 m², matériaux fournis, sans lot supplémentaire ni donnée client. La même règle `quote_generation` sera bornée depuis l’interface à 2 400 tokens de sortie, sans modèle de secours. Le payload applicatif ne contient ni `requestedModelId`, ni mode manuel, ni profil imposant un modèle.

| Étape | Modèle attendu par la règle | Tokens conservateurs | Réservation estimée |
|---|---:|---:|---:|
| Première demande automatique | `gpt-6-luna` | 8 504 | 4 528 µUSD |
| Deuxième demande automatique, après mutation UI | `gpt-6.1-terra` | 8 504 | 45 260 µUSD |
| **Total** | | **17 008** | **49 788 µUSD (0,049788 USD)** |

Contrôles verts : plafond mensuel dur de qualification 100 000 µUSD, plafond par demande 50 000 µUSD, passif mensuel existant de 0 µUSD, reste prévisionnel de 50 212 µUSD après les deux réservations, UUID d’idempotence purs, fallback nul et SDK OpenAI configuré avec zéro retry.

Plan réseau fournisseur exécuté :

- 1 GET `/v1/models` par le bouton **Tester la connexion** OpenAI ;
- 0 synchronisation de catalogue ;
- 2 POST Responses, automatiques et séquentiels ;
- 0 appel OpenRouter ;
- arrêt immédiat en cas de réservation ambiguë, d’échec ou de trace incomplète.

## Résultats fournisseur et preuve à chaud

Une première tentative de diagnostic a reçu HTTP 401 avant tout accès fournisseur, car le runtime Edge utilisait le port loopback Windows depuis la VM. Les journaux ont confirmé **0 GET OpenAI et 0 POST Responses**. Le listener interne a été corrigé sans redémarrage Edge ; une action volontairement invalide a ensuite reçu HTTP 400 après authentification super-admin, prouvant le chemin JWT sans fournisseur.

Le parcours final a alors produit :

| Étape | Modèle effectivement tracé | Entrée | Sortie | Raisonnement | Coût estimé aux tarifs publiés | Latence |
|---|---|---:|---:|---:|---:|---:|
| Demande automatique avant mutation | `gpt-6-luna` | 1 125 | 625 | 244 | 425 µUSD | 6 660 ms |
| Demande automatique après mutation de la même règle | `gpt-6.1-terra` | 1 125 | 861 | 52 | 5 430 µUSD | 18 201 ms |
| **Total** | | **2 250** | **1 486** | **296** | **5 855 µUSD (0,005855 USD)** | |

Comptage réseau fournisseur : **1 GET** de diagnostic OpenAI, **0 GET de synchronisation**, **2 POST Responses**, zéro retry, zéro fallback et zéro appel OpenRouter. Les deux réservations sont `finalized`, les deux événements d’usage sont `success`, les identifiants de requête fournisseur sont présents et le coût total laisse 94 145 µUSD sur l’enveloppe séparée de 0,10 USD.

La première lecture de la règle finale a eu lieu à `2026-12-01T12:48:06.172Z`, la mutation Luna → Terra à `2026-12-01T12:48:20.881Z`, puis la règle a été restaurée depuis l’interface. Aucun hint de modèle n’était présent dans les deux payloads applicatifs.

L’identité Edge est restée strictement identique entre les deux POST : conteneur court `25d2e82bb010`, PID `14882`, démarrage `2026-12-01T12:44:24.278745619Z`, image `supabase/edge-runtime:v1.79.2`. Les journaux Edge confirment deux POST `generate-estimate` HTTP 200.

## Défauts découverts et corrigés dans l’environnement QA

- droits de colonnes `service_role` manquants pour les lectures sûres du routeur, sans jamais ouvrir `ai_models.api_key` ;
- règle `quote_generation` absente de la fixture ;
- CORS Auth/REST absent, puis allowlist incomplète pour `accept-profile`, `content-profile` et `range-unit` ;
- droit minimal historique manquant sur `admin_users` et `projects` ;
- templates synthétiques `quote-generation` et `quote-classification` absents du rejeu structure-only ;
- preuve d’audit recentrée sur une session super-admin soumise à RLS ; les payloads avant/après restent protégés.

## Critères de clôture

- PASS — matrice PostgreSQL 17 de la persistance 120100, hash `ad65126451644d52d80a0e171a15e40d578bfb83a4dea24b5921178a1f0dec4b` ;
- PASS — identité stable du runtime Edge consignée avant et après les deux demandes ;
- PASS — diagnostic OpenAI réussi depuis le bouton de l’interface ;
- PASS — exactement deux réservations finalisées et deux événements d’usage `success` ;
- PASS — modèles attendus, identifiants fournisseur présents, tokens relevés et coût estimé ;
- PASS — coût estimé 5 855 µUSD, inférieur à 100 000 µUSD, aucune ligne OpenRouter ;
- PASS — restauration de la règle initiale : Luna, fallback nul, 2 048 tokens, cap 50 000 µUSD ;
- PASS — arrêt d’urgence activé et relu avec une session super-admin ;
- PASS — runtime recréé sans clé réelle : conteneur final `25fc0959bfca`, PID `15966`, démarrage `2026-12-01T12:49:20.179191067Z` ; contrôle binaire `/proc` et FIFO sans clé, quatre preflights verts ;
- PASS — diagnostic final authentifié HTTP 503 `provider_not_configured`, sans réseau fournisseur ;
- PASS — `http://127.0.0.1:3301/admin/ai`, `/health` et `/auth/v1/health` répondent HTTP 200.

Risque résiduel connu : l’arrêt d’urgence central ne protège pas nécessairement toutes les anciennes fonctions qui contactaient directement un fournisseur. En qualification, l’arrêt a été activé et la clé a été retirée. Pour une livraison, le runbook prévoit un blocage vérifiable des anciens points d’entrée.

## Modifications et traçabilité

Le seul fichier de rapport ajouté au dépôt par cette recette est `docs/ai/AI-RECETTE-V1-1.md`. Les harnais et captures restent hors dépôt. Le commit de code `7a29b46` identifie le candidat exercé.

## Complément commercial du 2 décembre 2026

Ce complément concerne la configuration commerciale V1.1. Il ne remplace pas la qualification historique ci-dessus et n'autorise aucun nouvel appel fournisseur.

### Matrice initiale attendue

| Abonnement | Modèle initial | Choix manuel | Extension administrable |
|---|---|---:|---|
| Starter | Luna | non | aucune dans la configuration initiale |
| Business | Terra | oui | Sol, après ajout explicite par Super Admin |
| Pro | Sol | non | aucune dans la configuration initiale |

Astra reste visible dans le catalogue administrateur mais n'est autorisé par aucun abonnement initial. L'interface signale un abonnement sans modèle, un modèle inactif ou indisponible, une route hors liste autorisée et tout écart avec cette matrice. Les sélecteurs de routage n'affichent que les modèles actifs et autorisés pour l'abonnement choisi. Le serveur demeure l'autorité finale : une route hors droit doit être refusée avant tout fournisseur.

### Vérifications sans fournisseur

- **VALIDÉ — tests ciblés :** 19 tests Vitest, dont la matrice Luna/Terra/Sol, les combinaisons interdites, l'absence de modèle disponible et le filtrage des sélecteurs.
- **VALIDÉ — lint ciblé :** page `/admin/ai`, règles commerciales et tests associés, sans erreur.
- **VALIDÉ — compilation et Chromium.** La première exécution locale a dépassé 300 s en compilation et un sélecteur CI supposait un seul modèle. Le test corrigé vérifie les quatre fiches catalogue et les douze cases d’autorisation des trois offres. TypeScript, build, écran mobile, sept onglets, refus de l’admin et pagination ont passé en CI. [Exécution vérifiée](https://github.com/crashboom34/devisia/actions/runs/46839181433)
- **VALIDÉ — PostgreSQL 17 sur clone synthétique.** La matrice au démarrage contient exactement Luna, Terra, Sol par offre. Le RPC refuse l’administrateur ordinaire avec `42501`. Le Super Administrateur peut ajouter Sol à Business puis l’affecter à la génération. La lecture suivante renvoie Sol sans secours. Les cinq écritures d’audit portent l’acteur et les valeurs pertinentes. L’admin ordinaire voit zéro ligne de cet audit. Le rollback transactionnel ramène la règle à Terra et le plan à son unique modèle initial. L’original synthétique a conservé son état.
- **VALIDÉ — GoTrue et PostgREST réels sur le clone synthétique.** Sessions Super Admin et admin ordinaire, lecture des trois offres, refus HTTP 403, ajout de Sol à Business par le RPC, lecture immédiate Sol sans secours, audit visible au seul Super Admin. Le retour initial à Terra via HTTP a révélé une violation 23502 sur `is_premium`. La comparaison SQL avec un premium vide renvoyait NULL. Après la migration `20261202130000`, le même RPC répond HTTP 200. L’état final relu est Terra seul, premium vide, règle Terra et secours vide. La base synthétique d’origine est inchangée. L’accès direct par tunnel Windows réinitialisait les connexions. Une passerelle locale SSH par entrée standard, limitée à Auth et REST du clone, a permis de terminer le parcours navigateur réel.
- **VALIDÉ — Chromium sur Next, GoTrue et PostgREST réels.** Sur `/admin/ai`, le Super Administrateur a vu Starter, Business et Pro, ajouté Sol à Business dans Abonnements puis affecté Sol à la génération dans Routage. La lecture suivante a confirmé Sol sans secours. Le même écran a remis la route à Terra, le premium à Aucun et retiré Sol. L’administrateur ordinaire a été redirigé vers `/admin`. L’état final SQL confirme Terra seul et un secours vide. Les services temporaires ont été arrêtés. Aucun chemin fournisseur n’était exposé par le relais.
- Aucun appel fournisseur du 2 décembre. Le test payant historique reste daté du 1er décembre.

### Rejeu CI public sans secret

Le workflow installe Playwright dans le répertoire temporaire du runner, lance Chromium contre Auth/PostgREST synthétiques en loopback et n'utilise aucune clé fournisseur :

```bash
npm ci
npm test -- --maxWorkers=2 --testTimeout=30000 --hookTimeout=60000
npm install --prefix "$RUNNER_TEMP/qa-browser" --no-audit --no-fund playwright@1.65.1
export PLAYWRIGHT_PATH="$RUNNER_TEMP/qa-browser/node_modules/playwright"
node "$PLAYWRIGHT_PATH/cli.js" install --with-deps chromium
export PLAYWRIGHT_CHROMIUM_PATH="$(node -p "require(process.env.PLAYWRIGHT_PATH).chromium.executablePath()")"
node tests/ai-control-center.e2e.mjs
```

Le harnais génère uniquement des JWT de fixture en mémoire. Il vérifie le Super Admin, le refus d'un administrateur ordinaire, les trois abonnements, les sept onglets, la pagination de plus de 1 000 événements et l'absence de débordement mobile. Les boutons de diagnostic sont présents mais ne sont pas déclenchés.
