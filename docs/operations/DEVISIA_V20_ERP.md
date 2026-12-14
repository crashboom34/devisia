# V2.0 · Suivre le coût d’un chantier et préparer une clôture pour Central BTP

Cette version est une étude de développement en boucle locale. « Maison des pins » et ses deux équipiers sont fictifs. L’onglet **Informations → Suivi d’exécution** présente le planning, les temps de pose, le dépôt, le rapprochement des pièces, le bilan et le journal. Aucune commande ne part chez un fournisseur. La simulation de clôture ne contacte aucun service Central BTP.

## Recette sur le dossier témoin

1. **Bilan.** Retrouver le devis accepté DEV-TCE-001 v1 à 8 397 € HT. Deux tâches sont terminées. Le budget des trois tâches est de 1 074,36 €. Consulter les pièces dans « Retrouver les pièces et les heures ». Le prix de vente du film sous dalle est artificiel et demande une vérification.
2. **Équipe.** Choisir le 11 décembre 2026 à 8 h et réserver quatre heures pour deux équipiers et une perceuse. Approuver l’avenant AV-01. Il ajoute deux points à poser, 50 € de vente et 33,60 € de budget, dont 30 minutes prévues. Le devis accepté conserve ses 21 points.
3. **Téléphone.** Avec l’étude ouverte et la pose planifiée, couper le réseau. Garder 195 minutes pour A dans l’onglet. À la reconnexion, vérifier la durée et confirmer l’envoi. Corriger à 180 minutes pour pause non déduite, puis enregistrer 180 minutes pour B. Le premier pointage et sa correction restent au journal. Le bilan ne compte que 360 minutes. Le taux de A est celui du jour travaillé, soit 46 €/h le 11 et 48 €/h le 14. B reste à 42 €/h.
4. **Dépôt.** Commander et réceptionner trois boîtes de dix. Réserver puis sortir 25 mécanismes. Rendre les deux excédentaires. Compter les sept unités au dépôt. Un écart bloque la validation. En cas de nouveau mouvement du chantier, recompter.
5. **Clôture.** Contrôler FA-01 et BT-01 séparément. La première pièce valide le prix de réception. La seconde confirme les fixations et le petit outillage. Elle fige les quantités et l’avenant. Relire le bilan puis confirmer la fin de la pose. Vérifier la contribution directe et les écarts par tâche.
6. **Simulation.** Déplier « Voir le message exact » et vérifier les trois lignes. Donner un accord explicite pour cette seule simulation. Rejouer le même message et vérifier qu’aucune nouvelle opération n’apparaît. Recharger le dossier sur un second écran.
7. **Journal.** Retrouver les 15 opérations dont la clôture en position 14 et la simulation en position 15. Sur la page précédente, vérifier les deux durées successives de A et le motif. Contrôler que le second dossier de même numéro de devis n’a reçu aucune écriture.

### Lecture des montants

| Tâche | Vente HT | Budget révisé | Coût direct | Écart de coût | Contribution directe |
|---|---:|---:|---:|---:|---:|
| Film sous dalle | 6 912,00 € | 236,16 € | 241,20 € | +5,04 € | 6 670,80 € |
| Doublage sud | 960,00 € | 485,40 € | 527,40 € | +42,00 € | 432,60 € |
| Appareillages | 575,00 € | 386,40 € | 380,38 € | −6,02 € | 194,62 € |
| **Ensemble** | **8 447,00 €** | **1 107,96 €** | **1 148,98 €** | **+41,02 €** | **7 298,02 €** |

La vente suit les quantités contractuelles, dont les 16 m² de doublage. Le relevé BIM de 14,3432 m² est distinct. La contribution directe correspond à la vente diminuée des coûts directs. Les frais généraux, les impôts et les autres postes du résultat net restent hors calcul.

Pour la pose électrique, les 30 mécanismes reçus coûtent 136,80 €. Les 23 consommés coûtent 104,88 € au chantier et les sept autres représentent 31,92 € au dépôt. Les fixations valent 5,52 €, l’outillage 5,98 € et les six heures cumulées 264 €. Ces quatre montants donnent 380,38 €. La commande et les réservations n’ajoutent aucun coût de consommation. Le retour interne ne génère aucun avoir. La cadence de référence vient de l’ouvrage commun EL-01 v1. Aucune révision du brouillon V1.8 ne change le devis accepté.

## Droits et arrêt

Le profil `candidate_erp_site_v2_0` prolonge le profil V1.8 par la version `20261214170000` et comporte 77 versions. La [migration](../../supabase/migrations/20261214170000_erp_site.sql) laisse `erp_site` et `central_btp_simulation` fermées sur les trois offres, ainsi que les sept interrupteurs de `private.erp_settings`. Elle ne crée aucun dossier métier. Seule la [fixture](../../supabase/tests/erp-fixture.sql) prépare deux dossiers et ouvre temporairement les fonctions dans l’entreprise synthétique.

