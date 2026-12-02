# Qualification du centre IA

## Décision commerciale du 2 décembre 2026

**GO pour le candidat isolé. NO GO production.** La PR #31 reste en brouillon. Le candidat applicatif `929bd9d` descend du code connecté `7a29b46` et du rapport `317ec8c`. La CI GitHub passe sur le SHA applicatif. L’état de production est resté sur main `a63e1b84` pendant la qualification. [Exécution GitHub](https://github.com/crashboom34/devisia/actions/runs/46842908012) · [Runbook de livraison et de retour](AI-SETUP.md)

| Contrôle | Résultat du 2 décembre |
| --- | --- |
| Matrice et administration | Starter autorise seulement Luna, Business seulement Terra au départ, Pro seulement Sol. Aucun plan n’admet Astra. SQL, routeur et procédure de réservation valident les UUID autorisés. Un choix manuel Business doit aussi appartenir à la règle de la fonctionnalité si elle existe. Sur Chromium avec Next, GoTrue et PostgREST réels, le Super Admin a effectué Business Terra → Sol → Terra sans redéploiement. La lecture de la règle suivante, les données SQL et l’audit ont confirmé la mutation. L’administrateur ordinaire a été redirigé. [Recette](AI-RECETTE-V1-1.md) |
| Tests automatisés | **339 réussis, 0 échoué** sur le SHA applicatif. 284 Vitest, 32 Deno et 23 Python. En supplément, Chromium a vérifié les douze cases d’autorisation, les contrôles d’accès, les sept onglets, les pages de 1 000 événements et la vue mobile. Les réponses Auth/REST de ce parcours CI sont synthétiques. |
| Construction et sécurité | Lint, TypeScript, contrôle Deno gelé des quatre fonctions, build Next, audits npm/Deno du candidat et filtrage des signatures des bundles verts. Analyse locale complémentaire de 84 bundles navigateur et du diff du candidat, zéro signature recherchée trouvée. Le lockfile de l’ancien frontend a une alerte critique `cross-spawn` sur Windows. [Périmètre sécurité](AI-SECURITY.md) |
| Base authentique | Sauvegarde chiffrée UTC 07:32:35 de `fwuwzoxanrmsobwfnbxe`, restaurée sur PostgreSQL 17 sous réseau fermé. 76 tables et 4 006 lignes vérifiées, 35/35 tables publiques sous RLS à l’entrée. Restauration et vérification exhaustives en 4 min 36 s à partir du démarrage du conteneur, image déjà disponible. Récupération hors poste de cette copie DPAPI non qualifiée. Aucun objet déclaré dans `storage.objects`. La sauvegarde SQL couvre les métadonnées et n’archive pas les octets du service Storage. |
| Migrations | La répétition initiale a révélé l’absence de `ai_models.updated_at` et a échoué proprement à 42 (42703). Depuis une nouvelle copie, cinq fichiers ont franchi **42 → 43 → 44 → 45 → 46 → 47**. Le dernier corrige le retour HTTP du RPC avec premium vide, qui échouait en 23502. Rejeux réussis, phase financière 2 absente, 44/44 tables publiques sous RLS. Les deux tests concurrents au dernier budget et à la dernière place de devis ont chacun admis une seule des deux sessions. Le devis accepté reste actif et son nouveau brouillon est distinct et inactif. Le runner local inscrit la version et le SQL dans une même transaction. La CLI de déploiement SaaS reste à vérifier dans la fenêtre. [Empreintes et conservation des lignes](AI-REPETITION-20261202.md) |
| Retour frontend | Les réservations en attente et finalisées conservent leurs identifiants, montants et statuts après l’arrêt d’urgence. La demande suivante est refusée sans nouvelle ligne. Deux builds distincts avec leurs lockfiles, une même origine HTTP locale. Page de connexion 200 aux trois étapes, panneau IA 200 → 404 → 200. Résultat reproduit dans la CI du candidat avec des builds neufs. Le déploiement hébergé et son alias sont restés intacts. |
| Fermeture des anciens chemins | Les versions servies de génération et d’affinage appellent directement OpenRouter. Les trois paquets récupérables sont conservés hors Git. Les quatre entrées candidates ont répondu à leur préflight sur Edge Runtime officiel. Après bascule locale, les douze requêtes aux chemins historiques ont toutes obtenu 503, sans sortie réseau. Le paquet exact de `llm-proxy` v6, encore ACTIVE, est indisponible via la gestion Supabase. Le refus JWT de la passerelle hébergée reste à vérifier en fenêtre réelle. L’opérateur doit récupérer et vérifier le paquet avant remplacement, ou démontrer une fermeture amont des URLs natives. Maintenir le NO GO tant que cette condition manque. [Inventaire et repli](AI-REPLI-EDGE.md) |
| Budget et consommation | Plafond applicatif initial 30 USD/mois. Aucun nouvel appel fournisseur Devizia, aucun coût d’inférence supplémentaire. Les 35 requêtes historiques et leur coût estimé de 0,0459489 USD datent du 1er décembre. Le solde, les crédits et la facture n’ont pas été mesurés. [Simulations et contributions](AI-FINOPS.md) |

