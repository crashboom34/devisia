# Avancement et preuves

## 13 décembre 2026

- Candidat `codex/v138-atelier` créé sur `085bbd74a85c986c6ee833dc80c4c8614694d46d`. La mise à jour locale de la bascule est reprise dans le handoff. Le checkout initial est préservé.
- GitHub confirme deux PR ouvertes en brouillon. #34 cible main, #36 cible la branche de #34. La CI 49123970566 est réussie pour le SHA V1.3.7.
- Supabase expose 64 versions par environnement. La duplication est enregistrée sous deux numéros distincts. Aucune phase financière 2.
- [Référence Git, verrou Vercel et sauvegarde](docs/operations/DEVISIA_V138_REFERENCE.md). Deux simulations d’intégration sans conflit. Copie relue sur disque physique distinct. Le facteur privé reste séparé.
- Qualification V1.3.8 en cours. Aucun GO production. Les références de validation finale doivent être rapprochées du SHA testé, indépendamment de ce journal.

## Candidat de la [PR #37](https://github.com/crashboom34/devisia/pull/37)

- À partir de `922a08c4b7f88186c952432a99f130ed9e207b7e`, les parcours métier préservent l’entreprise sélectionnée et le formulaire vérifie sa destination avant écriture. La revue a fait retirer une affectation historique de modèle contournant le centre IA et a motivé les gardes de routage. La recette simulée Windows a couvert première consultation, perte de signal, redémarrage, blocage de FreshClam et reprise.
- Essais locaux du code de cette étape, sans fournisseur IA. Vitest a terminé à 519 succès dans 72 fichiers en série après deux dépassements de délai lors d’un passage concurrent. Les 16 tests concernés avaient aussi réussi isolément. Deno a terminé à 88 succès. Le parcours du centre IA sur API simulée a vérifié contrôle des rôles, sept onglets, filtres, préparation, budgets, réservations, pagination et débordement mobile. TypeScript a réussi. Le lint complet signalait quatre avertissements préexistants, le lint ciblé après revue a réussi.
- Le premier montage local du navigateur a rencontré une erreur de résolution Webpack entre deux volumes Windows, puis un mauvais chemin Chromium. La recette a abouti dans une extraction sur le même volume que les dépendances, avec le navigateur installé. Les deux échecs restent consignés.
- Le registre de qualification est passé de 64 à 68. Le premier passage a refusé la cinquième migration avec `25P01`. La transaction ajoutée par la répétition locale masquait le défaut. La lecture indépendante n’a trouvé ni fonction auxiliaire de la cinquième migration ni trigger de routage. Les 68 politiques et les réglages IA avaient les mêmes empreintes, les trois nouveaux outils étaient fermés et sans bénéficiaire.
- Reproduction du refus sur PostgreSQL 17 puis correction par bloc SQL unique. Sur une nouvelle base, 109 contrôles ont réussi en lisant les cinq fichiers sans transaction ajoutée par le banc de test. L’adaptation de la politique de lecture des administrateurs ne concerne que la transaction annulée du test de routage, afin de reproduire la politique réelle vérifiée sur les deux bases. Le schéma synthétique comporte deux substitutions historiques. Les essais locaux ne remplacent pas la lecture du registre distant.
- La reprise ne doit soumettre que `20261214103000` après comparaison des quatre empreintes et du registre complet. Ne réparer aucun numéro et ne rejouer aucune migration appliquée. Les preuves ultérieures sont liées à la tête effectivement vérifiée.