Les deux RPC `get_erp_workspace` et `record_erp_event` demandent une session authentifiée, un rôle propriétaire ou administrateur dans l’entreprise du projet et le cumul des droits `erp_site`, `job_management`, `team_management`, `time_tracking` et `purchase_tracking`. Le simulateur demande aussi `central_btp_simulation`. Les quatre tables privées sont sous RLS, sans accès direct des rôles applicatifs. Le contrôle vérifie les identifiants, les lignes, la version, l’acceptation, l’empreinte des sources et les pièces de coût. Un changement de source invalide l’étude.

Le journal ajoute un événement par décision. La clé de requête est unique par entreprise. Un rejeu exige le même auteur, la même demande et des droits toujours valables. La reprise relit le reçu et la décision. Les réservations et les créneaux partagés sont contrôlés sous verrou. Le cumul net sorti et réservé sur un chantier ne peut dépasser les 30 unités du bon témoin. Une unité rendue peut être réutilisée. Le serveur recoupe le temps avec les pointages publics et les autres dossiers du banc. Le garde-fou de 1 440 minutes par jour vérifie la cohérence du calendrier. Les pointages publics restent prioritaires et une dérive ferme l’étude.

En cas d’incident, suspendre la famille concernée parmi planification, temps, stock, clôture ou simulation. Vérifier le refus d’une nouvelle action et la conservation du journal. Pour un repli général, suspendre les écritures, contrôler la consultation, puis fermer la lecture et les deux capacités. Couper le drapeau client et revenir au front V1.8. Préserver les pièces, les décisions et les identifiants sans réécriture rétroactive.

## Perte de réseau et confidentialité

L’onglet ouvert peut garder une seule durée pour un équipier encore sans pointage, pendant 15 minutes après la coupure. Seuls le code de l’équipier, les minutes et le contexte technique de reprise sont nécessaires. Aucune file persistante, aucun tarif dans le brouillon, aucun envoi automatique. Fermer ou recharger la page perd cette saisie. À la reconnexion, contrôler la session, le projet, l’entreprise, la date, l’empreinte et la révision. Si le dossier a changé, consulter le journal avant de ressaisir. Un retrait de droit invalide la reprise, y compris à la coupure suivante. Le mode hors connexion ne permet pas de corriger un pointage existant.

## Contrat local proposé

Le [simulateur](../../lib/erp/central.ts) prépare `devisia.central.local/1` avec le type `site.closed`, la révision de clôture, un identifiant déterministe et trois lignes contenant uniquement code, quantité décimale et unité. La clé est le SHA-256 UTF-8 de `devisia-central-test-v1|<projet>|<révision de clôture>`. Cette empreinte sert à la déduplication et reste corrélable entre simulations du même dossier. Le serveur la recalcule et journalise l’accord local. Le message exclut les contacts, identifiants bruts de personnes et d’entreprises, adresses, documents, salaires et résultats. Le contrat proposé n’est validé par aucun système extérieur.

## Reproduire et décider de la suite

Le [workflow de qualification](../../.github/workflows/qualification.yml) fait foi pour l’ordre des dépendances. Dans une instance jetable PostgreSQL 17 sur 127.0.0.1, préparer les profils de test successifs jusqu’à la bibliothèque. Exécuter [erp-rehearse.py](../../supabase/tests/erp-rehearse.py) sur de nouvelles copies nommées, avec un répertoire de preuves absolu inédit hors dépôt. Les essais incluent [installation fermée](../../supabase/tests/erp-closed.sql), [permissions et mouvements](../../supabase/tests/erp-workspace.sql) et [accès concurrents](../../supabase/tests/erp-concurrency.py). La base de démonstration destinée à [Chromium](../../tests/erp-project.e2e.mjs) doit être à la révision zéro. Le transport et la connexion sont simulés. Les RPC métier sont exécutées sur PostgreSQL sous le rôle authentifié du banc.

Le client exige le mode développement, les cibles locales, `NEXT_PUBLIC_ERP_STUDY_ENABLED=true` et le fournisseur Vision désactivé. Un build de production ne rend pas cet écran disponible. Les bornes des jeux de test ne constituent aucune nouvelle limite commerciale. Il n’y a ni gestion générique des pièces, ni facturation, ni moteur de paie, ni synchronisation en arrière-plan.

Avant tout pilote, définir la politique de stock multi-réception, la gestion des retours et des écarts, l’autorité unique pour les pointages, la conservation et le chiffrement des saisies mobiles. Qualifier les rôles terrain, la pagination du journal, la volumétrie et les coûts Worker. Pour un raccordement réel, obtenir le schéma fournisseur, la destination, les règles de consentement et de minimisation, l’authentification, les accusés, la reprise et un accord de transfert. Toute ouverture ou utilisation de données professionnelles demande une décision distincte.
