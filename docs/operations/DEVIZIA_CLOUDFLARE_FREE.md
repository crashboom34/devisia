# Devisia — hébergement du frontend sur Cloudflare Workers Free

État au 10 décembre 2026. Branche `codex/cf-opennext-experiment`, rebasée sur le candidat `55f11ec` (PR #34). Décision du propriétaire du 10 décembre : Cloudflare Workers Free est la cible prioritaire pour remplacer Vercel Hobby, sous réserve de qualification. Le changement d'adresse est accepté pour cette mission. Le nom Devisia, le compte, les entreprises, les chantiers et les devis restent identiques. Budget additionnel : 0 €.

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

## 5. Qualification réelle sur Cloudflare

**En attente du compte Cloudflare du propriétaire.** Aucun compte n'existait dans le navigateur ni dans Wrangler le 10 décembre. Déroulé prévu, une fois `wrangler login` fait :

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
