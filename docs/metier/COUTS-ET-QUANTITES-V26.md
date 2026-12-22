# Coûts internes et quantités

Daté du 22 décembre 2026. Décision du propriétaire : les coûts variables suivent la quantité, un coût fixe ne la suit pas, un coût inconnu ne devient jamais zéro.

## Ce que le modèle sait distinguer

| Nature du coût | Aujourd'hui |
| --- | --- |
| Variable (par unité) | Oui. Le coût de la ligne suit la quantité à coût unitaire constant, à la main comme par IA. |
| Inconnu | Oui. La valeur est absente, et la marge devient « non calculable ». |
| Partiellement renseigné | Oui. Matériaux ou main-d'œuvre seuls : la ligne est « partielle » et n'entre pas dans une marge présentée comme fiable. |
| Zéro saisi | Oui. Zéro est une valeur. Elle est signalée « à vérifier » dans le budget d'un chantier. |
| Fixe (transport, installation, benne) | **Non** |
| Forfaitaire | **Non**, sauf par une ligne de quantité 1 |

**Limite :** sur une ligne qui mêle coût variable et coût fixe, la part fixe augmente avec la quantité. Le coût est alors surestimé et la marge sous-estimée quand la quantité monte, et l'inverse quand elle baisse.

**Contournement sans modification :** isoler le coût fixe sur sa propre ligne, au forfait, quantité 1.

## Évolution compatible proposée

À décider avant tout développement.

- Ajouter par ligne une part fixe facultative : `materials_fixed_cost` et `labor_fixed_cost`. Le total resterait `part fixe + coût unitaire × quantité`.
- **Champ absent = comportement actuel.** Aucun devis existant n'est réécrit et aucun total ne change.
- Ajouter les mêmes champs à la bibliothèque. Une fiche garderait un coût par unité et un coût par mise en œuvre.
- L'IA pourrait proposer la nature d'un coût, jamais la décider.
- Les nouveaux champs suivraient la règle de confidentialité : la liste des champs commerciaux les masque d'office.

Travail à prévoir : calcul partagé (`quote-line-costs.ts`), validation serveur, couverture des coûts en base, éditeur, bibliothèque et tests d'arrondi.

## Corrections de ce lot

| Avant | Après |
| --- | --- |
| La génération par IA écrivait 0 quand le modèle ne donnait pas de coût | Le modèle doit répondre « inconnu » et la valeur reste absente |
| À l'acceptation, un coût manquant comptait pour zéro dans le budget du chantier | Le budget porte sa couverture : complète, partielle ou inconnue. Une marge incomplète s'affiche « Non calculable ». |

Le budget enregistré n'est pas réécrit. Seule sa fiabilité est ajoutée (`20261222110000_job_budget_cost_coverage.sql`). La correction de l'IA n'agit qu'après une nouvelle publication de `generate-estimate`.

## Anciens devis

`scripts/quotes/diagnostic-couts-incomplets.sql` classe les devis sans rien modifier : transaction en lecture seule, sans titre, client ni montant dans le résultat.

| Classement | Sens |
| --- | --- |
| `complet` | Tous les coûts sont connus |
| `a_verifier` | Des lignes vendues ont un coût de 0 €. Avant cette version, ce zéro pouvait vouloir dire « inconnu ». |
| `partiel` | Au moins une ligne incomplète |
| `inconnu` | Aucun coût |

La colonne `budget_errone` signale un chantier dont la marge prévue compte des coûts manquants comme gratuits.

Le diagnostic a été joué sur des données synthétiques : huit devis classés comme prévu, avec le même résultat que la règle en base. **Il n'a pas été lancé sur les devis réels.** Le lancer demande un accord, puis la correction de chaque devis reste une décision de l'entreprise.
