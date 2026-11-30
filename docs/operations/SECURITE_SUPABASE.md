# Stabilisation de la sécurité Supabase

Relevé effectué le 29 novembre 2026 sur les métadonnées du projet de production, sans lecture de données client et sans mutation.

## Security Advisor

Le relevé contient 52 constats :

- 38 portent sur la visibilité du schéma GraphQL ;
- 12 portent sur des fonctions `SECURITY DEFINER` appelables après connexion ;
- 1 porte sur la protection des mots de passe compromis ;
- 1 signale une table RLS sans politique.

La visibilité GraphQL expose les noms et colonnes accordés aux rôles PostgreSQL. Elle ne contourne pas les politiques RLS. Les droits `SELECT` concernés alimentent aussi les parcours PostgREST de Devisia. Une révocation globale n'est donc pas compatible avec l'application actuelle. Le dépôt n'appelle pas l'endpoint GraphQL. La désactivation de l'extension reste une correction séparée, soumise à l'inventaire des consommateurs externes et à une recette sur copie.

Les fonctions `SECURITY DEFINER` averties ont toutes un `search_path` explicite. L'inspection de leur définition confirme la présence de contrôles fondés sur l'identité, le rôle ou l'appartenance. Aucune n'est exécutable par les rôles `PUBLIC` ou `anon`. Cette revue statique ne remplace pas une recette d'autorisation par fonction. Les révoquer en bloc casserait des politiques RLS et des parcours publiés.

La table RLS sans politique n'a aucun droit pour les rôles navigateur. Elle reste inaccessible par défaut.

## Correction à faible risque

Deux vues utilisées seulement en lecture par le code versionné conservent des privilèges DML historiques inutiles. Le correctif proposé retire ces privilèges et conserve les lectures nécessaires.

Le cycle de test a été exécuté en deux temps :

1. un test rouge a confirmé que le rôle authentifié possédait encore le droit d'insertion avant correction ;
2. le test vert a confirmé le retrait de `INSERT`, `UPDATE` et `DELETE`, avec maintien de `SELECT`, sur PostgreSQL 17.

Le même changement a ensuite été exécuté dans une transaction sur la base PostgreSQL 17 de recette dérivée de la copie restaurée. Les lectures des deux rôles ont réussi, puis `ROLLBACK` a restauré les ACL initiales.

La réduction a enfin été validée via la pile GoTrue/PostgREST de QA synthétique. La lecture anonyme des tarifs répond HTTP 200. La vue d'administration répond HTTP 200 avec une ligne pour l'identité administratrice temporaire et aucune ligne pour une identité d'une autre entreprise sans rôle global. Une tentative d'insertion sur la vue publique est refusée en HTTP 403 avec le code PostgreSQL `42501`. Le catalogue PostgreSQL confirme simultanément l'absence des droits DML et le maintien des droits de lecture. L'identité temporaire a été retirée et les ACL initiales de la QA ont été restaurées après le contrôle.

Verdict : **GO** pour cette réduction de privilèges dans une migration indépendante, après l'autorisation requise. Le [script de revue](sql/20261129_restrict_subscription_view_dml.review.sql) reste hors des migrations automatiques, vérifie le type des objets et finit toujours par `ROLLBACK`. Aucun SQL de ce lot n'est appliqué automatiquement.

## Corrections différées

| Correction | Verdict | Condition |
| --- | --- | --- |
| Désactiver GraphQL | GO conditionnel | Confirmer l'absence de consommateur externe et tester l'API sur une copie |
| Révoquer globalement les droits GraphQL | NO GO | Casse les accès PostgREST utilisés |
| Modifier en bloc les fonctions `SECURITY DEFINER` | NO GO | Requiert une refonte des contrats RLS/RPC |
| Activer la protection des mots de passe compromis | GO conditionnel | Plan Supabase déjà compatible, aucun frais, recette Auth |
| Ajouter une politique à la table fermée | NO GO | Son absence produit actuellement le refus attendu |

## Vérification récurrente

Après chaque DDL, relancer le Security Advisor puis vérifier les droits effectifs, les politiques RLS et les `search_path` des fonctions à privilèges. Conserver la matrice précise hors du dépôt public.

Sources officielles :

- [Visibilité GraphQL anonyme](https://supabase.com/docs/guides/observability/advisors?queryGroups=lint&lint=0026_pg_graphql_anon_table_exposed)
- [Visibilité GraphQL authentifiée](https://supabase.com/docs/guides/observability/advisors?queryGroups=lint&lint=0027_pg_graphql_authenticated_table_exposed)
- [Sécurité des mots de passe](https://supabase.com/docs/guides/auth/password-security)
