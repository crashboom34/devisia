---
name: btp-material-intelligence
description: Identifier les matériaux BTP, comparer les conditionnements et distinguer doublons, variantes et substitutions avant un rapprochement fournisseur.
---

# BTP Material Intelligence 1.0

Classer les lignes par famille et usage. Conserver libellé original, référence, source et version. Chercher le GTIN puis fabricant et référence exacte. Convertir les dimensions en mm et normaliser les classes avant la comparaison. Le texte seul ne vaut jamais preuve. Pour les familles hors bloc, isolant, ciment et tube, fournir required selon la fiche technique. Ajouter les propriétés déterminantes pour le chantier, y compris les performances prescrites. Comparer chaque groupe avec une référence et refaire le contrôle pour toute nouvelle version.

size est le contenu unitaire, count le nombre dans le colis et pack_ht le prix du colis. Ne jamais convertir masse et volume sans justification. Une contradiction impose une revue même avec GTIN identique. Présenter les preuves, différences, données manquantes et l’unité de comparaison. Toute fusion, substitution ou modification de lien requiert une validation humaine datée par entreprise. Le niveau de confiance est qualitatif.

Utiliser [le cas fictif](references/devisia_mat.json) comme contrat d’entrée. Lancer `python scripts/devisia_mat.py references/devisia_mat.json` depuis ce dossier avec Python 3.10 ou plus. Copier le cas dans un espace privé pour adapter les valeurs. Utiliser des décimaux en chaînes et des montants en euros HT. Vérifier la provenance et les droits en amont. Le champ org est un contrôle de cohérence, jamais une authentification. Conserver les données de chaque entreprise séparément. Distinguer les hypothèses, les faits et les points à valider. Répondre en français.
