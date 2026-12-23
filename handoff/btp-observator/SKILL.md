---
name: btp-observator
description: Relever les fichiers tarifaires avec Devisia Connect, suivre les variations des prix de matériaux BTP, comparer des fournisseurs et leurs offres HT rendues chantier, détecter les hausses et préparer les révisions de coûts matière pour Devisia ou BTP Estimator FR.
---

# BTP Observator 2.1 — Devisia Connect

Pour importer des prix nets depuis un dossier ou un flux HTTPS autorisé, suivre [Devisia Connect](references/connect.md). Conserver le statut à relire tant que les unités, les conditions, la date et le périmètre ne sont pas validés.

Donner en premier le fournisseur admissible le moins cher pour le besoin, le montant livré, le surplus et l'écart avec l'offre suivante. Signaler une égalité et les exclusions. Si la couverture est incomplète, dire ce qui manque avant de conseiller un achat. Ne jamais passer de commande.

## Six modules

- Connecteurs. Choisir une source autorisée, vérifier son périmètre et sa dernière réussite avant de qualifier un prix d’actuel.
- Import. Normaliser JSON, CSV ou XLSX. Les factures et PDF restent des pièces à relire.
- Historique. Comparer les relevés à conditions égales sur 7, 30, 90 et 365 jours. Citer les dates de référence.
- Comparaison. Classer au coût total livré en indiquant le surplus et les offres écartées.
- Panier. Comparer plusieurs affectations de lignes à des fournisseurs, port et franco compris.
- Marge. Mesurer le surcoût des achats restants et la variation de marge. Proposer une révision, jamais une écriture automatique.

## Collecte et validation

1. Définir entreprise, date de décision, chantier, date limite, quantité utile, unité, caractéristiques et conditions de paiement. Utiliser uniquement les sources permises. Distinguer tarif public, tarif négocié, offre ferme, facture et avoir. Pour les sources publiques, dater et citer le lien, l'agence et les conditions. Ne jamais envoyer de tarifs privés à un service externe.
2. Préparer une ligne par tarif avec référence de pièce et numéro de ligne. Conserver séparément le document original et la date d'observation. Relire les données extraites. Une offre non validée reste hors classement. Si une nouvelle grille invalide l'ancienne, clôturer sa validité dans la sélection de travail avec justification. Signaler les données récentes en attente de validation.
3. Vérifier les équivalences techniques avant toute conversion. Exemples : classe d'exposition et consistance du béton, résistance thermique à épaisseur donnée, nuance et diamètre des aciers, granulométrie des granulats. Un sac de 25 kg représente 25 unités en kg. Pour des tonnes vers m³, exiger une masse volumique documentée. Ne jamais assimiler des performances différentes.
4. Intégrer le port, les contributions non récupérables, la manutention et les majorations une seule fois. Présenter les consignes récupérables à part comme besoin de trésorerie. Recalculer les remises successives multiplicativement. Exclure les ristournes conditionnelles non acquises. Vérifier les paliers, le franco et la disponibilité pour le volume réel.
5. Pour les factures, rapprocher lignes, quantités, retours et avoirs avant de calculer le net par unité. Garder l'historique réalisé distinct des offres. Ne pas traiter une facture comme offre disponible.

## Exécution locale

Depuis le dossier du skill, utiliser Python 3.10+ sans dépendance. Exemple synthétique :

    python scripts/observe.py references/demo.json
    python -m unittest discover -s scripts

Copier le format du fichier de démonstration dans un emplacement privé. Voir [contrat et transfert](references/devisia.md). Un calcul correspond à un matériau, un site et un besoin. Le comparateur fonctionne hors ligne. Pour la synchronisation, les paniers et les marges, consulter [le guide V2](references/v2.md). Ne jamais exécuter un connecteur externe sans autorisation et configuration fournisseur vérifiée.

## Suivi et décision

À chaque relevé, ajouter les observations datées sans réécrire les anciennes. Comparer à besoin constant. Rapporter date, fournisseur, ancien et nouveau coût livré, écart en euros et pourcentage, source et conséquence sur achats ouverts. Distinguer hausse matière, transport, remise et effet de conditionnement. Une variation sur deux relevés ne prouve pas une tendance générale. Ne présenter que les nouvelles alertes depuis le dernier relevé communiqué.

Sur un panier multi-lignes, redemander les conditions au niveau de la commande et vérifier le port et le franco avant de sommer. Utiliser basket pour les paniers dans les limites du guide V2. Présenter les économies par rapport à une offre disponible comparable. Pour une révision, chiffrer l'effet sur la marge à prix de vente constant. Proposer une validation humaine avant tout changement. Ne jamais actualiser un devis accepté.
