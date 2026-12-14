# Qualifier et replier Devisia V1.3.8

## Périmètre

La [PR #37](https://github.com/crashboom34/devisia/pull/37) est une candidate en brouillon basée sur la [V1.3.7](https://github.com/crashboom34/devisia/commit/085bbd74a85c986c6ee833dc80c4c8614694d46d). L’isolat est le seul environnement d’écriture de cette mission. Les captures, reçus d’exécution, plans de test, identifiants techniques privés et journaux restent dans le dossier opérateur. Les tests de navigateur utilisent des comptes de recette et des données synthétiques. Ne pas joindre de jetons, d’URL signée, de fichier de configuration local ou de document métier au dépôt.

Ne pas confondre l’intégration de #34 et #36 dans main, la livraison V1.3.8, l’ouverture des outils commerciaux, l’archivage des anciens modèles et le démarrage Windows permanent. Chacune a son propre accord. Le [contrôle de référence](DEVISIA_V138_REFERENCE.md) détaille les garde-fous de fusion et la portée de la sauvegarde.

## Registre et prérequis

| Environnement | Worker de référence V1.3.7 | Supabase | État attendu |
| --- | --- | --- | --- |
| Qualification | `b4fe9769-969c-417b-bab0-cc6c4a65cac5` | `vibvekzkhadsiabfvhkp` | 64 à l’origine, 70 au premier jalon, 71 avec la correction |
| Production | `40620e40-f405-4272-b5e4-f333e7e53789` | `fwuwzoxanrmsobwfnbxe` | 64, lecture seule |

Contrôler la suite intégrale correspondant au profil `candidate_workspace_v1_3_8` dans [migration_profiles.json](../../scripts/backup/migration_profiles.json). Le numéro de duplication de l’isolat est `20261212171405` pour `20261212165529` sur la production. Conserver cette correspondance historique, sans réparation. Exclure `20261123140000`. Les ajouts après le profil V1.3.7 sont les suivants.

| Version | Objet et contrôle |
| --- | --- |
| `20261214080000` | Quatre catégories de modèles, maintien des neuf drapeaux actifs et verrou de réactivation |
| `20261214081000` | Vérification de l’identité Super Administrateur lors d’un rapprochement, sans solder de réservation |
| `20261214092000` | Passage sur la file et RPC de statut réservée au Super Administrateur |
| `20261214100000` | Contexte, réglages, recherche par entreprise et trois capacités fermées |
| `20261214103000` | Matrice de routage et garde des réservations, verrou dans le même bloc serveur |
| `20261214110000` | Première admission atomique avec RLS. Le plafond IA y est réutilisé à tort pour les chantiers. Jalon de répétition uniquement. |
| `20261214113000` | Conservation de la sérialisation des créations et séparation du compteur de chantiers du plafond IA |

À 68, le premier essai de routage avait été refusé avant modification. Ne pas le rejouer. À 70, rapprocher les six empreintes Git et les versions dans l’ordre, vérifier que le registre privé des créations est vide et ne soumettre sur l’isolat que la correction `20261214113000`. Si le registre est alimenté, arrêter et expertiser sa provenance. Ne jamais le vider. À 71, exiger la séquence exacte du profil `candidate_workspace_v1_3_8_quota_separated` et ne soumettre aucun SQL de migration. Refuser tout historique inattendu, tout changement de rôles, de données de démonstration ou de coffre. Comparer les sources déjà appliquées, les politiques et les réglages IA avant et après. Les trois fonctions d’atelier restent fermées en dehors d’une recette bornée.

Sur clone privé, mesurer le passage demandé 64 → 70 puis le passage 70 → 71 séparément. Le jalon à 70 ne convient pas à l’ouverture du service. Pour une future livraison autorisée, vérifier les sept fichiers du SHA approuvé et les appliquer avec leur registre dans une seule transaction pendant la suspension des écritures. Au moindre refus, annuler la transaction entière. Aucune adaptation de tarif, de plafond IA ou de droits ne fait partie de ce lot. La restauration s’effectue uniquement sur cible jetable.

## Contrôles de sortie

1. Vérifier les têtes Git, la branche visée et les déploiements automatiques. Exiger une CI verte du SHA de tête, avec les deux plateformes et contrôle du SHA réellement extrait. Conserver les échecs précédents. Vérifier le diff et l’absence de données privées avant publication.
2. Sur PostgreSQL 17 jetable en boucle locale, lancer la [répétition](../../supabase/tests/commercial-rehearse.py) du workflow avec `--workspace --with-browser`. Elle comprend l’essai sur la file, les droits par organisation, les migrations lues séparément et la concurrence. La base synthétique reproduit le modèle V1.3.7 avec les adaptations historiques du banc. La politique de lecture administrateur récursive du schéma synthétique est corrigée dans une transaction de test annulée pour correspondre au prédicat `is_admin()` observé sur les deux environnements. Ne pas déployer ce correctif de fixture.
3. Vérifier l’[archivage et les refus IA](../ai/DEVISIA_V138_CATALOGUE.md), y compris le retour transactionnel des six modèles. Rapprocher les 68 politiques actives sur l’isolat, la matrice et les compteurs. Maintenir les fournisseurs coupés et l’arrêt d’urgence sur l’isolat. Le remplacement de `get-user-ai-model` doit vérifier le JWT et refuser un compte sans abonnement, sans solution de secours. Ne pas envoyer de requête à un fournisseur. Le chemin avec abonnement valide est testé sur doubles tant que la recette ne possède aucun abonnement actif.
4. Construire depuis l’archive du SHA, avec le lockfile contrôlé. Vérifier le nom du Worker, la cible Supabase unique et les liaisons, sans jamais imprimer leur valeur sensible. Rapprocher l’empreinte des fichiers simulés, préparés et publiés. Confirmer le trafic à 100 % sur une version unique de qualification et la version de production inchangée. Confirmer la réponse privée de `/__qualification/version` et le refus sans session de qualification.
5. Contrôler les quatre écrans avant et après, les entreprises pilote et témoin, les rôles, les erreurs, les formulaires et les sélections au clavier. Vérifier que les compteurs séparent les devis acceptés des encaissements. Comparer la liste des brouillons au périmètre réellement envoyé au serveur. Essayer aussi une entreprise vide, l’absence d’accès et l’épuisement du quota IA. Dans ce dernier cas la création manuelle d’un chantier doit rester possible. Toute saisie refusée doit rester récupérable.
6. Accorder seulement au pilote synthétique les trois outils d’atelier après aperçu d’impact vérifié. Contrôler le refus à l’autre entreprise du même membre, au témoin et à un administrateur sans droit métier. Tester la recherche, les favoris et les raccourcis après rechargement. Révoquer les avantages, fermer les trois modes et relire le refus serveur et la présence des droits Plans antérieurs.
7. Exécuter le [protocole scanner](DEVISIA_V138_SCANNER.md). Conserver le premier et le dernier état, les preuves SQL, le refus anonyme, le contrôle d’isolement, les deux PDF, le témoin antivirus et la preuve de rétablissement du relais. Ne pas installer la tâche.
8. Mesurer les documents HTML, HEAD et les réponses RSC séparément. Apparier chaque mesure aux journaux du Worker par identifiant de requête, version et route. Comparer la réponse HTML aux octets du build. Vérifier le refus anonyme, le cache privé sans stockage et l’absence de données utilisateur préintégrées. Rapporter médiane, p95, maximum, dépassements et éventuels échecs. Le [plafond CPU de l’offre Free](https://developers.cloudflare.com/workers/platform/limits/) concerne le calcul, distinct du temps réseau. Isoler les pointes de démarrage et les chemins dynamiques. Un petit échantillon ne constitue pas un test de charge.
9. Lier dans le reçu externe le SHA Git, le run CI, la version, l’empreinte, le registre relu, les captures et l’horodatage. À chaque nouveau SHA, établir de nouvelles preuves. Le dernier reçu attesté prime sur les notes intermédiaires.

## Navigation React

Les huit pages entièrement prérendues ont un document HTML et des données React statiques. La génération compare le manifeste, les chemins de segments et les en-têtes attendus. La voie de navigation ne répond qu’aux GET RSC de ces pages, au format complet ou pour l’arbre et la page préchargés. Les actions, les appels d’API, les variantes inconnues, les prévisualisations et la revalidation conservent leur chemin habituel. Le contrôle d’entrée de l’isolat intervient avant cette sélection.

Sur chaque nouvelle version de Next ou d’OpenNext, comparer les réponses d’origine et leurs en-têtes. Contrôler les octets via `response.clone().arrayBuffer()` dans le navigateur, puis vérifier le rendu des accents et la navigation. Comparer les requêtes d’une entreprise à celles de l’autre. Les réponses statiques sont identiques et privées, les données métier ne doivent apparaître que par les requêtes authentifiées. En cas d’écart, conserver le refus à la compilation ou retirer cette optimisation du candidat.

## Décision de livraison et repli

**Production fermée pendant cette mission.** Une bascule éventuelle demande une autorisation séparée, une sauvegarde fraîche vérifiée de l’état à 64 migrations et une restauration de contrôle indépendante. Faire valider la règle de limite par utilisateur et par mois UTC. Vérifier les abonnements, la conservation de la saisie et l’administration des offres. La décision sur le lecteur IA historique doit précéder tout archivage. Ne jamais solder la réservation ancienne sans preuve de son issue.

Dans une fenêtre autorisée, geler les modifications commerciales, vérifier les déclencheurs, les liaisons et le point de retour, puis appliquer le seul delta révisé. Vérifier chaque version, le routage, la conservation de l’historique, les droits Plans et les protections du budget avant de servir le candidat. Une livraison applicative n’emporte aucune autorisation d’ouvrir les outils ou de modifier des politiques IA. Surveiller les refus d’accès, CPU, files, volumes de créations et réservations. Arrêter au premier écart de périmètre ou d’intégrité.

| Incident | Action contrôlée |
| --- | --- |
| Mauvais SHA, identité, trafic, accès ou artefact | Interrompre la publication. En cas de bascule déjà autorisée, choisir la version attestée du **même Worker**, vérifier ses ressources et effectuer le [retour de version Cloudflare](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/). Confirmer 100 % du trafic et retester l’identité, la navigation et le refus hors organisation. |
| Anomalie SQL ou quota | Suspendre les créations concernées. Relever les numéros réellement appliqués et les opérations postérieures. Garder les tables, les décisions et les journaux. Répéter une correction additive sur clone avant accord. Un retour d’interface laisse les contrôles SQL en place. |
| Incident lié au catalogue | Garder les routes commerciales protégées, les fournisseurs dans leur état initial et les réservations ambiguës comptabilisées. Ne pas réintroduire le lecteur permissif comme solution de repli. |
| Anomalie du scanner | Arrêter le profil concerné, retenir sans aperçu les éléments non validés et conserver les reçus. Rétablir le relais autorisé et vérifier son empreinte avant toute reprise. |
| Effet commercial inattendu | Arrêter les nouvelles attributions, contrôler l’aperçu d’impact de la révocation et relire les droits sans supprimer les objets métier. Ne modifier aucun droit réel sans accord. |

La CI répète le repli applicatif sur l’ancienne interface et une base jetable. Elle ne prouve ni une restauration réelle après bascule, ni un retour de production déjà exécuté.
