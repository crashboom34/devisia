# Qualification du centre IA V1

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
