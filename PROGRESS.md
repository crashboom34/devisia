# Avancement et preuves

## 13 décembre 2026 · État initial

- Candidat `codex/v138-atelier` créé sur `085bbd74a85c986c6ee833dc80c4c8614694d46d`. La mise à jour locale de la bascule est reprise dans le handoff. Le checkout initial est préservé.
- GitHub confirme deux PR ouvertes en brouillon. #34 cible main, #36 cible la branche de #34. La CI 49123970566 est réussie pour le SHA V1.3.7.
- Supabase expose 64 versions par environnement. La duplication est enregistrée sous deux numéros distincts. Aucune phase financière 2.
- [Référence Git, verrou Vercel et sauvegarde](docs/operations/DEVISIA_V138_REFERENCE.md). Deux simulations d’intégration sans conflit. Copie relue sur disque physique distinct. Le facteur privé reste séparé.
- Qualification V1.3.8 en cours. Aucun GO production. Les références de validation finale doivent être rapprochées du SHA testé, indépendamment de ce journal.

## Candidat de la [PR #37](https://github.com/crashboom34/devisia/pull/37)

**Étape à 68 migrations, dépassée par les résultats ci-dessous.**

- À partir de `922a08c4b7f88186c952432a99f130ed9e207b7e`, les parcours métier préservent l’entreprise sélectionnée et le formulaire vérifie sa destination avant écriture. La revue a fait retirer une affectation historique de modèle contournant le centre IA et a motivé les gardes de routage. La recette simulée Windows a couvert première consultation, perte de signal, redémarrage, blocage de FreshClam et reprise.
- Essais locaux du code de cette étape, sans fournisseur IA. Vitest a terminé à 519 succès dans 72 fichiers en série après deux dépassements de délai lors d’un passage concurrent. Les 16 tests concernés avaient aussi réussi isolément. Deno a terminé à 88 succès. Le parcours du centre IA sur API simulée a vérifié contrôle des rôles, sept onglets, filtres, préparation, budgets, réservations, pagination et débordement mobile. TypeScript a réussi. Le lint complet signalait quatre avertissements préexistants, le lint ciblé après revue a réussi.
- Le premier montage local du navigateur a rencontré une erreur de résolution Webpack entre deux volumes Windows, puis un mauvais chemin Chromium. La recette a abouti dans une extraction sur le même volume que les dépendances, avec le navigateur installé. Les deux échecs restent consignés.
- Le registre de qualification est passé de 64 à 68. Le premier passage a refusé la cinquième migration avec `25P01`. La transaction ajoutée par la répétition locale masquait le défaut. La lecture indépendante n’a trouvé ni fonction auxiliaire de la cinquième migration ni trigger de routage. Les 68 politiques et les réglages IA avaient les mêmes empreintes, les trois nouveaux outils étaient fermés et sans bénéficiaire.
- Reproduction du refus sur PostgreSQL 17 puis correction par bloc SQL unique. Sur une nouvelle base, 109 contrôles ont réussi en lisant les cinq fichiers sans transaction ajoutée par le banc de test. L’adaptation de la politique de lecture des administrateurs ne concerne que la transaction annulée du test de routage, afin de reproduire la politique réelle vérifiée sur les deux bases. Le schéma synthétique comporte deux substitutions historiques. Les essais locaux ne remplacent pas la lecture du registre distant.
- La reprise ne doit soumettre que `20261214103000` après comparaison des quatre empreintes et du registre complet. Ne réparer aucun numéro et ne rejouer aucune migration appliquée. Les preuves ultérieures sont liées à la tête effectivement vérifiée.

## Reprise à 69 et campagne intermédiaire

- [CI 49152427651](https://github.com/crashboom34/devisia/actions/runs/49152427651) verte sur `922a08c4b7f88186c952432a99f130ed9e207b7e`. [CI 49153647988](https://github.com/crashboom34/devisia/actions/runs/49153647988) verte sur `0cd14edc92908976909305fd39390023816ad264`, scanner Windows compris. La reprise de l’isolat a appliqué le seul numéro manquant `20261214103000`. Les empreintes des réglages et des politiques IA sont restées identiques.
- Sur ce deuxième SHA, Worker de qualification `2866883b-8088-47ed-8ea7-bdf3dd3fb738`. Le lot de 400 requêtes HTML sur les quatre écrans principaux a donné 400 réponses conformes. CPU p95 au plus 1 ms, maximum 2 ms. Un premier chargement RSC a demandé 16 ms. Sur les 80 requêtes RSC suivantes, maximum 8 ms. Mesurer à nouveau sur la dernière tête.
- Le navigateur a vérifié les favoris, raccourcis, commandes de recherche, changement d’entreprise, accès directs aux plans, vues Super Administrateur, refus d’accès et erreurs. Les droits temporaires sur trois fonctions ont été retirés et les modes refermés. L’offre gratuite du pilote empêchait déjà la création. Une liste de devis débordait avec les noms longs et le sélecteur d’entreprise était tronqué sur mobile.
- Sur le relais temporaire de l’isolat, un PDF de quatre pages a été validé et son aperçu comparé par SHA-256. Le témoin antivirus a été refusé puis purgé. Un second PDF en attente pendant l’arrêt a été traité en une tentative après reprise. États observés en ligne, à vérifier et sans signal. Le relais est revenu de la v8 à la v9, avec les trois sources et l’empreinte de la v7. Le superviseur terminait proprement, mais son indicateur restait prêt pendant la mise à jour des signatures.

## Correctifs et critères de la tête suivante

- Nouvelle grille des devis, sélecteur complet, routage HTML privé des chantiers et devis et erreur de création sans perte de saisie. Vérifier les écrans aux largeurs de 390, 820 et 1 440 px et les devis de 320 à 1 440 px.
- La contre-revue du quota a révélé une admission côté client contournable. Le nouveau contrôle serveur conserve le plancher historique et compte chaque insertion réelle. Premier test en échec sur conflit sans insertion. Le décompte après instruction l’a corrigé. Les 127 assertions annoncées par la répétition PostgreSQL 17 ont réussi, dont deux sessions sur une seule place. Les 27 tests Python du garde de migration ont réussi. Relecture indépendante sans autre défaut matériel identifié.
- Le superviseur publie la mise à jour avant l’arrêt et attend un nouveau passage du consommateur. Le test du faux état prêt a échoué avant correction puis réussi sur les doublures Windows.
- Le [protocole de sortie](docs/operations/DEVISIA_V138_QUALIFICATION.md) lie les nouvelles preuves au SHA effectivement publié. Interdire toute promotion sur la seule foi de ce journal.
