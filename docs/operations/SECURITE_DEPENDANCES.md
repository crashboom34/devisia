# Dépendances de sécurité après P0-B + P1

Revue du **29 novembre 2026** sur la branche de stabilisation issue de
`main@1b192bf98161c917948ea7f16ea632ae4e2fd5c0`.

## Mesure initiale

Le lockfile de production contenait 13 alertes npm. Deux concernaient les
dépendances d'exécution. Next.js 16.3.8 était classé critique et Zod 3.25.76
élevé. Les onze autres signaux concernaient la chaîne de développement et de
construction.

Les contrôles de portée n'ont trouvé aucun import de Zod, aucune directive
`use cache`, aucun appel à `unstable_cache`, aucune Server Action, aucun
import de `next/image` et aucune route Edge déclarée. La configuration
`images.unoptimized: true` désactive l'optimiseur d'images Next.js.

Ces absences réduisaient l'exploitabilité observée dans Devisia. Elles ne
constituaient pas une correction suffisante pour une dépendance runtime
critique. La mise à jour de Next.js reste la mesure retenue.

## Avis et versions corrigées

| Composant | Version initiale | Plage ou version corrigée publiée | Version retenue | Portée Devisia | Verdict |
| --- | --- | --- | --- | --- | --- |
| Next.js | 16.3.8 | 16.4.1 corrige les avis critiques image et cache ainsi que l'avis élevé Server Actions. 16.4.5 corrige les avis de novembre couvrant les versions jusqu'à 16.4.4. | 16.4.6 | App Router en production. Les primitives conditionnant les avis n'ont pas été trouvées, mais le framework reste exposé au trafic public. L'avis sur le transfert de réponses vise l'auto-hébergement derrière un proxy HTTP/1.1 et ne s'applique pas au déploiement Vercel observé. | **GO** |
| Zod | 3.25.76, dépendance directe inutilisée | 4.6.6 | Dépendance runtime retirée. La copie indirecte d'ESLint est 4.6.7 et marquée `dev`. | Aucun import applicatif trouvé. La copie restante ne fait pas partie du graphe de production. | **GO** |
| Vitest et `@vitest/mocker` | 4.1.11 | 4.1.12 | 4.1.12 | Outil de test uniquement. Les exécutions Devisia utilisent `vitest run` sans serveur public. | **GO**, correction de développement indépendante |
| Outils transitifs | Vite 8.3.0, TypeScript ESLint 8.70.1, minimatch 10.2.6, postcss-selector-parser 6.1.4 | Résolution npm dans les plages compatibles | Vite 8.4.0, TypeScript ESLint 8.74.0, minimatch 11.0.9, postcss-selector-parser 6.1.6 | Développement et build. Aucun service Vite ou parseur CSS exposé par l'application produite. | **GO**, risque de régression couvert par la qualification |

Le paquet `eslint-config-next` suit Next.js en 16.4.6. React et React DOM
restent en 19.3.0. Les paquets SWC optionnels multi-plateformes restent dans le
lockfile. Aucun override de sécurité n'est nécessaire.

## Qualification

- `npm ci` a installé 639 paquets avec code 0.
- `npm audit --omit=dev --json` ne signale aucune vulnérabilité.
- `npm audit --json` ne signale aucune vulnérabilité.
- La suite sans phase SQL 2 réussit sur 23 fichiers et 175 tests.
- Les copies de recette limitées à P0-B phase 1 et P1 réussissent 15 tests.
  Trois tests propres à la phase 2 restent exclus.
- Total qualifié dans le périmètre autorisé, 190 tests réussis et 3 exclus.
- `npm run typecheck` réussit.
- `npm run lint` réussit avec 4 avertissements connus et aucune erreur.
- `npm run build` réussit sous Next.js 16.4.6 avec Turbopack et génère
  34 routes. Le build a utilisé des valeurs publiques factices locales.
- Un second build du même code (`d5e4eff`) utilise la configuration de la
  pile synthétique locale GoTrue 2.199.0 et PostgREST 14.18. Dans Chromium,
  connexion, ouverture du devis, duplication et ouverture du brouillon passent.
  Une seule RPC est émise (HTTP 200). Les totaux et remises concordent, les
  clés de postes sont renouvelées. L'écran tient à 390 px de large.

La phase SQL 2 n'a pas été exécutée. Les fichiers de test versionnés restent
inchangés. Aucun test d'exploitation, accès à la production ou changement de
secret n'a été effectué.

## Risques résiduels

- `npm audit` représente l'état du registre au moment de la revue. Le contrôle
  doit être rejoué avant chaque fusion de dépendances.
- Recharts 2.15.4 et ESLint 9.39.5 sont signalés comme branches non maintenues
  pendant `npm ci`. Leur migration nécessite un lot séparé avec tests ciblés.
- La recette navigateur a porté sur les pages publiques et le parcours
  authentifié de duplication. Les appels aux fournisseurs IA étaient bloqués.
  La feuille de style des polices Google est externe. Le rendu de repli a
  été vérifié avec cette requête bloquée.
