# V2.1 · « Modifier avec l'IA » sur un devis brouillon

Priorité 1 de la feuille de route (AGENTS.md) et cahier maître, partie I § 3. Ce lot couvre la commande texte et la dictée vocale existante. Il ne comprend ni migration ni quota dédié.

## Parcours

1. Sur un devis **brouillon**, un administrateur de l'entreprise ouvre « Modifier avec l'IA ». L'entrée n'apparaît qu'avec ce rôle, le droit commercial `quote_review`, et une réponse favorable de la fonction publiée (`GET`, sans appel au modèle). Fonction absente, ancienne ou fermée : l'entrée reste masquée.
2. Il écrit ou dicte une instruction, éventuellement multi-opérations. Exemple : « Ajoute 25 m² de peinture à 32 € HT, retire la fourniture du carrelage, augmente la pose de 8 % et applique 5 % de remise ».
3. Un seul appel IA est fait par validation de la commande, jamais à la frappe.
4. L'écran affiche les opérations proposées, une par une, chacune décochable. Il montre l'avant/après de chaque ligne, les totaux HT, TVA et TTC avant/après et la remise. Il affiche aussi les questions de l'IA et les opérations refusées par la validation, avec leur motif.
5. Quand l'IA n'a ni prix ni taux de TVA pour une ligne ajoutée, elle ne les invente pas. La ligne reste « à compléter » et ne peut pas être appliquée tant que l'utilisateur n'a pas saisi la valeur.
6. « Appliquer au brouillon » place les modifications dans l'éditeur manuel existant. L'enregistrement reste celui de l'édition manuelle : un seul `update` atomique, filtré sur `quote_status = 'draft'` et sur `revision`. Un conflit entre onglets est donc refusé avec « Ce devis a changé… ».

## Contrat technique

| Exigence (cahier § 3) | Réalisation |
| --- | --- |
| 1. Contexte minimal | `buildQuoteCommandContext` n'envoie que des références stables (`C1`, `L1.2`), les noms de catégories, poste, description tronquée, quantité, unité, prix unitaire HT, TVA et remise. **Jamais** les coûts internes (`materials_cost`, `labor_cost`, `cost_price`), le client, les adresses ni les conditions. |
| 2. Opérations typées, aucune écriture | `add_line`, `remove_line`, `update_line`, `adjust_price` (pourcentage), `move_line`, `set_discount`. La fonction Edge n'écrit rien en base, hors réservation et journal du budget IA. |
| 3. Schéma strict, anti-injection | Réponse au format JSON schema strict, puis `parseQuoteCommandResponse` côté serveur. Il contrôle les types, les bornes, les références existantes, les conflits (une ligne retirée ne peut pas être aussi modifiée), le nombre d'opérations (25 au plus), la longueur des textes et les caractères de contrôle. La commande et le contenu du devis sont transmis comme données, jamais comme consignes. Droits : membre administrateur de l'entreprise (même règle que la RLS `Admins edit draft quotes`), devis `quote`, statut `draft`, révision identique. |
| 4. Ambiguïtés | `clarifications` affichées. Prix ou TVA manquants sur un ajout : valeurs « à compléter », bloquantes. |
| 5. Aperçu puis enregistrement confirmé | Aperçu client calculé par `recalculateManualEstimate`. Enregistrement par le chemin manuel existant, après confirmation explicite. |
| 6. Coûts internes et devis acceptés | Les `cost_line_key` des lignes existantes sont conservés, et leurs coûts aussi tant que la quantité ne change pas. Un changement de quantité recalcule les coûts connus à coût unitaire constant, comme dans l'éditeur manuel (consolidation V2.6), et la ligne est signalée « à revoir ». Un coût inconnu reste inconnu. Les devis non brouillons sont refusés (409). |
| 7. Aucun total par le LLM | Le schéma de réponse n'a aucun champ de montant total. Les montants sont recalculés par `lib/pricing/engine`. |
| 8. Voix | `VoiceRecorder` existant, avec saisie texte de secours. Recette physique mobile : à faire par le propriétaire. |

## Coûts IA et quotas

- **Route.** Tâche `quote_review` et `featureKey` `quote_review`, comme l'affinage : droit commercial, plafond par requête et réservation budgétaire du Centre IA, sans nouvelle règle en base. Complexité 1, donc modèle économique selon les politiques actuelles. Plafond de sortie : 1 500 jetons. Une seule tentative applicative ; le repli entre modèles reste celui de la passerelle. Consignes propres versionnées dans le code (`QUOTE_COMMAND_PROMPT_VERSION`, `quote-command-v1`) : le modèle `quote-review` en base interdit de proposer un prix ou de modifier un montant, il n'est donc pas réutilisé. Rendre ces consignes administrables demandera une ligne `prompt_templates` dédiée, donc une migration.
- **Journal.** Jetons, modèle et coût sont journalisés par la passerelle existante.
- **Quotas.** Voir la [proposition](QUOTAS-COMMANDES-IA.md). Hypothèses du cahier : Starter 20, Business 100, Pro 300 modifications par mois. Ils demandent une clé de fonctionnalité dédiée, avec ses droits et un compteur, donc une migration. Ce point est reporté à un lot distinct soumis à accord. En attendant, les plafonds budgétaires existants s'appliquent.

## Hors périmètre

Duplication, bibliothèque, marge temps réel et radar : lots suivants de la V2.1. Sont aussi hors périmètre : la modification des conditions commerciales et du client par l'IA, ainsi que les devis envoyés ou acceptés (avenants).

## Vérifications

- Vitest : module pur (contexte, validation, injection, application, valeurs à compléter) et logique de la fonction Edge avec dépendances simulées (droits, statut, révision, réponse invalide, absence d'écriture).
- TypeScript, ESLint et build.
- Navigateur : parcours sur données synthétiques, sans appel fournisseur. La réponse IA est simulée.

**Production :** rien n'est déployé. Pour publier la fonction `edit-estimate-command` puis le Worker, il faut l'accord explicite du propriétaire.
