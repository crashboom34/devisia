# Avancement et preuves

## 22 décembre 2026 (soir) · Repli, isolat, compétences

- Repli de l'interface rejoué en quatre étapes : production avant migration, candidat, production adaptée, candidat. L'ancien essai ouvrait la liste du membre sur sa propre entreprise et ne voyait donc pas la liste vide. L'entreprise est maintenant nommée.
- Isolat lu en lecture seule : 72 versions, deux écarts connus. Profils 72 et 78, outil de préparation hors ligne, 35 tests de garde.
- 18 compétences d'agents installées localement, hors de Git.
- Contrôles locaux : 834 tests unitaires, 97 tests Deno, 35 tests de garde, typecheck et lint sans erreur. Aucun code de l'application n'a changé.
- Une panne du serveur de développement pendant l'essai de repli venait d'un cache Next laissé par un arrêt brutal. L'essai repart maintenant d'un cache vide à chaque étape.

## 22 décembre 2026 · Consolidation V2.1 à V2.6

- Six branches intégrées sur `80a2740`, sans commit repris deux fois. Sept anomalies corrigées.
- 807 tests sur 807, 97 tests Deno, 33 tests de garde, 169 contrôles SQL sur PostgreSQL 17.12. Typecheck, lint et builds réussis.
- Parcours complet réussi à quatre largeurs avec une base réelle et une réponse IA simulée.
- Repli du front vers `80a2740` et retour réussis en local, sur les pages de connexion et d'administration.
- Préqualification du même jour : branche publiée, PR #55 en brouillon, six migrations, confidentialité des coûts, couverture des budgets, disponibilité de la commande IA, repli étendu.
- Preuves de la préqualification : 834 tests unitaires, 97 tests Deno, 33 tests de garde, 207 contrôles SQL sur PostgreSQL 17, parcours à quatre largeurs, repli en trois phases.
- Non exécutés : isolat, vrai modèle d'IA, téléphone physique, diagnostic des devis réels.

Détail et limites : [rapport de consolidation](docs/operations/CONSOLIDATION_V21_V26.md).

## 17 décembre 2026 · A · Qualification 71 et toiture

Échec reproduit à 360 px sur ec7c4eb. Le second doigt déplaçait le plan sans zoom. Deux tests de géométrie ajoutés, 18 tests ciblés réussis. Quarantaine historique conservée, aucune nouvelle version. ClamAV privé arrêté avant disponibilité, repli confirmé.

## 17 décembre 2026 · A · Clôture de la campagne synthétique

Sur cinq sessions privées comparables, 70 puis 40 invocations, CPU cumulé 245 puis 156 ms. Quatre requêtes au-dessus de 10 ms sur chaque essai. Après suppression du préchargement, les quatre pointes restantes concernent la connexion et la santé. Tests Cloudflare ciblés, premier échec puis 42 succès.

Ancien relevé hébergé, 11 dépassements associés aux préchargements de navigation sur 15 relevés. Désactivation limitée aux quatre liens de connexion. Test initial en échec, puis 27 tests ciblés verts. Import privé partiel, trois reçus valides et un refus PLAN_STORAGE_QUARANTINE_LIMIT. Aucune réémission.

## 17 décembre 2026 · Lot A · Qualification réelle

Rejeu des quatre PDF synthétiques inchangés. Une alerte sur les pentes de 30 % et 40 % du même pan bloque la toiture. Six quantités restent proposées sur le niveau, dont les sols de 20 et 12 m². Le dossier rapproche la hauteur de 2,50 m de la coupe et propose 50 m³ pour le salon. Quatre premiers tests rouges puis 31 tests ciblés réussis.


<!-- lot17 -->
## 17 décembre 2026 · V1.3.9 · Lot A · Préparation privée

Correctif semver séparé, trois copies transitives, audit npm passé d’une alerte modérée à zéro. Relecture des trois pages privées, sans transmission. Un essai en charge a laissé une page partielle. Rejeu complet en 61,86 s, pic mesuré de 985 Mio privés pour Chrome contre 1 469 Mio au relevé initial. Trois recoupements entre cotes et contours sur un même dessin restent à confirmer par un relevé indépendant. Les preuves réelles restent hors dépôt. Les résultats des nouvelles CI sont à lire sur les SHA des PR.


<!-- v139-point -->
## 16 décembre 2026 · V1.3.9 en qualification privée

Production et droits contrôlés en lecture seule. Développement dans un worktree dédié. Les tests de non-régression couvrent la troncature, la facture unique, la reprise, la distinction des bâtiments, les erreurs par page, la rotation et les longueurs OCR ambiguës. Deux incidents reproduits localement sur documents validés. La première mesure sous charge a montré des dépassements des délais de rendu et d’OCR. Aucune conclusion de précision globale. Les traces client et les fichiers de recette réels restent locaux. Le rejeu local est vert sur 591 tests. La CI 49898124749 du SHA 679a751 a révélé un changement de libellé accessible du calque. Le libellé initial est rétabli. Les parcours locaux de reprise, rotation, zoom et plein écran ont été vérifiés à 1 440, 820 et 390 px. Le rendu peut progresser jusqu’à 45 s, avec interruption après 15 s sans progression. Les trois pages réelles ont été lues hors réseau. Les échelles sont proposées, les ouvrages restent à mesurer et confirmer. La CI 49901122743 du SHA 0655916 a ensuite révélé que le libellé de retour à la source occultait la valeur et le statut du métré. Après correction, le parcours Chromium local complet à 1 440 et 390 px valide le passage de 50 à 52 m³, le statut obsolète, les achats, le brouillon et le cache. Les contrôles existants restent inchangés. La provision visuelle inclut désormais le cas de l’écriture de cache pour les deux modèles visuels. Les 98 tests Deno passent avec fournisseurs simulés. Sur 8905b23, la CI 49902144793 passe les tests navigateur synthétiques, puis Docker Hub refuse le téléchargement de PostgreSQL 17 avant tout test commercial du job. Le lecteur sait désormais relire une zone et situer les lignes sur la source après rotation. Les contrôles locaux couvrent quatre orientations, les sélections invalides et le surlignage puis l’effacement sur trois tailles d’écran. L’essai réel a retrouvé des libellés supplémentaires, sans produire de métré automatique fiable. Le SHA 3790b23 passe les parcours Chromium incluant cette relecture dans la CI 49903707639. Deuxième échec de récupération de postgres:17 sur Docker Hub avant la recette commerciale. Le job utilise désormais le manifeste immuable de l’image officielle, contrôlé aussi sur ECR Public pour Linux amd64. La même empreinte est exigée des deux sources. Les assertions métier et les conditions d’isolation sont inchangées. Voir la PR #47 pour les contrôles du dernier SHA.