- Les quatre avertissements ESLint existants portent sur une police et trois
  balises `img`. Ils ne bloquent pas ce correctif de sécurité.

## Finalisation de la PR #27 sous Node 22

La commande d'installation Vercel est `npm ci`. Le changement du lockfile
se limite au champ `engines.node` du paquet racine. Les versions, URL et
empreintes d'intégrité des dépendances restent identiques au candidat
`b3c379b326926b67b242d81f97d03027c8a510ff`.

Le projet Vercel est réglé sur Node 22.x. Le manifeste exige `^22.13.0`.
Supabase JS 2.116.0 demande Node 22.0, Vite 8.4.0 demande Node 22.12 sur
cette branche de versions, et la version verrouillée d'`eslint-visitor-keys`
(`@typescript-eslint/visitor-keys`) porte la borne commune à 22.13.
La borne haute exclut Node 23 et les versions majeures suivantes, ce qui
aligne la sélection Vercel sur 22.x. [Versions Node.js sur Vercel](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
· [Compatibilité de Vite 8](https://vite.dev/blog/announcing-vite8).

`git.deploymentEnabled` désactive uniquement `codex/stabilisation-p0b-p1`.
Une branche absente de cette liste est activée par défaut et `main` conserve
son comportement de déploiement Git. [Configuration Git de Vercel](https://vercel.com/docs/project-configuration/git-configuration).

La recette locale cible P0-B phase 1 et P1. Le `npm test` non filtré
simule aussi la phase 2 dans PGlite. Le rejeu ciblé utilise une configuration
de test externe qui retire les deux chargements de la phase 2 dans les
fixtures partagées, ignore les trois scénarios propres à la phase 2 et
interdit la lecture des deux fichiers SQL réservés. Les tests versionnés
restent inchangés. La phase 2 reste dans `supabase/deferred/`. Le script de
revue des privilèges reste dans `docs/operations/sql/`. Aucun des deux
n'est dans le chemin d'installation ou de build Vercel. Le dépôt ne déclare
aucun workflow GitHub Actions. Le répertoire `supabase/migrations/` ne
contient ni la phase 2 ni le script de revue.

Rejeu du 29 novembre 2026 sous Windows avec Node 22.23.5 et npm 10.9.9.

| Contrôle | Résultat |
| --- | --- |
| `npm ci --no-audit --no-fund --prefer-offline` avec `engine-strict` | 556 paquets installés, code 0, empreinte du lockfile inchangée. |
| `npm audit --package-lock-only --json` avec et sans `--omit=dev` | Code 0 et zéro vulnérabilité dans les deux périmètres. |
| Vitest, P0-B phase 1 + P1 | 25 fichiers, 190 réussites, 3 scénarios de phase 2 exclus, 0 échec. |
| `npm run build` | Code 0 sous Next.js 16.4.6 et Turbopack. Génération statique 34/34 avec variables Supabase factices locales. |
| `npm run typecheck` | Code 0. |
| `npm run lint` | Code 0, les 4 avertissements connus, aucune erreur. |

SHA-256 du lockfile testé `e6035b890e80844fef983f338e83e07c8067e3d05d58f81c07642fa777d0eadf`.
Le build a été vérifié localement. La recette SQL utilise PGlite en mémoire.

## Sources

- Avis Next.js sur l'optimisation d'images, versions corrigées 16.4.1 et
  contournement Sharp 0.35.5. [GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw)
- Avis Next.js sur `use cache` et les tableaux typés, corrigé en 16.4.1.
  [GHSA-673q-mjm6-r5xr](https://github.com/advisories/GHSA-673q-mjm6-r5xr)
- Avis Next.js sur les Server Actions, corrigé en 16.4.1.
  [GHSA-p3m5-59mp-jv5r](https://github.com/advisories/GHSA-p3m5-59mp-jv5r)
- Avis Next.js de novembre sur le cache, l'image, les cookies Edge et les
  réponses HTTP, corrigés en 16.4.5.
  [GHSA-mfr8-8qww-v76h](https://github.com/advisories/GHSA-mfr8-8qww-v76h),
  [GHSA-vc7v-qv4w-wrv8](https://github.com/advisories/GHSA-vc7v-qv4w-wrv8),
  [GHSA-7qx7-33qx-rqx2](https://github.com/advisories/GHSA-7qx7-33qx-rqx2),
  [GHSA-f3mh-rxg3-f5g2](https://github.com/advisories/GHSA-f3mh-rxg3-f5g2),
  [GHSA-pc58-hwjq-p385](https://github.com/advisories/GHSA-pc58-hwjq-p385) et
  [GHSA-rhh4-g77r-r9qj](https://github.com/advisories/GHSA-rhh4-g77r-r9qj)
- Avis Zod sur l'épuisement mémoire, corrigé en 4.6.6.
  [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)
- Avis Vitest sur l'enregistrement de mocks et le contournement Windows,
  corrigés en 4.1.12.
  [GHSA-qxg6-89mg-rqv8](https://github.com/advisories/GHSA-qxg6-89mg-rqv8) et
  [GHSA-xp26-3454-mjgp](https://github.com/advisories/GHSA-xp26-3454-mjgp)
