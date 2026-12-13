# Devisia — hébergement du frontend sur Cloudflare Workers Free

État au 12 décembre 2026 (qualification hébergée : § 5). Branche `codex/cf-opennext-experiment`, rebasée sur le candidat `55f11ec` (PR #34). Décision du propriétaire du 10 décembre : Cloudflare Workers Free est la cible prioritaire pour remplacer Vercel Hobby, sous réserve de qualification. Le changement d'adresse est accepté pour cette mission. Le nom Devisia, le compte, les entreprises, les chantiers et les devis restent identiques. Budget additionnel : 0 €.

## 1. Conditions vérifiées

| Sujet | Constat | Source |
| --- | --- | --- |
| Usage commercial | Aucune clause ne réserve le Free à un usage non commercial. Interdit : revendre l'accès aux services (2.2.1(a)). | Self-Serve Subscription Agreement, mis à jour le 12 septembre 2025 |
| Données de carte | 2.2.1(h) interdit de « process or collect » des données de carte sur une propriété servie en Free. Devisia n'en collecte aucune : pas de SDK Stripe, pas de checkout, pas de webhook dans le dépôt. Toute future intégration de paiement devra rediriger vers une page Stripe Checkout hébergée par Stripe, jamais un formulaire ou un iframe de carte sur l'adresse Devisia. | idem |
| Données personnelles | Le DPA client (v6.4 du 3 avril 2026) est incorporé par référence (6.1). Transferts : clauses contractuelles types UE (modules 2 et 3), Data Privacy Framework, avenants Royaume-Uni et Suisse. Les annexes et la liste des sous-traitants restent à relire par le propriétaire. | Customer DPA |
| Entraînement IA | Developer Platform § 5 : le contenu client ne sert qu'à fournir les services. Aucun service Workers AI n'est utilisé. | Service-Specific Terms, 28 septembre 2026 |
| Disponibilité | Aucun SLA en Free. Services « AS IS », responsabilité plafonnée aux montants payés (0 €). Le Free peut être résilié à la discrétion de Cloudflare. Les sous-domaines `workers.dev` peuvent être renommés avec une semaine de préavis (Developer Platform § 7). | idem |
| Moyen de paiement | Le Free Workers n'en demande pas ; seuls les services payants l'exigent (4.1). Au-delà du quota, les requêtes sont refusées (erreur 1027) et non facturées. **Cloudflare Access (Zero Trust Free) exige une carte** : non utilisé. | Self-Serve 4.1, page Pricing du 8 décembre 2026, page d'inscription Zero Trust |

Lecture du texte, pas un avis juridique.

## 2. Limites Free (page officielle du 25 novembre 2026)

100 000 requêtes par jour (remise à zéro à minuit UTC, erreur 1027 au-delà), 10 ms de CPU par requête (l'attente réseau ne compte pas, dépassement : erreur 1102), 128 Mo de mémoire par isolat, Worker de 64 Mio non compressé, démarrage de 1 s (erreur 10021 au déploiement), 50 sous-requêtes, 20 000 fichiers statiques de 25 Mio au plus. Les requêtes vers les fichiers statiques sont gratuites et illimitées et n'invoquent pas le Worker.

## 3. Adaptations du code

- **OCR.** La route `/api/plans/ocr-assets` lisait `node_modules` par `fs` : HTTP 500 sur Workers. Les cinq fichiers Tesseract (11,9 Mio au total, 3,72 Mio au plus) sont copiés par `prebuild`/`predev` vers `public/plans-ocr/tesseract-7.0.0-core-7.0.0-fra-1.0.0/`, après contrôle de taille et de SHA-256 contre `lib/plans-metres/ocr-assets.json`. Le build échoue si une dépendance change sans revue. Le chemin versionné permet un cache `immutable` d'un an (`public/_headers` pour Cloudflare, `headers()` pour Next.js). Le Web Worker Tesseract les charge sur la même origine, sans `blob:` ; il reconnaît le gzip par ses octets magiques, donc un décodage transparent ne le casse pas. La route est supprimée.
- **Qualification gardée.** `wrangler.jsonc` déclare un Worker de production fermé (`workers_dev: false`, aucune ressource facturable) et un environnement `qualification` lié au seul isolat `vibvekzkhadsiabfvhkp`. Son point d'entrée `cloudflare/qualification-worker.mjs` place l'application derrière une authentification Basic, puis un cookie HttpOnly signé de 12 h. Le garde reste fermé si un secret manque. Il retire le mot de passe avant l'application et ajoute `X-Robots-Tag: noindex`. Les fichiers statiques ne passent pas par le garde : ils ne contiennent que le build et des fichiers synthétiques. Les secrets sont dans le coffre DPAPI `D:\Devisia-v136-qualification-secrets\cloudflare-gate.clixml`.
- **Contrôles.** `scripts/cloudflare/check-free-limits.mjs` vérifie taille du Worker, nombre et taille des fichiers statiques, et projet Supabase inliné dans le build. Une étape CI le rejoue sans compte ni déploiement.
- **Vercel.** `vercel.json` désactive la publication automatique de `main` : la future fusion de la PR #34 ne publiera rien sur Vercel. `devisia.vercel.app` continue de servir la V1.2 (`dpl_HrrHECCkwZHx2qrfifsxBTydqfFc`) et n'est pas supprimé.

## 4. Mesures locales du 10 décembre

| Contrôle | Résultat |
| --- | --- |
| Build OpenNext (`@opennextjs/cloudflare` 1.20.20, Next 16.4.6) | réussi |
| Worker de qualification | 10 170 Kio (2 128 Kio gzip), 9,93 Mio sur 64 |
| Fichiers statiques | 129, le plus gros 3,72 Mio |
| Projet Supabase inliné | `vibvekzkhadsiabfvhkp` seul |
| `wrangler dev --env qualification` | 401 sans identifiants ou mauvais mot de passe ; 200 et cookie après Basic ; pages `/`, `/dashboard`, `/auth/login`, `/health`, `/demo/plans`, `/pricing`, `/project/…` en 200 ; ancienne route OCR en 404 ; cinq fichiers OCR en 200 sans identifiants, empreintes identiques, cache immuable |
| Vitest / TypeScript / ESLint / audit | 451 tests, 63 fichiers ; 0 erreur TS ; 0 erreur lint (4 avertissements préexistants) ; aucune vulnérabilité haute |

Ces mesures ne prouvent pas le respect des 10 ms de CPU : seule la plateforme Cloudflare les mesure.

## 5. Qualification réelle sur Cloudflare (12 décembre 2026)

### 5.1 Compte et déploiement

- **Compte.** Compte habituel du propriétaire `c859a786435c15dee8645355bc69271f`. La page Facturation › Abonnements affiche un seul abonnement, **Workers Free (Actif)**, et **aucun moyen de paiement enregistré**. R2 n'est pas activé (API 10042), aucun KV, D1, Pages ni zone. Le sous-domaine `piecolorama.workers.dev` existait déjà.
- **Wrangler.** `wrangler login` limité à six portées : `account:read`, `user:read`, `workers:write`, `workers_scripts:write`, `workers_tail:read`, `offline_access`. Les portées par défaut, dont `billing:write`, n'ont pas été accordées.
- **Worker.** `devisia-qualification`, `https://devisia-qualification.piecolorama.workers.dev`. Build avec les seules variables publiques de l'isolat ; `check-free-limits.mjs` : 9,71 Mio sur 64, 131 fichiers statiques, seule référence `vibvekzkhadsiabfvhkp`. Démarrage mesuré au déploiement : 240 à 302 ms, sous la limite de 1 s. Le Worker de production `devisia` n'est pas déployé.
- **Garde.** Avant les secrets : 503 sur toutes les routes. Après `wrangler secret put` par l'entrée standard : 401 sans identifiants et avec un mauvais mot de passe, 200 avec Basic, cookie `HttpOnly`, `X-Robots-Tag: noindex, nofollow`. Fichiers OCR en 200 sans identifiants, `max-age=31536000, immutable`. Ancienne route OCR en 404.

### 5.2 Mesure du CPU

Méthode : `scripts/cloudflare/measure-qualification.mjs` envoie 20 requêtes séquentielles puis 10 simultanées par route, avec le compte synthétique pilote de l'isolat. Le CPU est lu dans Workers Observability (échantillonnage 100 %, 421 événements sur 421 requêtes) ; `wrangler tail` est échantillonné sous charge et sert seulement au contrôle. Reçus : `D:\Devisia-v136-qualification-preuves\cloudflare-measure-20261212-run{1,2}.json` et `cloudflare-soak-20261212-project.json`.

| Route (série 2, version `cf7432d6`) | CPU P50 | P95 | Max | Statuts |
| --- | --- | --- | --- | --- |
| `/`, `/pricing`, `/features`, `/auth/login`, `/demo/plans`, `/health` | 1-2 ms | 5-12 ms | 12 ms | 200 |
| `/dashboard`, `/admin/ai` | 1-2 ms | 5 ms | 6 ms | 200 |
| `/project/[id]` | 25 ms | 181 ms | 183 ms | 200 |
| API Plans `capability` (pilote, autre entreprise, anonyme) | 8 ms | 94 ms | 110 ms | 200 / 403 / 401 |
| API Plans `scan-status` | 9 ms | 123 ms | 152 ms | 200 |
| API Plans instantané | 11 ms | 113 ms | 118 ms | 200 |

- **Origine des pics.** Le démarrage global n'est pas imputé aux requêtes : la première requête d'une nouvelle version a coûté 10 ms. Chaque nouvel isolat paie en revanche 90 à 180 ms au premier rendu dynamique ou au premier appel d'API. Ce coût correspond à l'évaluation des runtimes Next.js (`app-page`, `app-route`). Les rafales simultanées créent des isolats, y compris à Paris (CDG) en plus de Marseille (MRS). Les requêtes suivantes reviennent à 3-20 ms.
- **Corrections appliquées.**
  1. L'API Plans charge `@supabase/postgrest-js` et `@supabase/functions-js` (2.116.0, déjà présents sous supabase-js), avec la vérification `GET /auth/v1/user`, au lieu de supabase-js complet. Son chunk serveur passe de 318 à 128 Kio.
  2. `/project/[id]` est rendu côté navigateur seulement (`ProjectDetailLoader`, `ssr: false`). La session vit dans `localStorage` et le serveur ne rendait qu'un état de chargement. Le graphe du chantier ne figure plus dans le bundle serveur.
  Le contrat d'API et les URL sont inchangés. Effet mesuré : CPU à chaud de l'API inchangé (médiane 6-10 ms). Le coût par nouvel isolat reste dominé par le runtime Next.js.
- **Endurance `/project/[id]`.** 400 requêtes séquentielles puis 20 simultanées : 383 événements, P50 8 ms, P90 15 ms, P95 18 ms, P99 172 ms, moyenne 11,1 ms, 92 au-delà de 10 ms. **Aucun `exceededCpu` et aucun 1102**, 420 réponses 200.
- **Bilan.** Sur environ 1 650 requêtes, toutes les issues sont `ok`, sans 1102. Le critère « CPU P95 sous 10 ms par route critique » est **atteint pour les pages statiques et publiques**. Il est **dépassé pour `/project/[id]` et l'API Plans**, à cause du premier passage sur chaque isolat. Cloudflare indique qu'un isolat tolère des dépassements peu fréquents, sans chiffrer cette tolérance, et coupe un dépassement régulier. Le dépassement observé n'a pas été coupé. Pour éliminer le coût par isolat, il faudrait sortir ces routes du rendu Next.js à la demande, avec un changement d'URL ou d'architecture, ce qui n'a pas été fait. Une alerte sur `exceededCpu` dans Workers Observability est la surveillance prévue pendant le pilote.

- **Parcours navigateur.** `scripts/cloudflare/browser-smoke.mjs` utilise Chrome installé, à 1 440 px et 390 px, avec le garde par `httpCredentials`. Le parcours enchaîne la connexion du compte synthétique pilote et le tableau de bord. Il ouvre ensuite le chantier, dont le titre et les cinq onglets sont rendus côté navigateur, puis l'onglet Plans et métrés avec ses documents synthétiques et un refus antivirus affiché. Le chantier de l'autre entreprise renvoie au tableau de bord : le 403 de l'API est la seule erreur console. Hors Cloudflare et isolat, seules les requêtes Google Fonts sont observées (préexistant). Reçu et captures : `D:\Devisia-v136-qualification-preuves\cloudflare-browser-20261212\`. Non couverts : lien de connexion, affinage, devis, PDF, rentabilité, import, OCR, achats, 3D, Super Administration et Feature Flags.

### 5.3 Déroulé initial (référence)

1. `wrangler whoami` : compte Free, aucune souscription payante.
2. Secrets du garde poussés par l'entrée standard (`wrangler secret put … --env qualification`), jamais en argument ni en journal.
3. Build avec les seules variables publiques de l'isolat, `check-free-limits.mjs … vibvekzkhadsiabfvhkp`, puis `opennextjs-cloudflare deploy --env qualification`. L'erreur 10021 (démarrage au-delà de 1 s) apparaîtrait ici.
4. Ajout de l'URL `workers.dev` aux redirections Auth **de l'isolat seulement**.
5. Mesure par `wrangler tail --format json` (CPU et durée par invocation) et par Workers Observability : pages publiques, tableau de bord, chantier, API Plans (`capability`, `scan-status`, instantané), 20 requêtes successives puis 10 simultanées par route critique. Critère : aucun 1102, aucun `exceededCpu`, CPU P95 sous 10 ms.
6. Parcours navigateur sur données synthétiques : connexion et déconnexion, lien de connexion, tableau de bord, chantier, affinage, devis, PDF, rentabilité, Plans et métrés, import, OCR, verdict antivirus, achats, 3D, Super Administration, Feature Flags, refus d'une autre entreprise.

## 6. Compte unique et adresse

- Rien ne change dans la base ni dans l'Auth de production : mêmes identifiants, mêmes mots de passe, mêmes données. La session Supabase est stockée par le navigateur pour chaque adresse : sur la nouvelle adresse, le propriétaire se reconnecte une fois avec ses identifiants habituels.
- À la bascule, avec autorisation : ajouter la nouvelle adresse à la liste des redirections Auth de production, puis en faire la Site URL. Garder `https://devisia.vercel.app/**` dans la liste pendant la transition. Vérifier les modèles d'e-mail qui utilisent `{{ .SiteURL }}`. La récupération de mot de passe utilise déjà l'origine courante.
- Stripe : aucun appel, webhook ni collecte de carte dans le dépôt. Les 2 abonnements existants sont des lignes en base, inchangées. Vérifier dans le tableau de bord Stripe, en lecture, qu'aucun webhook ni lien de retour ne vise `devisia.vercel.app`.
- **Adresse A, domaine déjà possédé** : sous-domaine `app.<domaine>` en domaine personnalisé du Worker. Exige que le domaine soit une zone Cloudflare (changement des serveurs de noms, autorisation explicite) ou un enregistrement CNAME selon l'offre disponible. Aucune modification DNS sans accord.
- **Adresse B, `devisia.<sous-domaine>.workers.dev`** : gratuite et immédiate, mais renommable par Cloudflare avec une semaine de préavis, sans SLA, et partagée avec le domaine `workers.dev` (réputation, filtrage d'entreprise). Acceptable pour un démarrage, avec A comme cible.

## 7. Bascule et retour arrière

La bascule suit le [dossier de livraison V1.3.6](DEVIZIA_V136_LIVRAISON.md) § 8. L'étape 5 publie le Worker `devisia` au lieu de Vercel. Retour arrière du frontend : les adresses Vercel restent actives et servent la V1.2. On rétablit la Site URL Auth sur `devisia.vercel.app`. Le Worker Cloudflare est désactivé par `wrangler delete`, sur autorisation, ou en retirant sa route.

## 8. Dépense

0 €. Aucun achat, abonnement, domaine ou moyen de paiement.
