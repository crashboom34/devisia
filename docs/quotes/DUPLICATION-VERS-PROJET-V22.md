# Duplication d'un devis vers un autre projet — V2.2

Priorité 2 de la feuille de route (AGENTS.md). Cahier maître, partie I § 4 : « un devis source même accepté peut servir de modèle à un nouveau brouillon, nouvel identifiant/numéro, nouveau client/projet explicite, aucune réutilisation d'acceptation/engagement/historique, aucun coût réel recopié, pas de double imputation ». Aucun appel à un modèle d'IA (§ 3, Coûts IA). Complète la duplication livrée en P1 (`docs/operations/DEVISIA_P0B_P1_RELEASE.md`).

## Existant

`public.duplicate_quote(source, titre, copie)` (migrations `20261123130000` et `20261212165529`, en production) copie un devis dans **son propre projet**. Une politique RLS restrictive, `Protect duplicate quote source`, exige que la source appartienne au même projet que la copie.

## Changement

| Élément | Avant | V2.2 |
| --- | --- | --- |
| RPC | 3 arguments, même projet | Surcharge `duplicate_quote(source, titre, copie, projet_cible)`. La version à 3 arguments garde sa signature et délègue avec une cible nulle. |
| Politique d'insertion | Source dans le même projet | Source **et** projet cible dans la même entreprise que la copie. L'appelant doit en être administrateur. |
| Client de la copie | Client du devis source | Même projet : inchangé. Autre projet : nom du client et adresse du chantier **du projet cible**. L'adresse de facturation de l'ancien client n'est pas reprise. |
| Interface | Titre seul | Choix du « Projet de destination » parmi les projets de l'entreprise source. Le récapitulatif affiche le client et l'adresse du chantier qui seront utilisés. |

Les autres règles restent celles de la duplication actuelle :
- **Contenu repris** : lignes, prix, TVA, remise, options non comprises, conditions applicables à la source, coûts prévus manuels.
- **Clés de poste** : nouvelles clés de ligne.
- **État de la copie** : brouillon, jamais actif, sans acceptation, sans instantané et sans chantier.
- **Coûts réels** : ils restent sur les chantiers et ne sont jamais copiés.

## Sécurité et isolation

- **Lectures et écritures** : toutes passent par la RLS de l'appelant, car le RPC est `security invoker`.
- **Projet cible d'une autre entreprise** : il répond « introuvable » (`42501`). C'est vrai même si l'appelant administre les deux entreprises, parce que la source et la cible doivent partager la même entreprise.
- **Insertion directe avec `duplicate_source_id`** : elle reste bornée par le validateur `private.is_valid_duplicate_quote_source`, en `security definer` et sans récursion RLS.
- **Idempotence** : le même identifiant de copie avec le même projet cible rend la même copie. Le même identifiant avec un autre projet ou un autre titre est refusé (`23505`). L'interface renouvelle l'identifiant quand la destination change.

## Compatibilité et livraison

- **Migration** : `20261221120000_duplicate_quote_to_project.sql`, additive. Le profil `candidate_quote_duplication_v2_2` compte 72 versions (71 en production, plus celle-ci).
- **Ordre de livraison** : l'interface appelle la version à 3 arguments pour le même projet. Elle peut donc partir avant la migration. Dans ce cas, la copie vers un autre projet affiche « pas encore disponible » (`PGRST202`).
- **Accords requis** : application de la migration sur l'isolat, puis en production.

## Vérifications

- **Base PGlite** (`tests/quote-duplication.test.ts`) : toute la suite historique repasse après la nouvelle migration. Nouveaux cas :
  - copie d'un brouillon et d'un devis accepté vers un autre projet ;
  - projet cible sans client ;
  - cible égale à la source, ou nulle ;
  - autre entreprise, y compris pour un administrateur des deux ;
  - membre non administrateur et rôle anonyme ;
  - insertion directe frauduleuse.
- **Garde des migrations** (`tests/backup/test_migration_guard.py`) : profil à 72 versions.
- **Navigateur** : bout en bout simulé, sur ordinateur et sur mobile.
