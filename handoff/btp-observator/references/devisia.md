# Contrat de calcul et intégration Devisia

## Données

Le fichier demo.json est fictif. Dates ISO, nombres décimaux positifs ou nuls à six décimales au plus. Utiliser des chaînes pour les prix. Un champ financier absent bloque le calcul. Zéro signifie confirmé sans frais.

- request fixe org (entreprise), site, spec (référence technique validée), unit, terms (conditions homogènes), quantity (besoin positif), as_of (date de commande), needed_by (échéance), alert_pct (seuil absolu, 5 % par défaut).
- records reprend ces cinq identifiants de périmètre. supplier identifie fournisseur et agence, source identifie de façon unique pièce et ligne, date indique la date d'effet connue à la décision. Une seule observation comparable par fournisseur et jour. approved et available exigent une confirmation booléenne. currency EUR, basis HT.
- pack est le contenu positif en unités de base, pack_price le HT brut par colis, discount_pct la remise effective, minimum le minimum en unités de base, freight et fees les montants HT pour toute la livraison au volume demandé. valid_until est inclusif à la commande, delivery la date de livraison promise. Recalculer les frais et les paliers si le besoin change. Utiliser uniquement des offres dont le prix s'applique à ce volume.
- Le nombre de colis est le plafond du maximum entre besoin et minimum divisé par le contenu. Arrondi commercial au centime sur la ligne nette, le port et les frais séparés. Le coût utile inclut tout le surplus. Le coût par unité achetée se calcule sur purchased, différent du coût par unité utile.
- ranking retient le dernier tarif validé comparable par agence, sans revenir à un tarif expiré si le dernier est indisponible. gap_ht mesure le surcoût face au premier. history conserve les observations comparables même échues. alerts compare les observations successives au même besoin, hors données futures. Les dates absentes ne sont pas interpolées. Les offres non comparables figurent dans excluded. Les versions antérieures sont dans history.
- Exemple des 21 interrupteurs : 3 boîtes à 38 donnent 114,00 HT, contre 21 unités à 5,04 plus 4,92 de port, soit 110,76 HT. Les prix de cette démonstration ont été construits pour tester un écart de 3,24. La référence en saillie est exclue.

## Travail proposé à Claude Code

1. Lire AGENTS.md et HANDOFF.md sur la branche cible. Examiner la PR #41 (codex/v17-fournisseurs, a5d0b76) pour supplier_analysis, les pièces, rapprochements et avoirs. Comparer à la consolidation #55 et à la bibliothèque #51. Vérifier les schémas présents avant toute proposition de migration. Ne pas fusionner automatiquement les branches.
2. Reproduire le contrat en TypeScript avec décimales exactes côté serveur et tests de parité Python. Isoler les données par organisation issue de la session, habilitation achats, RLS et RPC. Une valeur org dans un JSON ne constitue jamais une autorisation. Tester deux entreprises, révocation, accès direct et export. Aucune diffusion des prix privés au client ou au modèle IA.
3. Stocker les versions de tarifs, sources et observations séparément. Prévoir un identifiant idempotent par organisation, document, ligne et révision. Proposer un historique filtrable par référence, agence, période et chantier. Conserver les conditions historiques et empêcher la répétition des alertes.
4. Présenter à BTP Estimator FR une proposition privée comprenant matériau, unité, quantité, coût rendu, conditionnement, date, validité, source et version. Distinguer composant matière et ouvrage complet. Ne jamais remplacer automatiquement prix de vente, TVA ou coût matière global. Imputer le transport une seule fois. Validation nominative avant nouvelle version, historique figé.
5. Tester en local sur données synthétiques, sans réseau ni activation commerciale. Aucune synchronisation, surveillance planifiée ou intégration applicative n'est installée par ce dossier.
