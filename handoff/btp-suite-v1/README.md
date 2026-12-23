# Devisia • Suite BTP 1.0

Exécuter `python -B verify.py` dans ce répertoire avec Python 3.10+ standard. Les 53 tests, cinq comparaisons CLI et sept contrôles croisés utilisent uniquement des exemples fictifs. Chaque dossier contient les instructions, une entrée JSON reproductible et le calcul de référence. Les tests ne valident pas un fonctionnement SaaS, un connecteur professionnel ou la conformité technique d’un ouvrage.

## Installation locale

Copier les trois nouveaux dossiers dans les skills du projet après contrôle des noms. Pour Estimator FR 2.0 et Observator 3.0, les fichiers de ce paquet couvrent les nouvelles fonctions. Conserver intégralement les bases Estimator FR 1.3 et Observator 2.1 ainsi que Connect 2.2. Ajouter les nouveaux scripts et exemples. Fusionner les instructions sous une seule en-tête YAML par skill. Ne jamais remplacer les installations existantes par ce sous-ensemble. Ne pas fusionner la branche de distribution dans le code applicatif.

## Contrat métier

1. Matériaux. Fournir des caractéristiques normalisées et une famille documentée. Évaluer une référence contre un groupe de candidats. Seule une validation humaine versionnée peut créer le lien. Les profils inclus sont des exemples à compléter selon la prescription.
2. Achats. Par article validé, comparer prix nets rendus à unité constante. Répartir les frais par colis. Ne pas compter une livraison une deuxième fois dans Estimator. Conserver les identifiants de pièces et rapprocher les lignes avant appel. Les alternatives doivent couvrir le même besoin complet sans recouvrement. Les litiges et gains potentiels ne constituent pas une économie acquise.
3. Chiffrage. Un appel par ouvrage et contexte. Stocker la version des sources. Séparer coût fixe et variable. Prix de vente calculé par coût divisé par (1 − taux de marque). Arrondir par excès au centime pour le seuil de vente. Simulation du mur limitée aux postes fournis.
4. Audit. La liste des obligations, les contrôles techniques, la TVA et les pièces sont fournis par le responsable du devis. Un avis favorable porte seulement sur ces contrôles. Les écarts ne sont pas cumulables par défaut.
5. Marge. Conserver un instantané indépendant à acceptation. Un engagement ouvert vaut la commande nette des annulations moins la part facturée correspondante. Le reste libre exclut les engagements et le réalisé. Un plafond de remise négatif indique un objectif déjà hors d’atteinte. Recalculer au centime avant décision.

## Limites d’intégration

Ces fonctions pures travaillent sur des données préqualifiées. Les champs org et approved ne prouvent aucun droit. Imposer les identités, habilitations, références, dates, exhaustivité, unicité des justificatifs et validations côté serveur. Les exemples utilisent des EUR HT, des dates ISO et des décimaux en chaînes ou entiers. Conserver les calculs décimaux, demi au supérieur pour les montants, sans arrondir les conversions intermédiaires. Porter les calculs en TypeScript avec tests de parité. Ne jamais exécuter un script fourni par le client. Aucune modification automatique, diffusion, décision fiscale ou substitution technique. Les données internes restent hors des exports client.
