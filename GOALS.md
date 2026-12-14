# Première mission persistante · V1.3.8

## V2.0 · De la commande au coût du chantier

Sur Maison des pins, partir du devis accepté et du budget initial, préparer une intervention de deux personnes, pointer le travail hors connexion et corriger une durée. Expliquer le coût direct des points posés et le stock restant après retour. Relier la contribution de chaque tâche au résultat du chantier, à condition d’avoir toutes les pièces. Terminer par le rejeu privé d’un message de clôture fictif pour Central BTP. Aucune facturation client, écriture sur un chantier réel ou communication externe.

## V1.8 · Réutiliser un ouvrage sans perdre ses hypothèses

À partir du poste EL-01 du chantier témoin, rendre visibles le temps de pose, les fournitures et le prix de vente d’une unité. Permettre à une personne habilitée de copier le modèle, d’en réviser les paramètres pour son entreprise, puis de choisir la version destinée à un brouillon d’étude. Chaque décision est explicite et vérifiable. Les devis antérieurs et le modèle commun restent inchangés.

## V1.7 · Comparer les pièces fournisseurs d’un chantier · 14 décembre 2026

À partir du poste EL-01 du devis accepté, présenter le coût livré pour 21 appareillages, reconnaître un article incompatible et tracer une facture partielle et un avoir. N’inscrire un prix daté qu’après validation explicite du responsable habilité. Aucun achat, paiement, engagement ou mouvement de stock réel. Étude synthétique sur la seule branche `codex/v17-fournisseurs`.

## V1.6 · Étude TCE privée

Sur la branche `codex/v16-chiffrage-tce`, rapprocher le relevé BIM et un devis accepté, sans modifier ce dernier. Retrouver 69,12 m² de film, 14,3432 m² de doublage, 80,4232 m² de peinture et 21 points manuels. Les colis s’arrondissent à l’achat. Les heures dépendent de la pose. Accepter le lot après contre-calcul, contrôle des droits et révisions, vérification de l’export historique, parcours mobile, installation propre et CI sur la tête publiée. [Protocole](docs/operations/DEVISIA_V16_TCE.md).

## V1.5 · Reconstruction BIM · 14 décembre 2026

Construire sur la branche `codex/v15-bim` une étude locale du chantier synthétique Maison des pins. Lien avec Plans, pièce et page vérifiables, contrôle d’échelle indépendant, cotes rectifiées et historisées, inspection d’une ouverture dans son mur. Refuser toute quantité dès qu’une ambiguïté subsiste. Distinguer une projection Vision, une mesure et une hypothèse d’épaisseur. Tester le moteur avec des cas non rectangulaires et plusieurs niveaux. Étudier l’échange d’un sous-ensemble IFC avec un lecteur indépendant, sans exposer de service d’import ou d’export.

Le jalon technique se juge sur des oracles géométriques indépendants, des essais PostgreSQL 17 et des parcours de chantier synthétiques. Le passage sur Worker, l’ouverture commerciale, le traitement de plans réels et l’écriture dans un devis restent hors de ce jalon. Les états des versions précédentes ci-dessous sont historiques.

## Suite du 14 décembre 2026

Conserver le tableau de bord qualifié. Séparer la création manuelle d’un chantier du quota de devis IA. Démontrer les décisions du lecteur IA et de la console d’administration sur l’isolat. Préparer les trois droits du seul pilote, l’archivage réversible de six références et le démarrage Windows sans les activer en production. Protéger les quatre droits déjà permanents, les tarifs, les clés historiques et les réservations en attente. Préparer une restauration de la production à 64 versions avant toute décision de livraison. Vision reste un chantier distinct sur #38, exclusivement synthétique.

Objectif du 13 décembre 2026 — qualifier sur l’isolat une évolution de la V1.3.7 qui raccourcit les tâches de l’artisan et sécurise l’exploitation. Le [cahier maître](docs/product/DEVISIA_CAHIER_DES_CHARGES_MAITRE.md) demeure la référence métier. [Plan](PLANS.md) · [Preuves](PROGRESS.md) · [Décisions](DECISIONS.md) · [Reprise](HANDOFF.md).

## Critères de sortie

- **0 · Référence.** Rattacher la version servie à son arbre Git, ses migrations et sa CI. Simuler les intégrations #34 puis #36, vérifier les déclencheurs et empêcher une publication automatique. Vérifier la copie locale chiffrée, les preuves de restauration et les réservations anciennes sans lever une incertitude par défaut.
- **1 · Parcours.** Depuis le tableau de bord, créer ou reprendre un devis et ouvrir les tâches chantier. Rechercher, filtrer, épingler, personnaliser. Distinguer les statuts, montants acceptés, facturation et paiements. Retrouver les commandes commerciales et IA par espace, sur ordinateur, tablette et mobile. Prouver les états vides, chargement, erreur, refus et la compatibilité des URL. Captures comparables et parcours Playwright.
- **2 · IA.** Identifier Luna, Terra et Sol par offre. Inventorier les références des six anciens modèles. Préparer l’archivage réversible et son verrou de synchronisation. Conserver historiques, plafonds, réservations, politiques et fournisseurs. Vérifier les droits du rapprochement sur données synthétiques.
- **3 · Scanner.** Qualifier sur l’isolat le démarrage, la supervision, la mise à jour des signatures avec arrêt propre, la reprise, l’alerte et l’état visible. Un incident ne doit jamais valider un document. Aucune installation permanente.
- **Livraison.** Revue indépendante, contrôles locaux, CI exacte, artefact et navigateur sur la qualification, mesures CPU par route, repli documenté. Un résultat manquant reste ouvert.
- **Suite.** Planifier V1.5 à V2.0. Préparer V1.4 sur branche distincte, uniquement avec données et fournisseur synthétiques, sans accès commercial ni sortie distante.

Budget additionnel nul. Garder hors de cette mission toute fusion dans main, écriture de production, transmission de données métier, modification des droits réels, factorisation de la récupération privée, action Stripe, fournisseur IA réel, phase financière 2 et remise en service de llm-proxy.

## Vision V1.4 · Étude intégrée au chantier

Permettre à l’artisan de choisir deux pièces synthétiques validées, de comparer une finition et de retrouver ses variantes privées depuis le dossier chantier. Un changement de droit ou de statut des pièces doit retirer l’accès côté serveur. Les deux centres lisent les compteurs d’exercice en accès réservé. Aucun rendu fournisseur, appel IA ou traitement de plan professionnel. Les [critères et la recette](docs/operations/DEVISIA_V14_VISION.md) complètent ceux de l’atelier.

### Archive du prototype initial · Objectif distinct de la branche V1.4

Permettre à un artisan de comparer des finitions depuis trois pièces fictives, sans compte ni communication extérieure. Livrer un HTML autonome sur `codex/v14-vision`, deux vues cohérentes, la provenance des variantes, un contrôle de plafond local et un aperçu fermé dans chaque centre. Exiger une recette navigateur hors ligne, l’épreuve des refus PostgreSQL, une revue indépendante et la CI du SHA exact. [Périmètre et critères](docs/operations/DEVISIA_V14_VISION.md). Les critères ci-dessous concernent la base V1.3.8.

## Mission de référence
