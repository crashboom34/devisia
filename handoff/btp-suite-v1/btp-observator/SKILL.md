---
name: btp-observator
description: Détecter les hausses masquées, rapprocher tarifs, offres, commandes, livraisons, factures et avoirs et préparer la négociation fournisseur.
---

# BTP Observator 3.0

Utiliser les sources déjà autorisées et validées dans Achats. Comparer une seule série chronologique par entreprise, agence, fournisseur, article canonique et unité. Saisir prix brut, remise, frais de port répartis et éco-participation par colis, sans doubler une remise nette. Justifier chaque ventilation. Signaler les variations de contenu, de prix unitaire rendu et de conditions. Comparer plusieurs fenêtres en relançant sur les périodes souhaitées.

purchases contient les lignes rapprochées par justificatifs, avec prix unitaires comparables et avoir affecté à la différence de prix. Séparer litiges de quantité et de prix. Relire le brouillon d’avoir et joindre les pièces avant toute démarche. alternatives compare les totaux livrés sur le même besoin et délai, après contrôle disponibilité et équivalence. Grouper par need unique sans chevauchement. Présenter tendance, volumes, fournisseur cible, prix à négocier et économie potentielle distincte des avoirs et des gains effectivement constatés. Aucun achat ou envoi automatique.

Utiliser [le cas fictif](references/devisia_obs.json) comme contrat d’entrée. Lancer `python scripts/devisia_obs.py references/devisia_obs.json` depuis ce dossier avec Python 3.10 ou plus. Copier le cas dans un espace privé pour adapter les valeurs. Utiliser des décimaux en chaînes et des montants en euros HT. Vérifier la provenance et les droits en amont. Le champ org est un contrôle de cohérence, jamais une authentification. Conserver les données de chaque entreprise séparément. Distinguer les hypothèses, les faits et les points à valider. Répondre en français.
