# Devisia — handoff opérationnel

Mis à jour le **29 novembre 2026**. Commencer chaque intervention par [AGENTS.md](AGENTS.md), puis par ce handoff.

## Production vérifiée le 29 novembre 2026

| Composant | État et preuve |
| --- | --- |
| GitHub | La [PR #26](https://github.com/crashboom34/devisia/pull/26) a été fusionnée à 13 h 09 UTC. Son candidat `992c3fd6fc276780a8d86beed80ae2e600845ddc` et le [commit de fusion](https://github.com/crashboom34/devisia/commit/1b192bf98161c917948ea7f16ea632ae4e2fd5c0) ont le même arbre Git, `8fd21e4d6a267dcf6c9925285cdf01868920abe7`. |
| Vercel | [devisia.vercel.app](https://devisia.vercel.app) sert la fusion `1b192bf`. Le [déploiement Git de production](https://devisia-50nq0u44m-alexs-projects-8cfc52b5.vercel.app) `dpl_D3ejUEeiQQXngip3woaRDxVEkbnh` est `READY`. |
| Supabase | Le [registre du projet de production](https://supabase.com/dashboard/project/fwuwzoxanrmsobwfnbxe/database/migrations) contient 42 versions, dont P0-B phase 1 `20261122120000` puis P1 `20261123130000`. **La phase 2 `20261123140000` est absente et reste interdite.** |
| Recette | Sur le domaine public, comptes de test sur ordinateur et mobile. Devis créé, dupliqué, modifié et accepté, chantier ouvert, heures, dépenses, avenant et capture vérifiés. Refus attendus pour le membre et l’autre entreprise. Les 2 290 lignes publiques antérieures ont conservé leurs valeurs. Le calcul indépendant des quatre chantiers a concordé au centime. |

Les reçus privés du lot sont classés hors Git dans `prod-992c3fd-20261129/`. Le rapport `RESULTATS.md`, le manifeste `empreintes-preuves.json`, les reçus de migration, `fusion.json`, `vercel-ready.json` et `recette/RESULTATS_RECETTE_PRODUCTION.md` permettent de recouper ces observations. Les comptes synthétiques de recette ont été conservés pour leur traçabilité.

## Décisions et historique à conserver

- **22 novembre · P0-A.** Après les instructions de projet (PR #23), la PR #24 a livré les [contrats financiers](docs/architecture/P0_A_CONTRATS_FINANCIERS.md) sur `22333b7`. La lecture du budget par l’écran et par les RPC pouvait diverger en présence de plusieurs versions.
- **22–24 novembre · P0-B.** Le [contrat P0-B](docs/architecture/P0_B_INTEGRITE_FINANCIERE.md) fige le budget v1 et les références. La RPC de résumé financier et les captures utilisent les agrégats complets. Les avenants sont validés sous verrou. Le membre autorisé peut lire les durées. Les finances chantier sont réservées aux administrateurs habilités. L’ancien frontend lit encore des colonnes historiques. Leur restriction demande le retrait vérifié des anciens clients, un retour applicatif compatible et une autorisation distincte. [Runbook P0-B](docs/operations/P0_B_RELEASE_GATE.md)
- **24 novembre · P1.** La [release combinée](docs/operations/DEVISIA_P0B_P1_RELEASE.md) a réuni la branche de la PR #25, le correctif de séquencement et la duplication. La copie crée un brouillon du même projet avec de nouvelles clés de postes. Le rejeu d’une demande réutilise son identifiant. Les montants, remises, coûts manuels et scénario sont conservés.
- **27–29 novembre · Qualification.** La répétition isolée a détecté la récursion RLS `42P17`, puis une erreur de délimitation SQL `42601` et une assertion de test incorrecte. Le candidat final `992c3fd` a passé la répétition sur PostgreSQL Supabase 17 sous Linux, la concurrence sur deux connexions, GoTrue, PostgREST et les deux frontends. La qualification de la phase 1 comptait **190 tests applicatifs réussis et trois exclus**, réservés à la phase 2. TypeScript et build réussis, quatre avertissements ESLint. Rapport privé `linux-verification/qual-992c3fd-20261129/RESULTATS.md`.
- **29 novembre · Sauvegarde avant publication.** La sauvegarde chiffrée de 12 h 51 UTC a été vérifiée par lecture de l’archive. Ses 76 tables, 3 842 lignes, rôles et droits concordaient avec la sauvegarde restaurée intégralement sous Linux. Cette équivalence a servi de preuve de restaurabilité pour la nouvelle archive. La recette et le rapprochement historique ont ensuite été effectués sur la production.

## Références de travail

Le [cahier maître](docs/product/DEVISIA_CAHIER_DES_CHARGES_MAITRE.md) décrit les 22 modules et les priorités métier. Le propriétaire a signalé l’achèvement de l’audit statique préliminaire. L’ordre des prochains lots et l’architecture cible restent à approuver. Conserver Next.js, Supabase, les historiques et l’isolation entre entreprises. Le lockfile fait foi pour les versions du frontend. Les instructions Bolt restent propres à cet outil. Le projet cité par l’ancien guide `APPLY_SCHEMA_INSTRUCTIONS.md` ne correspond pas à la production.

Avant le pointage mobile, revoir les droits sur les coûts salariaux et le lien salarié-compte. Restent à définir les taux datés, la clé de rejeu des dépenses et les contrats de ventilation des tâches et consommations. Les reports de facturation client, de signature, de changement de domaine et de refonte restent en vigueur.

## Prochaine décision

Examiner la [PR #27 de stabilisation](https://github.com/crashboom34/devisia/pull/27) et la [qualification finale sous Node 22](docs/operations/SECURITE_DEPENDANCES.md#finalisation-de-la-pr-27-sous-node-22). La branche de la PR est exclue des déploiements Git Vercel. `main` reste activée et une fusion peut déclencher le build de production. Confirmer l’accord sur la fusion et ce déploiement avant de procéder.

La [revue des permissions Supabase](docs/operations/SECURITE_SUPABASE.md) et le [protocole de sauvegarde et de surveillance](docs/operations/SAUVEGARDE_ET_SURVEILLANCE.md) restent soumis à leurs décisions respectives. La phase SQL 2 et le script de revue des privilèges exigent des autorisations distinctes.
