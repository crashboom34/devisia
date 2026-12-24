---
name: btp-profit-pilot
description: Projeter le coût à terminaison et la marge chantier, expliquer les dérives et simuler remises, économies et contre-offres.
---

# BTP Profit Pilot 1.0

Partir du devis accepté figé et des avenants signés. Ventiler chaque dépense dans une seule tâche. Rapprocher factures nettes et engagements par ligne de commande avant agrégation. actual inclut billed_on_order. ordered est le montant brut engagé hors annulations. uncommitted exclut tout ce qui est payé, constaté ou engagé. risk couvre uniquement des aléas supplémentaires. Réconcilier la somme des budgets avec le budget initial et refuser les trous de couverture.

Présenter la marge initiale, la prévision, le scénario défavorable et les tâches en dérive. Le seuil est une part de la vente HT. Une remise maximale négative signale une hausse nécessaire. Les économies simulées ne peuvent porter que sur le reste libre. Ne jamais déduire une piste non obtenue du scénario de référence. Comparer remise seule, achat optimisé et contre-offre. Indiquer les actions et leur responsable. Ne rien écrire sur les devis acceptés.

Utiliser [le cas fictif](references/devisia_profit.json) comme contrat d’entrée. Lancer `python scripts/devisia_profit.py references/devisia_profit.json` depuis ce dossier avec Python 3.10 ou plus. Copier le cas dans un espace privé pour adapter les valeurs. Utiliser des décimaux en chaînes et des montants en euros HT. Vérifier la provenance et les droits en amont. Le champ org est un contrôle de cohérence, jamais une authentification. Conserver les données de chaque entreprise séparément. Distinguer les hypothèses, les faits et les points à valider. Répondre en français.
