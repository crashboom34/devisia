# V1.3.7 · Centre de gestion commerciale

## PR proposée

**Titre** — Administrer les offres, les droits et les avantages depuis le centre commercial

Branche `codex/v137-commercial-control-center` sur `f677b9f2b347f7a35dc8b9a17927d86e8348eb53`. Base de comparaison proposée pour la PR en brouillon, `codex/v13-plans-metres` (PR #34). Cette branche contient le code déployé. Une comparaison directe à main inclurait la V1.3.6. Réexaminer la base si #34 évolue. Le workflow accepte la base proposée. Garder les publications automatiques désactivées et contrôler les règles Vercel avant le premier push.

- Une matrice, les fiches entreprises, des campagnes et un historique dans `/admin/beta`. Comparaison des offres et fiche client dans `/pricing`. [Catalogue complet](../product/DEVISIA_V137_CATALOGUE.md).
- Trois migrations ciblées. Les six capacités de départ, les dérogations et l’audit restent dans le registre existant. Les campagnes et les droits acquis alimentent le même résolveur. Aucun produit, tarif ou modèle modifié.
- Contrôles de génération et de budget en amont et au moment de la réservation. Profil de sauvegarde candidat `candidate_commercial_v1_3_7_batch` à 64 versions, distinct des profils à 61 et 63. Aucune nouvelle infrastructure permanente.

## Utilisation

### Modifier une offre

1. Dans Administration, ouvrir le centre commercial puis **Offres**. Déplier les détails pour vérifier identifiant, disponibilité, prérequis, mode, conditions, coût et limites.
2. Cocher une cellule ou sélectionner plusieurs lignes et une offre. Le mode privé exige une dérogation ou une campagne. Une coche seule n’ouvre pas un module fermé. Un changement de mode a son propre aperçu.
3. Examiner l’impact. Le maintien des droits acquis est présélectionné en cas de retrait. L’aperçu indique les entreprises concernées et les gains ou pertes **effectifs**. Il inclut les surclassements affectés par une modification de leur offre de référence. Les populations futures sont estimées sur la situation actuelle.
4. Motiver et confirmer. Une révision concurrente invalide l’aperçu. Recalculer avant toute nouvelle confirmation. Les anciens RPC d’écriture de la bêta ne sont plus utilisables depuis un client.

Le maintien conserve le droit pour les entreprises présentes dans l’offre concernée au retrait. Il est lié à cette offre. Pendant un changement d’offre, il cesse de s’appliquer et peut redevenir applicable au retour. Réinclure la fonctionnalité retire les maintiens devenus redondants. Un prochain retrait nécessite une nouvelle décision. Une interdiction individuelle active, une suspension collective prioritaire ou un arrêt global peuvent masquer un maintien.

### Reproduire le geste Starter

1. Choisir **Avantages → Créer un avantage**, puis **Accorder des fonctionnalités**. Cocher Plans & Métrés et Visualisation 3D. Ces deux éléments doivent être qualifiés et le service Plans doit être actif.
2. Sélectionner la seule entreprise Starter de démonstration et la durée **7 jours**. Pour une offre, choisir explicitement la liste à la création ou le suivi des abonnés pendant la période. Les cibles explicites s’ajoutent aux offres, sans compter deux fois une entreprise.
3. Examiner le public, vérifier le nombre, le début et la fin. Renseigner un motif puis confirmer. Contrôler la fiche entreprise, l’historique et l’espace Abonnement du client.
4. Laisser expirer ou interrompre la campagne. Les résolutions suivantes retirent les droits supplémentaires. Une autre campagne ou un droit individuel peuvent prendre le relais. Les devis et l’abonnement sont conservés sans paiement ni écriture de rattrapage.

### Pilote propriétaire

Le 13 décembre 2026, le propriétaire authentifié a conservé sans expiration les droits `plans_metres`, `plans_refinement`, `plans_purchasing`, `plans_3d`. Le RPC V1.3.6 a actualisé la date de début lors de chaque reconduction, sans interruption. Les quatre traces conservent les états précédents et suivants. Ne pas rejouer ce geste. Ne pas modifier le mode global pour gérer une entreprise. Toute révocation réelle exige une décision distincte.

## Arbitrage et sécurité

Chaque chemin reste soumis à l’utilisateur, à son rôle et au périmètre de l’entreprise. La capacité doit être qualifiée et active, avec tous ses prérequis. L’ordre commercial est ensuite le refus individuel, l’autorisation individuelle, le refus collectif, l’autorisation collective, le maintien acquis puis le standard de l’offre. Une dérogation datée peut masquer un droit individuel antérieur. Sa fin révèle le précédent encore valide. Le retour explicite au standard annule les dérogations de cette fonctionnalité, les campagnes applicables restent en vigueur. Les anciens accès privés restent liés à leur mode tant qu’ils ne sont pas convertis en dérogations commerciales.

- Validité UTC en intervalle semi-ouvert, début inclus et fin exclue. Affichage Europe/Paris. De 24 h à 30 jours, une journée vaut 24 h. Trois mois suivent le calendrier parisien. Les heures locales ambiguës ou inexistantes sont rejetées. Aucun cron requis. La présentation de l’abonné est relue au retour sur la fenêtre et périodiquement. Seul le serveur autorise les opérations. En cas de plusieurs appartenances, l’espace Abonnement indique l’entreprise retenue, avec priorité propriétaire, administrateur puis membre, ancienneté et identifiant.
- Le suivi de chantier conditionne dépenses, pointage et historique. Le pointage exige aussi la gestion des équipes. L’affinage, les achats sur plan et la 3D exigent Plans & Métrés. Les fonctionnalités locales ne retirent pas du poste des informations déjà téléchargées.
- Les documents, résultats et devis ne sont pas supprimés. Les devis restent soumis à leurs permissions historiques. Une lecture du module Plans est refusée après retrait si aucun autre droit ne la permet. Les liens privés déjà émis restent valides jusqu’à leur échéance, au plus 10 minutes en lecture et deux heures au dépôt. Un dépôt demeure en quarantaine. L’admission du travail, les baux et les reçus du scanner revérifient le droit. La révocation n’annule pas une requête fournisseur déjà partie. Les frais déjà engagés restent comptabilisés. La finalisation manuelle vérifie l’auteur, la révision, le projet et l’appartenance actuelle. La fonction Edge refuse l’ancien membre. Le verrou PostgreSQL sur le projet et l’appartenance protège aussi la conversion concurrente du brouillon. Une échéance commerciale seule ne retire pas ce droit à un membre habilité et ne consomme aucune nouvelle génération.
- Le quota de générations additionnelles est partagé par entreprise et par mois UTC. Il est plafonné à 25 bonus cumulés actifs, sans réinitialisation du compteur individuel. Une régénération utilise le même compteur. Réservations en cours et unités finalisées sont suivies séparément. Les générations restent soumises aux politiques du modèle et aux plafonds FinOps, même avec un bonus. Le mois du tableau est en UTC. Les totaux couvrent toutes les entreprises, le détail au plus 200. Historique commercial affiché sur les 100 dernières décisions, journal conservé en base, aperçu limité aux 50 premiers noms.
- Starter conserve Luna. Business conserve Terra, Sol uniquement selon les autorisations IA existantes. Pro conserve Sol. Astra reste au catalogue administrateur. Le surclassement fonctionnel ne modifie aucun modèle. Aucun bonus autonome de documents, stockage, devis manuels, régénérations, analyses ou rendus. Les limites techniques d’import et de quarantaine restent en vigueur. L’IA documentaire distante et les rendus restent fermés.

## Vérification reproductible

Utiliser Node 22.23.5 et le lockfile, les commandes du workflow et un PostgreSQL 17 jetable en boucle locale. Le script crée de nouvelles bases, refuse une cible hors boucle locale et demande des noms libres. Ne jamais le lancer sur une base métier.

```sh
python3 supabase/tests/commercial-rehearse.py --port 55457 --user postgres --with-browser
python3 -B -m unittest discover -s tests/backup -p 'test_migration_guard.py'
npm run typecheck
npm run lint
npm test -- --maxWorkers=2 --testTimeout=60000 --hookTimeout=120000
```

Le test `tests/beta-access-admin.e2e.mjs` tourne sur le Next local de la CI avec authentification fictive et RPC exécutées via psql. Il vérifie la grille, l’erreur de lecture, la confirmation, le geste, le compte client, l’audit, la révocation, l’absence de débordement à 390 et 1440 px et le refus administrateur ordinaire. Le harnais PostgreSQL reconstruit deux versions historiques absentes du dépôt à partir des sources disponibles et d’adaptations synthétiques de compatibilité. Les trois migrations candidates sont appliquées telles quelles. Cette répétition ne remplace ni un clone exact ni les tests GoTrue, PostgREST et Storage hébergés.

## Optimisation et contrôles de la V1.3.7

L’étape `20261213160000` remplace uniquement le calcul privé de l’état des droits utilisé par les deux bilans de l’aperçu et de la confirmation. Le calcul résout les offres et les campagnes par population. La sérialisation des décisions, la comparaison du jeton, l’audit et les contrôles d’accès restent dans la transaction existante. Tout changement du résolveur unitaire exige une comparaison de ce bilan, notamment aux échéances et pour les droits acquis. Ne jamais allonger le délai SQL pour obtenir un résultat.

Sur Cloudflare, seuls les documents HTML statiques de `/admin`, `/admin/beta`, `/pricing` et `/pricing/new` prennent le chemin rapide. Vérifier le manifeste Next à chaque compilation. La garde de qualification reste en amont. Vérifier une réponse 401 sans accès, l’en-tête `Cache-Control: private, no-store` avec accès, l’hydratation des vues et le contrôle des rôles par les RPC. Les requêtes du routeur Next, les actions et les données des entreprises restent hors de ce chemin.

## Sauvegarde fraîche exigée avant la bascule

1. Dans la fenêtre de production autorisée, confirmer la cible historique et le registre exact à 61. Suspendre les écritures, les dépôts de fichiers et leurs traitements, attendre la fin des réservations et des travaux du scanner. Conserver un relevé des versions Worker et Edge et de leurs paquets vérifiés.
2. Capturer les archives chiffrées de la base et des rôles selon la procédure indépendante. Inventorier tous les compartiments et tous les objets Storage, y compris les objets privés. Conserver le compartiment, la clé exacte, la version, les métadonnées, la taille et la relation aux enregistrements applicatifs dans un manifeste chiffré.
3. Lire également **les octets de chaque objet** depuis le service Storage autorisé, en flux privé sans lien public, sans suivre de redirection ni exposer de clé. Utiliser un identifiant opaque par fichier dans l’archive. Ne jamais utiliser un nom d’objet comme chemin local. Calculer SHA-256 et taille sur le flux reçu, rapprocher les empreintes métier existantes et chiffrer les octets avec une enveloppe de récupération indépendante. Un export PostgreSQL, une URL signée, une empreinte seule ou une ancienne fixture ne suffisent pas.
4. Relire l’inventaire et exiger l’égalité exacte des ensembles, versions et tailles. Vérifier l’ouverture indépendante de toutes les archives et l’intégrité du manifeste lié au même instant de capture. Sur cible privée sans réseau, contrôler la restauration et relire chaque objet déchiffré par taille et SHA-256. Arrêter la bascule si un objet, une clé de reprise, une preuve de fraîcheur ou la vérification indépendante manque. Préparer la copie hors poste chiffrée, séparée du facteur de récupération. Toute transmission nécessite un accord distinct sur la destination, les fichiers et leurs empreintes.

## Livraison et retour arrière

1. Figer le diff, contrôler le SHA et sa CI. Vérifier la correspondance des sources et des bundles. Contrôler le reçu de répétition 61 → 63 et celui du delta 63 → 64 sur restauration isolée. Vérifier les trois empreintes SQL du SHA retenu. Comparer les devis acceptés, coûts, 93 indicateurs historiques, quatre droits du pilote, compteurs, tarifs et plafonds avant et après. Comparer les signatures SQL et permissions de toutes les fonctions remplacées.
2. Vérifier sur le Worker de qualification autorisé les tailles, les chemins de lecture et les pointes CPU. Aucun nouveau calcul de matrice dans le Worker. Les résolutions sont dans PostgreSQL et les appels partent du navigateur ou des Edge Functions. Les mesures CPU V1.3.6 ne qualifient pas ce candidat. Exiger un p95 CPU au plus égal à 10 ms pour chacune des quatre routes, sans interruptions ni dépassements réguliers. Tester séparément l’aperçu et la confirmation de 303 Starter sur 505 entreprises avec un délai de 8 s, sans expiration SQL. Viser un p95 sous 2 s. Toute perte de droits, fuite de données, erreur d’audit ou dérive du budget bloque la livraison.
3. Pour une fenêtre explicitement autorisée, suspendre les écritures, attendre les réservations en cours, sauvegarder et éprouver la restauration hors production. Conserver les bundles Worker et Edge courants. Cibler uniquement les migrations `20261213130000`, `20261213131000` et `20261213160000`, dans cet ordre, transactionnelles avec vérification du registre et des ACL. Exclure `20261123140000` et `20261212171405`. Contrôler les 64 versions avec `candidate_commercial_v1_3_7_batch`. Sur la qualification, conserver la correspondance de duplication spécifique à l’isolat. Ne jamais réparer le registre pour aligner sa numérotation. Ne jamais pousser tout le dossier des migrations.
4. Mettre à jour ensemble les bundles `generate-estimate`, `refine-project` et `finalize-estimate` avec leurs dépendances partagées puis l’interface Cloudflare. La régénération délègue à la génération. Conserver les autres fonctions, les clés historiques, les produits Stripe et les protections du scanner. Maintenir les communications externes non autorisées fermées. Vérifier lecture, rôles, devis et journaux avant réouverture. Toute modification commerciale réelle reste soumise à une décision distincte.
5. En cas d’écart, geler les mutations commerciales. Revenir au Worker attesté V1.3.6 dans le cadre du repli autorisé. Conserver les Edge compatibles avec le schéma 64 et le contrôle de finalisation. Un retour de ces fonctions exige une validation séparée et le maintien du verrou SQL. Conserver les tables et l’audit, sans restauration destructive. Les anciennes commandes bêta ne pourront plus écrire. Le retour de l’interface seule ne désactive ni les campagnes ni les bonus. Pour retirer une campagne, utiliser la procédure ci-dessous. Le repli de l’interface ne retire pas les droits déjà enregistrés. Pour un retour SQL, reproduire d’abord sur clone les anciennes définitions et permissions, comparer les données postérieures à la bascule et demander un accord distinct. Ne jamais effacer les nouveaux objets ou écraser les données courantes pour revenir à 61.

### Retirer une campagne après retour au frontend V1.3.6

Depuis le checkout qualifié, avec Node 22, les dépendances du lockfile et Chrome, lancer `node scripts/release/withdraw-benefit.mjs qualification UUID_DE_LA_CAMPAGNE`. En exploitation, remplacer `qualification` par `production` uniquement pour un retrait explicitement autorisé. Relever les identifiants des campagnes actives dans le journal opérationnel privé avant repli. Utiliser une console personnelle. Ne pas conserver la sortie contenant les cibles.

1. Se connecter dans la fenêtre temporaire avec son propre compte super-administrateur. La lecture du panneau V1.3.6 reste autorisée. Aucune clé de service nécessaire.
2. Contrôler le nom, l’environnement, l’identifiant, le public, les pertes et les quotas. Au-delà des 50 noms de l’aperçu, rapprocher la liste complète avant décision. Le programme exclut les campagnes de refus et tout gain d’accès détecté. Laisser le motif vide pour annuler.
3. Saisir le motif puis confirmer avec l’environnement et l’identifiant. Le serveur vérifie la révision. Si elle a changé, relire et recommencer. Le programme relit la révocation. Contrôler en plus l’audit et les droits effectifs côté client. Les droits indépendants ne sont pas retirés. Vérifier les réservations déjà engagées.
4. Si l’opération échoue ou qu’une interdiction individuelle devient nécessaire, garder les écritures concernées suspendues, rouvrir le panneau V1.3.7 vérifié dans la fenêtre autorisée et utiliser la fiche Entreprises. Ne jamais rétablir les permissions d’écriture des anciens RPC. Les retraits via la fiche utilisent `preview_commercial_change_admin` et `apply_commercial_change_admin` avec une même demande, un jeton frais et un motif.

### Régularisation Git à préparer séparément

Conserver la référence de production et le diff de la PR #34. Contrôler avant rapprochement les protections, les intégrations de publication, les règles Vercel et les workflows sur main. Interdire toute publication automatique avant de proposer une intégration de #34, puis revalider le contenu de main face à l’arbre déployé et recalculer la base de cette PR. Rejouer la CI pour tout nouveau SHA. Aucun changement de cible, de trafic ou de branche principale dans cette livraison.
