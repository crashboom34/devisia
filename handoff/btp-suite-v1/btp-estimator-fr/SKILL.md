---
name: btp-estimator-fr
description: Chiffrer les ouvrages TCE, simuler rendements, coûts des engins, délais et scénarios de marge sur vente.
---

# BTP Estimator FR 2.0

Décomposer chaque ouvrage par lot, avec quantité, unité, source versionnée, perte et conditionnement. Séparer charges fixes par ouvrage et coefficients variables par unité. Inclure consommables, personnel chargé, sous-traitance, engins, logistique et frais indirects selon le périmètre déclaré. Un coût manquant interdit le calcul complet. Identifier explicitement toute estimation partielle. Pour un chantier multi-ouvrages exécuter par ouvrage puis consolider les charges communes une seule fois.

unit_cost est par unité de base. pack arrondit les achats si round_pack est vrai. Comparer le coût économique de possession à la location tout compris pour la même durée et le même opérateur. Reporter une seule solution dans lines. history utilise uniquement les réalisations approuvées de même entreprise, contexte, unité et ouvrage. Signaler taille et dispersion avant toute proposition de rendement. Ne jamais modifier automatiquement le catalogue. targets représente des taux de marque sur vente HT. Présenter les trois prix, le seuil de couverture et les chocs combinés hors double compte. Le mur de démonstration exclut fondations et étude technique.

Utiliser [le cas fictif](references/devisia_est.json) comme contrat d’entrée. Lancer `python scripts/devisia_est.py references/devisia_est.json` depuis ce dossier avec Python 3.10 ou plus. Copier le cas dans un espace privé pour adapter les valeurs. Utiliser des décimaux en chaînes et des montants en euros HT. Vérifier la provenance et les droits en amont. Le champ org est un contrôle de cohérence, jamais une authentification. Conserver les données de chaque entreprise séparément. Distinguer les hypothèses, les faits et les points à valider. Répondre en français.
