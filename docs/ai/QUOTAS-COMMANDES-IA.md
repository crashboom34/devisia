# Quotas et suivi des commandes IA : proposition

Daté du 22 décembre 2026. **Proposition seule.** Rien n'est développé, aucun quota n'est fixé et aucun appel payant n'a été fait. Les quantités commerciales sont décidées par le propriétaire.

## Règle retenue

- Les quotas se configurent dans la super-administration, **par abonnement et par fonctionnalité**.
- L'import PDF déterministe n'appelle aucun modèle : **il ne consomme aucun quota IA.** Il reste soumis à ses limites techniques et à la limite de création de devis.

## Ce qui existe déjà

| Besoin | Support actuel |
| --- | --- |
| Droit par offre et par entreprise | `feature_entitlements`, exceptions par entreprise. Une colonne `limits` existe, sans limite dédiée à la commande IA. |
| Modèle, tokens de sortie et coût maximal par appel | `plan_ai_policies`, par offre et par tâche |
| Requêtes, tokens et budget mensuels | Par offre, toutes fonctions IA confondues (`subscription_tiers`) |
| Budgets globaux, par offre, entreprise ou utilisateur | `ai_budget_limits` |
| Réservation avant l'appel, puis coût réel | `ai_budget_reservations`, sous verrou, donc sans dépassement par des appels simultanés |
| Journal par appel | `ai_usage_events` : entreprise, utilisateur, offre, modèle, tokens, coût estimé et réel, durée, statut, code d'erreur |
| Écrans | `/admin/ai`, `/admin/usage` |

**Ce qui manque :** la commande IA partage la clé `quote_review` avec la relecture. On peut la compter, car son identifiant d'appel finit par `:quote-command`. On ne peut pas lui fixer un quota propre.

## Évolution proposée

1. **Une clé dédiée**, `quote_command`, rattachée au droit `quote_review`. Aucun droit n'est ouvert ni retiré par sa création.
2. **Un quota mensuel par offre et par fonctionnalité**, dans `feature_entitlements.limits`, avec exception possible par entreprise. Trois états distincts : non configuré, limité à N, illimité explicite.
3. **Un contrôle dans la réservation existante**, sous le même verrou que le budget. Le refus précède l'appel : il ne coûte rien.
4. **Un comptage clair.** Une commande aboutie compte pour une. Un échec du fournisseur ne consomme pas le quota commercial, mais son coût réel reste compté dans le budget.
5. **Un message utilisateur** : nombre restant, date de remise à zéro, et devis toujours modifiable à la main.

Tant que rien n'est configuré, les plafonds actuels par offre continuent de s'appliquer. L'écran d'administration doit le dire.

## Tableau de bord proposé

| Indicateur | Calcul | Source |
| --- | --- | --- |
| Nombre de commandes | Appels aboutis, par mois | `ai_usage_events` |
| Modèle utilisé | Répartition par modèle | `ai_usage_events` |
| Tokens | Entrée, sortie, cache, raisonnement | `ai_usage_events` |
| Coût réel | Somme du coût réel. Les coûts encore estimés sont affichés à part. | `ai_usage_events` |
| Coût moyen par commande | Coût réel de tous les appels, échecs compris, divisé par les commandes abouties | `ai_usage_events` |
| Consommation par entreprise | Commandes et coût, comparés au quota | événements et abonnements |
| Plafond mensuel | Quota, consommé, réservé, restant | réservations et limites |
| Erreurs et tentatives échouées | Par statut et code d'erreur, avec leur coût | `ai_usage_events` |
| Refus avant appel | Par motif | **À enregistrer** : un refus ne crée aujourd'hui pas d'événement d'appel |
| Marge prévisionnelle par abonnement | Prix HT de l'offre, moins coût IA, paiement et hébergement | **Hypothèses à saisir** |

Les coûts IA sont en dollars. La marge demande un taux de change daté et saisi, pas un taux implicite.

## Méthode pour fixer les quotas

1. Mesurer un échantillon réel autorisé : commandes courtes et longues, petits et grands devis.
2. Retenir le coût du 95e centile, pas la moyenne.
3. Fixer la part maximale du prix de l'offre consacrée à l'IA.
4. En déduire le quota, puis faire valider chaque offre.

Les valeurs 20, 100 et 300 citées dans le cahier maître sont des hypothèses. Elles ne doivent pas être appliquées sans cette mesure.

## Décisions attendues

1. Accord sur la clé dédiée et le quota par fonctionnalité.
2. Budget maximal pour l'échantillon de mesure.
3. Part maximale de l'IA dans le prix de chaque offre.
