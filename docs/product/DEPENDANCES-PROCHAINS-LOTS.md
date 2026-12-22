# Dépendances et ordre des prochains lots

Daté du 22 décembre 2026. Proposition à arbitrer. Aucun de ces développements n'est commencé. Références : cahier des charges maître (partie I, § 8) et priorités d'`AGENTS.md`.

## Dépendances

| Lot | A besoin de | Alimente |
| --- | --- | --- |
| Tâches issues du devis accepté | Devis accepté figé, coûts et couverture | Planning, pointage, rentabilité par tâche |
| Pointage | Tâches, affectations, coût horaire daté | Rentabilité réelle, rendements |
| Factures fournisseurs | Fournisseurs, articles, chantiers | Prix d'achat, coûts réels |
| Historique des prix d'achat | Factures validées, articles rapprochés | Estimation TCE, prévision d'achats |
| Rentabilité réelle | Budget fiable, pointage, achats | Prévisionnel comparé au réalisé |
| Prévisionnel comparé au réalisé | Rentabilité réelle, coûts couverts | Alertes, apprentissage |
| Estimation TCE | Bibliothèque, prix d'achat, rendements validés | Génération automatique |
| Génération automatique de devis | Estimation TCE, quotas IA | Nouveaux devis |

## Ordre recommandé

1. **Mettre en service la consolidation** : qualification privée, puis production.
2. **Corriger la TVA après remise** dans le PDF, après validation comptable. Elle conditionne l'ouverture commerciale.
3. **Quotas et suivi des commandes IA.** Ils conditionnent aussi l'ouverture.
4. **Tâches issues des devis acceptés** (priorité 11).
5. **Pointage mobile** avec coût horaire figé à la date (12).
6. **Factures fournisseurs** (7), puis **historique des prix d'achat** (8).
7. **Rentabilité réelle** par tâche et chantier (13), puis **comparaison et alertes** (14).
8. **Estimation TCE** alimentée par les données de l'entreprise, puis **génération automatique** (15).

Planning (9) et prévision d'achats (10) s'insèrent après les étapes 5 et 6.

## Pourquoi cet ordre

- Le cahier place tâches, pointage et rentabilité avant les factures. `AGENTS.md` numérote les factures plus tôt. **L'ordre du cahier est retenu** : le pointage et les tâches réutilisent directement les devis consolidés.
- Factures et prix d'achat ne dépendent pas des tâches. Le propriétaire peut les avancer si l'estimation TCE devient prioritaire.
- L'estimation TCE vient en dernier. Sans prix d'achat ni rendements réels, elle ne produirait que des ratios.

## Travaux existants à arbitrer

| PR | Contenu | Proposition |
| --- | --- | --- |
| #41 | Offres, factures et avoirs fournisseurs | Relire comme référence, reprendre sur la nouvelle base |
| #43 | Bibliothèque versionnée | Voir la [comparaison](../metier/BIBLIOTHEQUE-PR43-PR51.md) |
| #44 | Planning, pointage hors ligne, stocks, avenants, clôture | Découper. Commencer par les tâches, puis le pointage. |

Point commun à concevoir d'abord : une table d'**articles** de l'entreprise. Factures, prix d'achat, stocks et bibliothèque doivent y renvoyer, avec un rapprochement validé par une personne. Sinon une même dépense sera comptée deux fois.
