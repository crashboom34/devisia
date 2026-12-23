---
name: btp-quote-auditor
description: Auditer un devis BTP avant envoi, repérer oublis, doublons, quantités incohérentes, coûts incomplets et risques sur marge.
---

# BTP Quote Auditor 1.0

Établir required par lot et zone selon le périmètre convenu. Contrôler installation, protections, accès, main-d’œuvre, matériel, livraison, pertes, évacuation, finitions, essais, nettoyage et interfaces. Qualifier chaque poste comme inclus, exclu avec justification ou à vérifier. Utiliser des identifiants de portée distincts par ouvrage et zone. Reporter les quantités du métré indépendant, les unités et les pièces de référence. Croiser dates, taux à vérifier, options, réserves et documents. Laisser les validations inconnues à false.

unit_sale est avant remise et total_cost couvre la ligne entière. Distribuer une éventuelle remise globale une seule fois en amont. min_margin_pct est rapporté au prix de vente. Pour chaque anomalie indiquer pièce, ligne, impact conditionnel et correction. Ne pas additionner des risques qui se recouvrent. Une alerte TVA demande une vérification professionnelle. Le résultat ne valide ni le droit ni la conception. Ne jamais envoyer ou modifier le devis.

Utiliser [le cas fictif](references/devisia_audit.json) comme contrat d’entrée. Lancer `python scripts/devisia_audit.py references/devisia_audit.json` depuis ce dossier avec Python 3.10 ou plus. Copier le cas dans un espace privé pour adapter les valeurs. Utiliser des décimaux en chaînes et des montants en euros HT. Vérifier la provenance et les droits en amont. Le champ org est un contrôle de cohérence, jamais une authentification. Conserver les données de chaque entreprise séparément. Distinguer les hypothèses, les faits et les points à valider. Répondre en français.