Les deux échecs intermédiaires de CI ont été conservés. Le premier portait sur l’interopérabilité TypeScript/Deno, le second sur un sélecteur Chromium qui attendait une seule fiche de métadonnées alors que le nouveau catalogue en contenait quatre. Les tests corrigés contrôlent chaque modèle. [Premier échec](https://github.com/crashboom34/devisia/actions/runs/46836585335) · [Deuxième échec](https://github.com/crashboom34/devisia/actions/runs/46837745264)


## V1.1 — qualification connectée du 1er décembre 2026

La PR [#31](https://github.com/crashboom34/devisia/pull/31) a été reprise à `5ab52fd`. Les preuves V1 ci-dessous restent historiques. En V1.1, le SDK et les quatre modèles ont été exercés sur le réseau du fournisseur. Les décisions de routage proposées restent à la charge de l’administrateur.

| Contrôle V1.1 | Preuve |
| --- | --- |
| Secret local | Le fichier préparé sur Windows était nommé `.env.txt`. Il a été renommé en `supabase/functions/.env`, sans modification de sa valeur. Les deux noms sont désormais ignorés par Git. Les droits de lecture de deux groupes Windows génériques ont été retirés. Vérification finale : trois autorisations locales (opérateur, SYSTEM et administrateurs), contenu inchangé et lisible par l’opérateur. |
| Catalogue et Responses | Trois lectures directes réussies (deux listes et une fiche Luna), HTTP 200, 103 identifiants dans chaque liste. Luna, Terra, Sol et Astra ont accepté les entrées synthétiques et un schéma strict. Le serveur a fourni un en-tête de projet. Son rapprochement avec l'identité attendue dans la console propriétaire reste ouvert. |
| Série comparative | 12 cas historiques + 16 observations métier, 28 réponses structurées, aucune erreur technique. Avec le smoke initial : 29 inférences, **0,0400939 USD** calculé. La recette applicative est décomptée séparément. [Résultats et protocole](AI-BENCHMARK.md) · [Données synthétiques](AI-MESURES-V1-1.json) |
| Non-régression ciblée | Suite applicative complète réussie après correction : 245 tests Vitest dans 32 fichiers, dont les contrats financiers, la protection des devis, les accès et les réservations. 23 tests Deno réussis hors réseau, dont `429 insufficient_quota` sans tentative payante de secours et le refus quand la lecture du plan ou la réservation du quota de devis échoue. Les quatre entrées passent `deno check`. Le garde de sauvegarde passe 20 tests Python, y compris les séquences à 42 et 44 et le refus de la phase 2. |
| Anomalies corrigées | Sur la base isolée, PostgREST refusait la lecture du registre par le rôle Edge (42501). La migration accorde les colonnes utilisées et protège notamment le champ historique `api_key`. Les lectures et écritures de découverte ont été exercées via PostgREST. Deux générations concurrentes pouvaient prendre la dernière place du quota de devis. PostgreSQL compte maintenant les devis et les places réservées sous un verrou par utilisateur et par mois UTC. L’écriture du devis valide la réservation dans la même transaction. Une erreur de lecture ou de réservation renvoie 503 avant l’appel IA. Une absence réelle d’abonnement conserve la limite Starter. |
| Panneau connecté | Sept onglets, export de 1 205 événements, refus du rôle non-super. Le bouton de connexion a listé les modèles en direct. Pour deux appels sur le même devis synthétique, la même règle automatique a sélectionné Luna puis Terra après modification depuis le panneau. Le client n’a indiqué aucun modèle. Deux demandes réussies, deux réservations finalisées, zéro secours, même conteneur et processus. Les deux appels ont coûté 0,005855 USD estimé. [Recette et mesures](AI-RECETTE-V1-1.md) |
| Crédit et facture | La série valorise les tokens au tarif Standard court contexte. Le coût après imputation des crédits, le solde de l’organisation et la facture n’ont pas été établis. |
| Limites de mesure | Un passage par dossier et modèle. Les sondes complémentaires emploient des prompts courts ; le classement ne mesure pas la qualité de devis longs, le multimodal ou la permanence d’une latence en production. |

**Bilan fournisseur de toute la phase.** 31 appels Responses réussis et 4 lectures de catalogue ou de fiche, soit **35 requêtes OpenAI**. Estimation totale **0,0459489 USD**. Le plafond de phase était de 1 USD, la somme des enveloppes préalables de 0,887739 USD. Les deux demandes applicatives, incluses dans cette somme, avaient une borne recalculée de 0,049788 USD. Aucune tentative OpenRouter. Une première requête du panneau a reçu 401 de l’Edge local avant d’atteindre OpenAI, à cause de l’adresse de GoTrue dans la VM. L’ajout d’un point d’écoute loopback a permis le passage suivant. L’arrêt d’urgence est actif, la règle initiale restaurée, aucune réservation ambiguë et la clé a été retirée du runtime.

**Décision au 1er décembre 2026. GO pour le candidat qualifié en environnement isolé. NO GO pour une mise en production immédiate.** La PR reste en brouillon. GitHub ne présente ni workflow ni résultat de contrôle pour ce candidat. Avant la bascule, l’opérateur doit répéter les deux migrations sur la restauration d’une sauvegarde fraîche à 42 versions, contrôler la possibilité de bloquer les anciennes fonctions et disposer d’un retour Vercel/Edge vérifié. Le propriétaire doit confirmer le projet et les paramètres budgétaires, puis autoriser la fenêtre. La livraison autorisée visera deux migrations, quatre fonctions et le frontend du même SHA. [Étapes et retour arrière](AI-SETUP.md)

### Isolement et plafonds

La recette joint uniquement Next.js, GoTrue, PostgREST et les quatre fonctions du runtime Edge officiel par les adresses de boucle locale. PostgreSQL 17 sert des comptes, entreprises et dossiers fictifs. Le schéma et les ACL proviennent d’un export sans données d’une copie du cluster de test historique. Le registre de production à 42 versions n’a pas été reproduit à l’identique. Deux versions de ce profil n’ont pas leur fichier dans le checkout. Aucun identifiant de migration n’a été ajouté pour simuler cet historique. La répétition du passage 42 → 44 sur restauration isolée figure dans le plan opérateur. La phase financière 2 est absente.

Sur une base PG17 de contrôle séparée du navigateur, le plafond global neuf était de 30 000 000 micro-USD. Deux sessions ont demandé chacune 60 micro-USD pour 100 disponibles. Une seule réservation a été créée. Deux demandes du même identifiant ont retrouvé la même réservation budgétaire. Les contrôles entreprise, abonnement et arrêt d’urgence ont renvoyé respectivement `AI_MONTHLY_BUDGET`, `AI_PLAN_BUDGET` et `AI_EMERGENCY_STOP`. Un rejeu a conservé le plafond personnalisé, le libellé et le prix du modèle. La recette connectée utilise un plafond distinct de 100 000 micro-USD, des entrées synthétiques et OpenRouter désactivé.

Sur le quota du **nombre de devis**, la seconde migration a été rejouée deux fois puis exercée sur deux sessions PG17. Au dernier emplacement, une demande a été admise et l’autre refusée. Avec le même identifiant, la seconde tentative a reçu le refus de doublon. Le rôle Edge a pu enregistrer un devis synthétique et finaliser sa place dans la même transaction. Une ancienne tentative ne peut plus libérer ni consommer une place réattribuée. Un mois UTC clos fait annuler l’écriture du devis. Les tests de non-régression conservent le devis accepté actif.

La simulation économique fournit les hypothèses, le mix d’abonnements et douze scénarios de volume. Le budget de service initial de 30 USD est distinct du plafond d’essai de 1 USD. [Simulation FinOps](AI-FINOPS.md) · [Livraison et retour arrière](AI-SETUP.md)

## Historique V1 — qualification hors ligne

**1er décembre 2026.** Branche `codex/ai-control-center-v1`, projet de référence `crashboom34/devisia`, base `a63e1b84`, code applicatif et migrations au commit `a2dab3a`. Le protocole et ses scripts accompagnent ce rapport. La recette a utilisé des dossiers synthétiques, des transports fournisseur simulés et des bases jetables. Le dossier de travail initial a été préservé.

| Contrôle | Résultat et portée |
| --- | --- |
| Suite applicative | 240 tests Vitest réussis dans 32 fichiers. Routeur, modification de modèle entre deux demandes, droits des abonnements, BTP, finances historiques, PGlite et banc de notation. |
| Fonctions Edge | Les quatre points d’entrée passent `deno check`. Les 17 tests Deno passent avec le réseau interdit. Ils exercent notamment le SDK Responses contre un transport simulé, le diagnostic OpenRouter, les consignes, le règlement, le secours autorisé et les réservations conservées. |
| Base de données | PostgreSQL 17.12 local. La migration du centre a passé l’installation, le rejeu personnalisé, les privilèges et l’admission concurrente sur deux connexions. Les cas couvrent également la conservation des droits retirés et le rapprochement justifié par un super administrateur. Les trois tests de la migration de devis passent sous PGlite, notamment la préservation du devis accepté actif et le refus d’une lignée d’un autre projet. |
| Navigateur | Playwright sur Chromium et véritable application Next.js. Auth et PostgREST simulés sur loopback. Accès super administrateur, redirection de l’administrateur ordinaire, sept onglets, contrôles de diagnostic, de règles, de budgets et de rapprochement. Deux pages de données chargent 1 005 événements. Aucun débordement horizontal du document sur un écran de 390 px. |
| Frontend | `npm run typecheck` et `npm run build` réussis sous Node 22.23.5. Le build Next.js 16.4.6 produit 35 pages précalculées, dont `/admin/ai`. Paramètres publics de test synthétiques. |
| Lint | Aucune erreur. Quatre avertissements existants pour la police dans le layout et les images de deux composants, hors du lot IA. |
| Dépendances et secrets | Les audits npm et Deno ne signalent aucune vulnérabilité connue. Le lockfile corrige la dépendance transitive Windows `cross-spawn`. Contrôle de signatures usuelles de secrets sur les fichiers du lot, aucun résultat. La recherche des noms des deux variables de clé fournisseur dans les 84 fichiers JavaScript statiques du build ne donne aucun résultat. |
| Fournisseurs réels | **0 appel OpenAI, 0 appel OpenRouter, 0 USD engagé par ces essais.** Aucun accès modèle, crédit ou coût facturé n’a été observé pour le projet du propriétaire. |
| Benchmark | 3 cas BTP × 4 modèles. Calcul de l’enveloppe et notation hors ligne vérifiés. Les 12 mesures fournisseur restent à réaliser. Le maximum prévisionnel cumulé est 0,448362 USD aux tarifs et aux hypothèses consignés. |

## Reproduire

Dans une copie de qualification, installer les dépendances du lockfile. Fournir l’URL et la clé publique Supabase synthétiques pour la compilation Next.js. La configuration locale des fonctions est documentée dans [la mise en service](AI-SETUP.md).

```sh
npm test -- --maxWorkers=2 --testTimeout=30000 --hookTimeout=60000
npm run lint
npm run typecheck
npm run build
npm audit
deno audit --lock=deno.lock
deno check --no-config --node-modules-dir=none --lock=deno.lock supabase/functions/admin-ai-control/index.ts supabase/functions/generate-estimate/index.ts supabase/functions/refine-project/index.ts supabase/functions/regenerate-estimate/index.ts
deno test --no-config --node-modules-dir=none --lock=deno.lock --allow-env supabase/functions/_tests/
node tests/ai-control-center.e2e.mjs
deno run --no-config --node-modules-dir=none --lock=deno.lock scripts/ai-benchmark-run.mjs
```

Pour le test navigateur, définir `PLAYWRIGHT_PATH` sur le répertoire du paquet Playwright et `PLAYWRIGHT_CHROMIUM_PATH` sur son exécutable Chromium. Le script démarre lui-même Next et les services simulés sur loopback. Aucune clé fournisseur n’est nécessaire.

## Recette restant au propriétaire

Vérifier en qualification l’accès réel à la liste des modèles du projet, la création d’une Response, les limites fournisseur, les paramètres de conservation et l’octroi des crédits dans l’organisation liée. Effectuer un benchmark synthétique après vérification de l’enveloppe restante. Effectuer ensuite un parcours de devis de bout en bout avec Auth, PostgREST et Edge du même environnement. Les modules métier encore à créer disposent d’entrées de routage. L’intégration n’implémente pas une analyse de plans ou un assistant client complet à partir de ces entrées.

Le poste a subi une collision entre installations de dépendances pendant la qualification. Le répertoire généré d’une ancienne copie de stabilisation a été reconstitué depuis son propre lockfile et huit contrôles de cette copie ont réussi. Les fichiers versionnés de cette ancienne copie ont été préservés.

## Fichiers modifiés depuis la base

### Documentation et dépendances

- `.env.example`
- `HANDOFF.md`
- `deno.lock`
- `docs/ai/AI-ARCHITECTURE.md`
- `docs/ai/AI-BENCHMARK.md`
- `docs/ai/AI-FINOPS.md`
- `docs/ai/AI-MODEL-REGISTRY.md`
- `docs/ai/AI-ROUTING.md`
- `docs/ai/AI-SECURITY.md`
- `docs/ai/AI-SETUP.md`
- `docs/ai/AI-TEST-REPORT.md`
- `package-lock.json`

### Interface et préférences

- `app/admin/ai/page.tsx`
- `app/admin/models/page.tsx`
- `app/admin/page.tsx`
- `app/admin/subscriptions/page.tsx`
- `app/project/[id]/ProjectDetailClient.tsx`
- `components/AiRoutingSelector.tsx`
- `components/EstimateTable.tsx`
- `components/ModelSelector.tsx`
- `components/ProjectRefinement.tsx`
- `lib/ai-client.ts`
- `lib/ai-control-center.ts`
- `lib/auth/supabase-config.ts`

### Vérifications

- `scripts/ai-benchmark-run.mjs`
- `scripts/ai-benchmark.mjs`
- `supabase/functions/_tests/ai-connection.test.ts`
- `supabase/functions/_tests/ai-gateway.test.ts`
- `supabase/functions/_tests/ai-prompts.test.ts`
- `supabase/functions/_tests/ai-provider.test.ts`
- `tests/ai-admin-security.test.ts`
- `tests/ai-benchmark.test.ts`
- `tests/ai-budget.test.ts`
- `tests/ai-client.test.ts`
- `tests/ai-control-center-db.test.ts`
- `tests/ai-control-center.e2e.mjs`
- `tests/ai-control-center.test.ts`
- `tests/ai-estimate-review.test.ts`
- `tests/ai-router.test.ts`
- `tests/ai-usage.test.ts`
- `tests/fixtures/ai-control-center-prerequisites.sql`
- `tests/generate-estimate-error.test.ts`
- `tests/password-recovery.test.ts`

### Base et passerelle

- `supabase/functions/_shared/ai-budget.ts`
- `supabase/functions/_shared/ai-gateway.ts`
- `supabase/functions/_shared/ai-prompts.ts`
- `supabase/functions/_shared/ai-provider.ts`
- `supabase/functions/_shared/ai-router.ts`
- `supabase/functions/_shared/ai-usage.ts`
- `supabase/functions/_shared/estimate-validation.ts`
- `supabase/functions/_shared/generate-estimate-error.ts`
- `supabase/functions/admin-ai-control/connection.ts`
- `supabase/functions/admin-ai-control/index.ts`
- `supabase/functions/generate-estimate/index.ts`
- `supabase/functions/refine-project/index.ts`
- `supabase/functions/regenerate-estimate/index.ts`
- `supabase/migrations/20261201120000_ai_control_center.sql`
- `supabase/migrations/20261201120100_ai_estimate_review.sql`