## 14 décembre 2026 · séparation des quotas et centre IA

- Sur PostgreSQL 17 synthétique, les étapes 64 → 70 et 70 → 71 préservent les quatre droits du pilote de test, les offres, les budgets, le routage et les historiques. La création déléguée reste comptée après suppression. Une entreprise étrangère est refusée. Deux créations concurrentes passent sans consommer de génération IA. Les prérequis incluent le câblage et les empreintes des trois déclencheurs. Conserver à part les reçus de la répétition sur données restaurées.
- Sur les services Edge de l’isolat, le lecteur historique répond Luna pour Starter actif et refuse les cas fermés. L’inspection du catalogue répond 200 au super-administrateur, 403 au pilote et 401 sans session. Les six candidats restent actifs et onze références sont conservées. Aucune conclusion exhaustive sur les consommateurs externes.
- La sauvegarde intégrale à 64 a été capturée puis déchiffrée avec le facteur du propriétaire. La copie privée autorisée a été retéléchargée et comparée octet par octet. Les preuves et le paquet restent hors dépôt. La restauration en machine isolée et le delta sur cette restauration ont leurs propres reçus.

## 14 décembre 2026 · reprise

Les contrôles en lecture seule retrouvent la production V1.3.7 sur `40620e40-f405-4272-b5e4-f333e7e53789` à 100 % et 64 migrations. L’isolat sert `ce37aa4e-c2e3-4360-88eb-844c5e879760` à 100 % avec 70 migrations. Les CI des têtes initiales [#37](https://github.com/crashboom34/devisia/actions/runs/49163972593) et [#38](https://github.com/crashboom34/devisia/actions/runs/49170891989) sont vertes. Les nouveaux changements requièrent leurs propres reçus. Le contrôle des registres passe 28 tests locaux. [État de Vercel et des intégrations](docs/operations/DEVISIA_V138_REFERENCE.md).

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

## Registre à 70 et essais du 13 décembre

- [CI 49161160600](https://github.com/crashboom34/devisia/actions/runs/49161160600) verte sur `dcf5933afb6f14a4918a073a196760e03a41f04e`. Les 529 tests Vitest sont verts en local sur 73 fichiers. Le contrôle TypeScript et le lint sont terminés, avec quatre avertissements historiques sur les images. Les six migrations du candidat sont présentes sur l’isolat. Le registre passe de 69 à 70 par le seul numéro `20261214110000`. Les 14 chantiers restent présents, les nouveaux compteurs sont vides et les empreintes des réglages et politiques IA inchangées.
- La version de qualification `f4f6fc2c-2766-4ea5-86a5-943594e1a200` a servi l’artefact `a832fa2fc1649fd0dd66e714e221c18ae59cd0035837a9f69763f191bf7a367e`. Les essais du formulaire ont confirmé les trois échecs simulés, le plafond réel du pilote synthétique, la conservation de la saisie et le cloisonnement des brouillons.
- À 1 280 px, le tableau dépassait encore son conteneur de 75 px. Les largeurs utilitaires attendues étaient absentes de la CSS compilée. Les valeurs explicites ont ramené cet écart à zéro dans le navigateur d’essai. Les raccourcis occupent désormais l’espace libre sous les priorités sur grand écran.
- Une première navigation React a consommé 13 ms de CPU. Le navigateur a comparé avec succès les 15 réponses natives mesurées aux octets prérendus, pour des pages complètes, des arbres et des segments. Le décodage texte du protocole de débogage altérait la comparaison sur les accents. La nouvelle voie statique vérifie ces formats à la compilation et ne traite que les pages publiques du build. Toute variante non reconnue reste confiée à Next. Les tests de navigation sont passés de trois échecs attendus à 27 succès avec ceux de la coquille HTML.
- Sur Windows 10 Famille, le programme de notification initial était absent. L’essai Windows natif a retourné `notice_delivered 1`. Une lecture concurrente de 250 ms reproduisait l’échec d’écriture du fichier d’état. Le remplacement atomique avec reprise bornée a réussi. Le lancement direct du superviseur avait aussi laissé l’ancien PID, avec un état « arrêté » malgré un scanner prêt. Le superviseur détenteur du verrou enregistre désormais sa propre identité. L’essai direct et le cycle complet hors connexion se terminent avec arrêt propre, sans tâche installée.
- Les contrôles ciblés après correction ont réussi sur 69 tests dans neuf fichiers, avec TypeScript et lint ciblé. Relever les résultats du nouveau SHA et les rattacher au dossier opérateur avant décision.
