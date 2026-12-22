# Devisia — handoff opérationnel

## 22 décembre 2026 · V2.6 consolidée · publiée sur GitHub, préqualifiée

**Commencer ici.** [PR #55](https://github.com/crashboom34/devisia/pull/55), en brouillon vers `codex/v139-local-securise`. Le SHA final et les résultats de CI font foi dans la PR.

- **Où** : branche `integration/v26-consolidation-qualification`, worktree `D:\Devisia-integration-v26`, issue de `80a2740`. Rien n'est fusionné, déployé ni appliqué à distance.
- **Contenu** : les PR #49 à #54 réunies, les anomalies corrigées, **six migrations**, profil `candidate_consolidation_v2_6` à **77 versions**.
- **Ajouts du jour** :
  - coûts et marges réservés aux dirigeants, administrateurs et personnes nommément autorisées, par une règle en base ;
  - budget de chantier avec couverture des coûts, un coût inconnu n'est plus compté comme zéro ;
  - bouton IA masqué tant que la fonction serveur publiée n'a pas répondu ;
  - repli rejoué sur devis, projets, bibliothèque, import, documents acceptés et chantiers, vers l'interface réellement servie.
- **Attention** :
  - La migration `20261221150000` de cette branche remplace celle de la PR #54.
  - Les empreintes de migrations se calculent sur le contenu Git en LF, jamais sur la copie Windows.
  - Ordre impératif : migrations, puis `edit-estimate-command` et `generate-estimate`, puis interface.
  - L'isolat compte 72 versions, dont deux propres à lui. Pas de `supabase db push`.
  - Le point de retour de l'interface est `80a2740` **adapté sur une page**, pas la version servie telle quelle. Sans cette adaptation, un simple membre voit une liste de chantiers vide. Publier l'adaptation **avant** les migrations.

| Sujet | Document |
| --- | --- |
| Rapport et preuves | [Consolidation](docs/operations/CONSOLIDATION_V21_V26.md) |
| Qualification privée | [Procédure](docs/operations/QUALIFICATION_PRIVEE_V26.md) |
| Repli de l'interface | [Adaptation et preuve](docs/operations/REPLI_INTERFACE_V26.md) |
| Compétences des agents | [Installation et rôles](docs/operations/COMPETENCES-AGENTS.md) |
| Données de rentabilité | [Confidentialité](docs/architecture/CONFIDENTIALITE_RENTABILITE.md) |
| TVA et remises | [Diagnostic](docs/metier/TVA-REMISES-DIAGNOSTIC-V26.md) |
| Coûts fixes, variables, inconnus | [Coûts et quantités](docs/metier/COUTS-ET-QUANTITES-V26.md) |
| Bibliothèque #43 et #51 | [Comparaison](docs/metier/BIBLIOTHEQUE-PR43-PR51.md) |
| Quotas de la commande IA | [Proposition](docs/ai/QUOTAS-COMMANDES-IA.md) |
| BTP Estimator FR | [Diagnostic](docs/metier/BTP-ESTIMATOR-TCE.md) |
| Prochains lots | [Dépendances](docs/product/DEPENDANCES-PROCHAINS-LOTS.md) |

**Avis** : GitHub GO en brouillon ; qualification privée GO technique, accord requis ; production NO GO ; ouverture commerciale NO GO.

**Décidé par le propriétaire le 22 décembre** : #51 retenue pour la bibliothèque ; coûts variables proportionnels à la quantité ; import PDF sans quota IA ; quotas IA configurables par offre et par fonctionnalité ; rentabilité confidentielle par défaut.

**Isolat lu le 22 décembre, en lecture seule** : 72 versions, les deux écarts connus et aucun autre, aucune des six migrations présente. Profils `isolat_before_v2_6` (72) et `isolat_after_v2_6` (78) créés. Les six migrations sont rejouées en local sur une base au registre et aux colonnes de l'isolat.

**Travaux expérimentaux, locaux, non publiés et absents de la V2.6** : `experiment/tva-remises`, `experiment/btp-cost-model`, `experiment/btp-estimator-tce-130`, `experiment/btp-observator-v2`, `experiment/btp-engines-integration`. Chaque branche porte son propre document de suivi.

**Prochaine action** : le propriétaire autorise la sauvegarde de l'isolat, puis l'application des six migrations. Préalable : CI verte sur le SHA final et archive restaurée une fois. Critère de réussite : 78 versions, trois nouvelles fonctions fermées, devis et chantiers inchangés.

**Accords et réponses attendus** :
1. Chaque étape de la qualification privée, séparément.
2. Validation de la présentation de la TVA après remise par un expert-comptable, puis accord pour la corriger sur les nouveaux brouillons.
3. Publication de l'interface de repli adaptée avant les migrations.
4. Principe d'une part fixe de coût par ligne.
5. Clé dédiée, budget de mesure et quotas de la commande IA.
6. Lancement du diagnostic des anciens devis réels, en lecture seule.
7. Ordre des lots suivants, et sort des études #41 et #44.

## 22 décembre 2026 (nuit) · priorité 6 en PR brouillon · recoupement avec d'anciennes études

Aucune action de production, sur l'isolat ou sur les données réelles.

**Priorité 6, import d'anciens devis PDF.** [PR #54](https://github.com/crashboom34/devisia/pull/54), en brouillon, sur `codex/v26-import-devis-pdf` (f776e64), cible `codex/v139-local-securise`.
- **Fonctionnement** : le texte du PDF est lu dans le navigateur, sans IA et sans envoi du fichier. L'analyse est déterministe et l'utilisateur relit chaque ligne. La RPC `import_pdf_quote` recalcule tous les montants côté serveur et crée un brouillon inactif, sans coût interne. Spécification : `docs/quotes/IMPORT-DEVIS-PDF-V26.md`.
- **Base de données** : migration additive `20261221150000`, appliquée nulle part. Le droit `quote_pdf_import` devient attribuable mais reste **fermé**. Profil `candidate_quote_pdf_import_v2_6` à 72 versions, distinct des 72ᵉ versions de #50 et #51.
- **Validations** : 694/694 tests ; analyse 49/49 ; PGlite 24/24 ; garde 29/29 ; typecheck, lint (0 erreur) et build réussis ; e2e bureau et mobile réussi sur PDF synthétiques. La CI « Qualification Devizia » est lancée à la main, comme pour #50 à #53.
- **Limites** : PDF scannés non pris en charge. L'import ne consomme pas le quota mensuel de devis ; le compter ou non relève du propriétaire.

**Recoupement à arbitrer.** D'anciennes études Codex, toutes en brouillon sur la pile `codex/v138-atelier`, couvrent des priorités voisines :
- **#43 (V1.8, `work_library`)** recoupe la bibliothèque d'ouvrages de **#51 (`library_assemblies`)**. Il faut en garder une seule source de vérité avant toute fusion.
- **#41 (V1.7)** compare les offres et rapproche les factures fournisseurs, ce qui touche les priorités 7 et 8.
- **#44 (V2.0)** couvre planning, pointage, stock et clôture de chantier, soit les priorités 9 et 11 à 14.
- **Prochaine action** : le propriétaire choisit, priorité par priorité, entre l'étude existante et une reprise sur la base actuelle. Je ne lance pas ces priorités sans cette décision.

## 21 décembre 2026 (soir) · scanner de production relancé · accès commerciaux corrigés

**Incident du scanner de documents de production.**
- Le PC a redémarré à 18:55.
- La tâche `Devisia-Scanner-Production`, déclenchée à l'ouverture de session, a tourné à 19:00 puis s'est arrêtée avec `0xC000013A` (processus interrompu).
- Le superviseur et ClamAV sont restés arrêtés jusqu'à 22:13. Aucun fichier du kit n'a été écrit entre 18:52 et 22:13.
- Relance par cette même tâche, avec l'accord du propriétaire. État ensuite : `READY`, `clamd_ready`, `worker_running`, file `idle`.
- **Cause inconnue.** Lancé par la tâche, le superviseur n'écrit aucun journal, et le journal opérationnel du planificateur est désactivé.
- **Prochaine action** : après chaque redémarrage du PC, vérifier avec `Scanner-Documents.ps1 -Action Status -Profile Production`. Envisager de rediriger la sortie de la tâche vers un journal. Toute modification de la tâche demande l'accord du propriétaire.

**Accès commerciaux.** Deux fonctions s'affichaient alors que le catalogue les réserve :
- **#52** : la marge exige désormais `cost_engine_basic`, comme la RLS de `quote_cost_items` (commit 7f2a3bf).
- **#53** : le radar exige désormais `quote_gap_review`, qui reste fermé (commit 91b0257).
  - La migration `20261221140000` rend l'entrée disponible et modifiable, sans l'ouvrir.
  - Le profil `candidate_quote_gap_review_v2_5` compte 73 versions.

**Priorité 8, historique des prix d'achat : non commencée, décision attendue.** `job_cost_entries` n'a ni unité ni article. Le module 11 interdit d'assimiler deux produits parce que leurs noms se ressemblent. Il faut donc une table d'articles, avec un rattachement des achats validé par un utilisateur, derrière l'entrée `supplier_catalog`, qui est fermée.

## 21 décembre 2026 (après-midi) · essai isolat bloqué · priorités 2 et 3 en PR brouillon

Aucune action de production. Le Worker, les fonctions et le registre 71 de production sont inchangés. L'empreinte du secret OpenAI de production est inchangée.

**Priorité 1, essai sur l'isolat `vibvekzkhadsiabfvhkp`.** Publication autorisée par le propriétaire.
- **État** : `edit-estimate-command` (commit 5597fc5) y est publiée. Un appel sans jeton renvoie 401. Le devis brouillon synthétique de quatre catégories est créé dans le projet `47134db5…`.
- **Blocage** : l'isolat n'a **pas de secret `OPENAI_API_KEY`**. Le pré-essai renvoie `502 ai_unavailable`, sans aucun appel facturé. Malgré deux annonces « clé posée », le secret reste absent des listes.
- **Prochaine action** : le propriétaire relance le script de pose fourni et transmet sa sortie, jamais la clé.
- **Ensuite** :
  1. Activer le fournisseur et lever `emergency_stop`, sur l'isolat seulement.
  2. Lancer les 10 commandes.
  3. Rétablir `emergency_stop` et désactiver le fournisseur.
  4. **Retirer la clé**, comme le propriétaire l'a demandé.
  5. Rapporter tokens, coût et taux d'opérations rejetées.
- **Critère de réussite** : celui de la section suivante.

**Priorité 2, duplication intelligente.** [PR #50](https://github.com/crashboom34/devisia/pull/50), en brouillon, sur `codex/v22-duplication-projet` (3b80fa2), cible #48.
- Contenu : copie d'un devis, même accepté, vers un **autre projet de la même entreprise**, avec le client et l'adresse du chantier du projet cible. La spécification est `docs/quotes/DUPLICATION-VERS-PROJET-V22.md`.
- Migration additive `20261221120000`, profil `candidate_quote_duplication_v2_2` à 72 versions.
- La CI 50843377092 est réussie.

**Priorité 3, bibliothèque d'ouvrages.** [PR #51](https://github.com/crashboom34/devisia/pull/51), en brouillon, sur `codex/v23-bibliotheque-ouvrages` (67c5efd), cible #48.
- Contenu : ouvrages par entreprise, avec coûts internes par unité (NULL = inconnu). Insertion dans un devis brouillon par copie, page `/dashboard/bibliotheque`. La spécification est `docs/quotes/BIBLIOTHEQUE-OUVRAGES-V23.md`.
- Migration additive `20261221130000`, profil `candidate_library_assemblies_v2_3` à 72 versions.
- Le droit `library_assemblies` reste **fermé** : aucune entreprise n'y accède sans ouverture commerciale.
- Validations : 660/660 tests, PGlite 6/6, e2e bureau et mobile.

**Priorité 4, marge en temps réel.** [PR #52](https://github.com/crashboom34/devisia/pull/52), en brouillon, sur `codex/v24-marge-temps-reel` (fde658c), **empilée sur #51**.
- Contenu : panneau de marge prévisionnelle après remise, avec taux de marque et taux de marge séparés. Statut « non calculable » si une ligne n'a pas de coût. Mis à jour pendant la modification, jamais en vue client. La spécification est `docs/quotes/MARGE-TEMPS-REEL-V24.md`.
- Sans migration. La CI 50851630663 est réussie.

**Priorité 5, radar anti-oubli (partie déterministe).** [PR #53](https://github.com/crashboom34/devisia/pull/53), en brouillon, sur `codex/v25-radar-anti-oubli` (3d452f1), **empilée sur #52**.
- Contenu : 16 règles, des points marqués « traité » ou « non applicable », un cache par révision et par empreinte. La spécification est `docs/quotes/RADAR-ANTI-OUBLI-V25.md`.
- Sans migration ni IA.
- `btp-quote-auditor` n'est qu'un rôle d'affinage : les recommandations IA attendent la mesure de #49.

**Instabilité de test.** `admin-plan-neutralization-db` échoue parfois quand toute la suite tourne, et passe seul. `plan-dossier` a échoué une fois de la même manière.

**Accords attendus.** Relecture des PR #49 à #53. #52 et #53 se fusionnent après #51. Migrations sur l'isolat puis en production. Profil combiné si #50 et #51 partent ensemble, car chacune ajoute une 72ᵉ version distincte.

## 21 décembre 2026 · V1.3.9 A en production · priorité 1 en PR brouillon

**Production (fenêtre « livrer sans moi » du 21 décembre).** Le commit 80a2740 (`codex/v139-local-securise`, PR #48) est publié :
- `refine-project` v15 active, `verify_jwt` actif, empreinte ezbr `95a495ed…3d12`. Les 13 fichiers téléchargés sont identiques à 80a2740. Les 11 autres fonctions sont inchangées.
- Worker `devisia` : version `ebe5f5bf-8b48-4f68-8455-38e4217f95ad` à 100 %, déploiement `4001c7c5…`, artefact `33ab2d25…48f2`.
- Contrôles : routes publiques vérifiées, aucune exception ni dépassement CPU observé après la bascule. Le scanner a été redémarré et est prêt.
- Aucune migration : registre 71, empreinte de gel `070cd348…f6` inchangée pendant la fenêtre.
- Replis : Worker `e16cf0e4-0033-4ab7-96ae-a84a675b340e`, et `refine-project` v14 scellée.
- Le dossier de livraison privé `LIVRAISON-PROD-V139A-20261220.md` § 7 fait foi.

**À faire par le propriétaire :**
- rouvrir les saisies ;
- surveiller les erreurs de `refine-project` et l'indicateur `exceededCpu` ;
- garder en tête que Miniflare local (workerd 1.20261207.1) échoue au démarrage de l'application en module principal, y compris sur l'artefact V1.3.8, et qu'un vérificateur à chargement différé a servi de contournement.

**Priorité 1, modifier un devis par l'IA à l'écrit puis à la voix.** [PR #49](https://github.com/crashboom34/devisia/pull/49), en brouillon, sur `codex/v21-commande-ia-devis`, cible #48 :
- Contenu : fonction Edge `edit-estimate-command` en lecture seule, module pur `quote-command`, composant `QuoteAiCommand`. Spécification : `docs/ai/COMMANDE-IA-DEVIS-V21.md`.
- L'IA ne propose que des opérations typées. Les totaux sont recalculés par le moteur. L'enregistrement reste l'update gardé par révision, après confirmation de l'auteur.
- Pas de migration. Les consignes sont versionnées dans le code (`quote-command-v1`), car le modèle `quote-review` en base interdit de modifier un montant.
- Validations : tests unitaires, typecheck, lint, build, `deno check`, et e2e Playwright bureau et mobile contre un faux Supabase.
- Non fait : publication de la fonction (accord requis), essai d'un vrai modèle sur l'isolat avec mesure du coût, dictée sur téléphone, quotas par plan (migration séparée).

**Prochaine action.** Le propriétaire relit #49.
- Si elle est acceptée, essayer sur l'isolat : publier `edit-estimate-command` et lancer 10 commandes réelles, en mesurant tokens, coût et taux d'opérations rejetées.
- Critère de réussite : aucune modification enregistrée sans confirmation, aucun total produit par le modèle, propositions exploitables sur les commandes usuelles.
- Accords requis : publication sur l'isolat, puis en production.

**Écart documentaire.** `AGENTS.md` désigne `https://devisia.vercel.app` comme production. La production servie est le Worker Cloudflare `devisia.piecolorama.workers.dev`. Le propriétaire doit corriger cette référence.

## 17 décembre 2026 · A · Qualification 71 et toiture

La PR #48 poursuit ec7c4eb, sans changement SQL, Edge, droits ou IA. Le lecteur accepte deux doigts en mode Déplacer. Isolat à 72, cible à 71. La qualification privée de la toiture a été interrompue avant import, le relais initial est rétabli. Aucun feu vert de production.

## 17 décembre 2026 · A · Clôture de la campagne synthétique

Suite du 17 décembre. Le Worker privé e6f154f a été contrôlé sur les trois imports, les liens mobiles et l’OCR local. Prochaine vérification sur ce candidat, mesurer les documents statiques de connexion et santé après CI. La toiture reste interdite de reprise sans nouvel accord.

Le pilote privé a soumis quatre PDF synthétiques en une sélection sur f1e98de. Trois versions 1 ont été admises et validées par ClamAV. Une ancienne quarantaine non active occupait une place sur quatre. PostgreSQL a refusé la toiture avant création. Relais privé restauré en v13 avec les trois sources identiques à la v11 et garde 401 vérifiée. Aucune reprise implicite. Conserver la toiture en attente, sans modifier l’ancienne quarantaine. Le Worker public reste sur 1c6dabe.

## 17 décembre 2026 · Lot A · Qualification réelle

Les PR #48 et #47 restent indépendantes, issues de 1c6dabe. L’isolat possède 72 entrées, dont le même script preserve_duplicate_quote_documents sous un autre horodatage et la migration scanner. Ne pas supprimer cette migration. Aucun déploiement en production ni évolution de la branche scanner. Conserver les preuves d’artefacts, les reçus de publication et les résultats CI dans les fiches des PR et le dossier privé de qualification du 17 décembre.


<!-- lot17 -->
## 17 décembre 2026 · V1.3.9 · Lot A · Préparation privée

Le point de reprise est la PR #47 au SHA fe1387daf61b6fc52a6a21a149722e48d4b468e5, CI 49905448635 réussie. La branche A codex/v139-local-securise isole l’affinage, les métrés et le lecteur hors réseau documentaire à partir du prédécesseur déployé. La branche B codex/v139-metre-hybride conserve les correctifs locaux avec les fonctions documentaires fermées par défaut. Ne pas fusionner les deux branches mécaniquement. Les deux candidats sont comparés séparément à la V1.3.8, sans migration, sans scanner #46 et sans modification de production. Le lecteur du lot A force la capacité documentaire distante à faux. Ne pas publier les deux fonctions documentaires dans ce lot.


<!-- v139-point -->
## 16 décembre 2026 · V1.3.9 en qualification privée

La branche codex/v139-metre-hybride part du SHA de production 1c6dabe331a5eb13d109e9dba5adbe7263d7a778, PR #45. Le 16 décembre, le Worker e16cf0e4-0033-4ab7-96ae-a84a675b340e servait ce SHA à 100 %, au registre 71 avec sept droits permanents. Les travaux ci-dessous antérieurs à cette livraison sont historiques. Le scanner #46 et le changement 72 sont hors périmètre.

La V1.3.9 reste en préparation. Le correctif d’affinage 0aaba6e enregistre les réponses avant l’inférence. Le moteur 398f92b limite les tracés, conserve les résultats partiels et refuse une cote OCR isolée. L’atelier rapproche les sources et affiche les conflits sans validation automatique. La sélection de deux coins donne accès à « Lire la zone en local » si l’OCR et l’analyse automatique sont autorisés. Les lignes restent des repères temporaires, sans entrée dans les extraits IA ni dans les quantités. Les analyses réseau restent fermées par défaut. Ne pas fusionner, déployer, changer les droits ou faire un essai facturé. Prochain contrôle requis avant toute ouverture, comparer la recette métier à des relevés indépendants puis revoir les limites, la confidentialité et les preuves du SHA final.

<!-- cloture-16 -->
## 16 décembre 2026 · Contrôle final local des offres

Ce contrôle complète la première passe ci-dessous. Le script SQL distinct des sept migrations vérifie désormais la définition complète avant et après intervention, y compris au rejeu. Un commentaire identique dans un autre corps est refusé. SQL exact en UTF-8 LF de SHA-256 `36f15cc3558d31db75a0fd2555d7922aec501223239b1fa1624b7b98bebfb917`. Deux clones synthétiques PostgreSQL 17 aux profils commercial et workspace ont validé le remplacement, le refus, la conservation des abonnements et la réapplication. 14 tests ciblés au vert, build Next complet réussi. Aucun changement de production. La fonction historique y reste active et ne doit pas servir à tester un aperçu. Requalifier le SHA final et obtenir une décision explicite pour le nouveau candidat ainsi que le SQL avant toute application.

Mis à jour le **16 décembre 2026**. Commencer chaque intervention par [AGENTS.md](AGENTS.md), puis par ce handoff.

## Sécurisation de l’aperçu des offres · 16 décembre 2026

**Qualification locale uniquement, production inchangée.** Sur la branche `codex/v138-simulation-lecture` issue de `987aebd8262ec4f0ba92b6eebf83b40e33be9c62`, le dashboard ne propose plus « Simuler une offre ». La Super Administration réutilise un aperçu strictement local des offres Starter, Business et Pro. Les fonctionnalités affichées proviennent du RPC de lecture `list_commercial_access_admin`; la sélection ne modifie ni abonnement, droits, périodes, modèle, quota ou facturation. L’administrateur ordinaire ne reçoit ni lien ni appel de catalogue.

Le fichier de revue `supabase/hotfixes/20261216_neutralize_switch_admin_plan.review.sql` est volontairement hors `supabase/migrations` et hors profils 64 → 71. Il n’a été appliqué à aucune cible durable. Il vérifie la signature unique et l’empreinte de la définition de production, remplace le corps historique par un refus sans DML, retire `SECURITY DEFINER` et révoque l’exécution aux rôles Data API. Son application exige une autorisation séparée, une cible vérifiée, une sauvegarde fraîche et un repli qualifié; ne pas l’intégrer silencieusement aux sept migrations V1.3.8.

Preuves locales : 13 tests Vitest/PGlite ciblés, ESLint ciblé et typecheck réussis. La recette Chromium/Edge sur copie fraîche D: vérifie les trois aperçus sur 1440 px et 390 px, l’absence d’accès administrateur ordinaire, l’absence de débordement et zéro écriture. Aucun build global, aucune CI, aucun réseau distant et aucune mutation d’abonnement dans ce lot. Dossier de recette : `D:/Devisia-suite-20261214/cloture-20261216/simulation/recette`.

## V1.3.8 · Candidat sur isolat

Branche `codex/v138-atelier` issue du SHA V1.3.7 réellement servi. La qualification concerne uniquement le Worker et la base dédiés. Reprendre par les [critères](GOALS.md), l’[avancement](PROGRESS.md), le [plan](PLANS.md) et les [décisions](DECISIONS.md). Aucun changement de production, de main, de tarifs ou de droits réels. Garder les fournisseurs IA fermés dans l’isolat.

La [PR #37](https://github.com/crashboom34/devisia/pull/37) cible la branche de #36. Relire la tête, la CI, la version du Worker privé et le registre avant toute reprise. Le [protocole de qualification et de repli](docs/operations/DEVISIA_V138_QUALIFICATION.md) distingue le jalon historique à 70 de la cible à 71. Le [correctif de quota](docs/operations/DEVISIA_V138_QUOTAS.md) conserve le suivi des créations, sans plafond chantier. Ne jamais rejouer une migration présente. Pour une future livraison depuis 64, ne jamais ouvrir l’application entre les versions 70 et 71.

Sur l’isolat, le lecteur historique et l’inspection du catalogue par le super-administrateur ont été exercés sans appel fournisseur. Sur la production, vérifier les versions des deux fonctions et leurs consommateurs avant l’archivage réversible. L’octroi permanent des trois outils au pilote et l’installation du scanner Windows restent des décisions séparées. Exiger une restauration privée de la sauvegarde fraîche à 64 avec les objets Storage, puis le rejeu privé du delta. Le jeu synthétique qualifie le procédé seulement.

La production demeure à 64 tant qu’aucune bascule distincte n’est autorisée. Garder l’ancienne réservation en attente et les six modèles OpenRouter intacts. Consulter le [dossier IA](docs/ai/DEVISIA_V138_CATALOGUE.md), le [scanner](docs/operations/DEVISIA_V138_SCANNER.md) et la [référence de reprise](docs/operations/DEVISIA_V138_REFERENCE.md). Exiger le reçu externe du SHA final pour conclure sur l’artefact, les captures et les mesures. Un reçu intermédiaire ne suffit pas.

## V1.3.7 · Centre de gestion commerciale · 13 décembre 2026

**V1.3.7 en production depuis le 13 décembre 2026 à 17 h 31, heure de Paris.** [Devisia](https://devisia.piecolorama.workers.dev) reçoit 100 % du trafic sur le Worker 40620e40-f405-4272-b5e4-f333e7e53789. SHA `085bbd74a85c986c6ee833dc80c4c8614694d46d`, branche `codex/v137-commercial-control-center`, [PR #36 en brouillon](https://github.com/crashboom34/devisia/pull/36), [CI 49123970566 réussie](https://github.com/crashboom34/devisia/actions/runs/49123970566). Aucun achat ni fusion dans main. Les reçus détaillés de bascule restent chez le propriétaire.

La sauvegarde intégrale du 13 décembre à 17 h 04 a été vérifiée par le propriétaire puis restaurée sur un clone privé avant la transaction 61 → 64. Les deux copies locales chiffrées ont été relues. La clé de récupération reste séparée et sous contrôle du propriétaire. Un transfert exige une autorisation spécifique sur le fichier, son empreinte et la destination.

Le 13 décembre 2026 à 14 h 52 à Paris, le propriétaire authentifié et seul super-administrateur a été vérifié sur l’entreprise pilote. Les quatre droits Plans, affinage, achats et maquette 3D ont été reconduits **sans expiration** via le RPC V1.3.6. Quatre événements d’audit, aucun autre bénéficiaire, modes et abonnements inchangés. Cette décision remplace toute échéance pilote mentionnée dans les notes historiques. Aucune autre autorisation de modification de production.

- [Catalogue et matrice](docs/product/DEVISIA_V137_CATALOGUE.md) · [Exploitation, PR et repli](docs/operations/DEVISIA_V137_COMMERCIAL.md) · [Dossier local de qualification](D:/Devisia-v137-qualification/ALL_IN_ONE.md).
- Le centre remplace les contrôles du panneau `/admin/beta`. La page `/pricing` présente les droits de l’entreprise et les avantages. Le serveur conserve le dernier mot sur les permissions, le mode technique, les dates, les dépendances et la réservation IA. Les capacités distantes non qualifiées restent fermées.
- Transaction 61 → 64 appliquée dans l’ordre `20261213130000`, `20261213131000`, `20261213160000`. Profil `candidate_commercial_v1_3_7_batch`. Ne pas rejouer le SQL. Phase financière 2 et numéro de duplication de l’isolat exclus. Contrôle final des rôles, droits, devis et journaux. Les quatre droits restent effectifs et sans expiration pour le seul pilote.
- Edge de production avec finalize-estimate v7, generate-estimate v48 et refine-project v14. JWT conservé, neuf autres fonctions inchangées. En cas de repli autorisé sur le Worker V1.3.6, conserver la base 64, les vérifications de finalisation et le canal audité du guide. Le scanner local était arrêté avant la fenêtre et reste à démarrer pour les imports. Les entrées ci-dessous décrivent les états antérieurs.

## Historique de la bascule V1.3.6 · 13 décembre 2026

**GO production. Reprise des saisies annoncée le 13 décembre 2026 à 12 h 15, heure de Paris.** La production autorisée était alors [Devisia V1.3.6](https://devisia.piecolorama.workers.dev) sur le Supabase historique. Rapport et preuves · Procédure et repli. Les mentions antérieures de production Vercel décrivent la situation avant bascule.

- SHA `f677b9f2b347f7a35dc8b9a17927d86e8348eb53`, CI 49092352824 verte, PR #34 en brouillon. Aucune fusion dans main, aucun achat. [Version bcd4a1af-d5ac-46fb-9270-a0460952fa1a à 100 %](D:/Devisia-bascule-20261213/worker-verified.json). Auth Cloudflare, connexion propriétaire et deux retours de test vérifiés. Vercel V1.2 disponible pour le repli.
- [Sauvegarde de fenêtre et journal](D:/Devisia-bascule-20261213/ETAPES.md). ZIP chiffré vérifié dans le Drive privé après accord distinct. [Registre 61 et intégrité](D:/Devisia-bascule-20261213/constat-121359.json), [7 Edge et 5 corps historiques conformes](D:/Devisia-bascule-20261213/edge/publication-edge-complete-20261213T105204Z.json). Ne pas rejouer le SQL. Ne jamais restaurer une archive sur la production.
- L’échéance initiale du pilote a été remplacée par les quatre droits sans expiration indiqués ci-dessus. Révocation et rétablissement vérifiés. Scanner local à relancer après redémarrage, sans service permanent. PDF de test sain conservé, EICAR et fichier malformé rejetés et purgés. Aucune autorisation de transfert de plan professionnel, d’appel IA, d’extension du pilote, de réactivation de llm-proxy ou de phase financière 2.
- [Surveillance sur 30 minutes](D:/Devisia-bascule-20261213/surveillance-finale.json) sans 5xx ni interruption CPU ou mémoire observée. POST Plans P95 8 ms sur 6 requêtes. Connexion P95 23 ms sur 10 observations. Suivi local de lecture les 14, 15 et 16 décembre à 11 h 30. Vérifier CPU, erreurs, ingestion, Auth, file et scanner avant toute décision d’élargissement. Tout élargissement requiert un nouvel accord.

## Préparation définitive V1.3.6 · 13 décembre 2026

**GO pour demander l’autorisation de bascule. Production inchangée.** Voir le [rapport de décision](D:/Devisia-livraison-20261213/RAPPORT.md) et la [procédure de bascule et de repli](D:/Devisia-livraison-20261213/BASCULE.md). La V1.2 reste en service. Les consignes et preuves du 12 décembre ci-dessous constituent l’historique.

- [#35](https://github.com/crashboom34/devisia/pull/35) a été intégrée exclusivement dans [#34](https://github.com/crashboom34/devisia/pull/34), toujours ouverte en brouillon. [CI 49092352824](https://github.com/crashboom34/devisia/actions/runs/49092352824) réussie au SHA `f677b9f2b347f7a35dc8b9a17927d86e8348eb53`. Arbre Git identique à `51cf6bd`, source du Worker de qualification `f4ab82db-73d3-46dc-879c-e74e78f148b6`. Aucun déploiement Vercel du SHA consolidé. Ni fusion dans main ni publication du Worker définitif.
- [Manifeste](D:/Devisia-livraison-20261213/migrations/MANIFESTE-MIGRATIONS.json) de 48 à 61 versions. Garder la version Git de duplication `20261212165529`, sans rejouer son alias sur l’isolat, sans repair ni phase financière 2. Uniquement les [sept sources Edge contrôlées](D:/Devisia-livraison-20261213/edge/VERIFICATION.md). Interdire les paquets simulés de l’isolat.
- [Scanner Windows quotidien](D:/Devisia-livraison-20261213/scanner/RAPPORT.md) validé sur deux témoins synthétiques après redémarrage. Broker et droit Beta pilote rétablis, moteur arrêté. Profil production préparé hors ligne. Les quatre écritures de qualification ont consommé 2 à 5 ms CPU. Aucune conclusion d’endurance.
- Kit rétabli avec SHA-256 .NET et console PowerShell 7. Clé privée chiffrée sur le support personnel F:, sans écrasement. Les archives du 9 et du 13 ont été déchiffrées avec cette clé. Ne pas recréer la paire. La [sauvegarde du 13 à 09:45:57 UTC](D:/Devisia-livraison-20261213/sauvegarde/paquet.json) a été [restaurée](D:/Devisia-livraison-20261213/sauvegarde/restauration.json) sur le clone isolé PostgreSQL 17.6. [Rejeu validé](D:/Devisia-livraison-20261213/sauvegarde/repetition-migrations-02.json) de 48 à 61, 4 657 lignes d’origine conservées, 30 événements d’audit rapprochés, zéro écart financier. PostgreSQL et VM arrêtés.
- Avant la prochaine fenêtre, exiger l’autorisation explicite, renouveler la sauvegarde après suspension coordonnée des écritures et vérifier le déchiffrement. La disponibilité du paquet après perte du PC n’est pas démontrée. La procédure précise les contrôles Auth, Edge et quotas encore dépendants de la cible réelle. Aucun envoi cloud de sauvegarde sans accord distinct. Aucun changement de main, de clé historique ou de droits d’autres entreprises.

## Correctifs V1.3.6 · 12 décembre 2026

**Qualification uniquement.** [PR #34](https://github.com/crashboom34/devisia/pull/34) et [PR #35](https://github.com/crashboom34/devisia/pull/35) protègent main et leurs deux branches contre une publication Vercel. Aucune fusion ou bascule. Conserver le projet de production et les deux fonctionnalités IA documentaire et architecture fermées.

- Duplication. La RPC omettait l’adresse client et les options. La migration additive `20261212165529` reprend aussi l’adresse du chantier et les conditions applicables. Le nouveau profil `candidate_plans_v1_3_6_quote_documents` ajoute une version aux 60 historiques. Depuis V1.2, le delta attendu passe à 13. Ne jamais inclure la phase financière 2. Avant application, requalifier le delta sur une copie fraîche et contrôler les droits et les devis acceptés.
- Cloudflare. Une page de chargement précompilée sans données conserve les URL chantier et devis. Un routeur Worker exécute les handlers Plans communs après le garde de qualification, avec le JWT utilisateur, les contrôles métier et des réponses privées. Les autres routes passent par OpenNext. Les empreintes de build et la version hébergée se vérifient via `/__qualification/version` derrière le garde. Le build cible utilise `npm run cf:build`. Lint restreint aux sorties générées et copies OCR du manifeste pour les nouvelles exclusions. Corrections ciblées Terser et minimatch dans le lockfile.
- Preuves à consulter avant toute décision, [dossier opérateur](D:/Devisia-cf-fixes-20261212/RAPPORT.md). Comparer le SHA du run Actions et le reçu du Worker effectif. La campagne du matin ci-dessous est le point de comparaison. Ne pas la présenter comme qualification de cette nouvelle tête. La clé de récupération définitive reste sous le contrôle exclusif du propriétaire.

**Résultats et point de reprise.** La duplication depuis un brouillon et un devis accepté est vérifiée jusque dans les PDF sur ordinateur et mobile. Le SQL du fichier et celui enregistré sur l’isolat sous le numéro automatique `20261212171405` ont la même empreinte. Ne pas réappliquer sous le second numéro. Deux imports neufs ont abouti avec le moteur ClamAV portable, le document malformé est refusé. Broker et droit temporaire restaurés. La VM de scan historique ne démarrait pas correctement, vérifier le consommateur retenu avant activation. OCR, métrés, volume, registre, affinage, achats et brouillon vérifiés. Génération via Edge avec le seul fournisseur simulé sur trois offres, 12 réservations fictives, aucune dépense. Arrêt d’urgence rétabli. Ne jamais promouvoir les fonctions de simulation de l’isolat.

La [CI de ca016ad](https://github.com/crashboom34/devisia/actions/runs/49002605384) et le Worker de qualification `2e41f57b` ont permis d’isoler le dernier dépassement. Sur 603 appels, le chantier mixte passe à 2 ms de P95 CPU, la capacité à 7 et le suivi à 8. L’instantané est à 5 ms en série, 16 en rafale, 13 au total. Pour le résultat du regroupement des lectures, consulter le [rapport final](D:/Devisia-cf-fixes-20261212/RAPPORT.md) avec son SHA, son reçu et sa CI. Avant de calculer les empreintes, inclure le cache de prérendu via `opennextjs-cloudflare populateCache local --env qualification`. Garder la V1.2 en service. [Bascule et repli préparés](D:/Devisia-cf-fixes-20261212/BASCULE.md).

## Décision avant correctifs · 12 décembre 2026

**NO GO production.** Cible choisie sous réserve de qualification, Cloudflare Workers Free sur `devisia.piecolorama.workers.dev`, disponible au contrôle et non réservée. V1.2 reste sur Vercel avec le même projet Supabase. Aucun changement de production, de clé historique ou de facturation. Budget engagé 0 €. L’analyse IA documentaire et les rendus architecturaux restent fermés.

- **Git.** [PR #35](https://github.com/crashboom34/devisia/pull/35) en brouillon vers la branche de [#34](https://github.com/crashboom34/devisia/pull/34), base `55f11ec`, tête `0927648287dd5ed2aa120d17fef979e974f49deb`. [CI manuelle réussie](https://github.com/crashboom34/devisia/actions/runs/48986623526) sur cette tête, 457 Vitest, 70 Deno, 46 Python, typecheck, lint, Chromium, Next, OpenNext et audits. npm signale une vulnérabilité faible et quatre modérées. Les 468 erreurs locales viennent des fichiers générés. Correction ESLint locale hors SHA, 0 erreur et 4 avertissements après build. Intégrer le garde Vercel de #35 avant toute fusion de #34 vers main.
- **Recette.** Worker `cf7432d6`, SHA serveur non attesté. Auth, renouvellement simulé, refus après révocation, accès Beta, isolation, édition du devis et PDF contrôlés. Le lien e-mail reste non vérifié. Affinage classique et génération simulés à la frontière Edge. La copie perd l’adresse client. Le nouveau PDF reste en quarantaine, le broker étant rattaché à l’entreprise de qualification du propriétaire. Sur PDF déjà validé, métrés manuels, rapprochement, registre, affinage sans IA, achats et transfert réussis. OCR, métré automatique et 3D complets en démo Cloudflare uniquement.
- **CPU.** Relecture des 420 événements d’endurance, P95 chantier 20 ms et 109 au-dessus de 10 ms. Lectures Plans autorisées P95 de 95 à 123 ms en série mixte. Cinq mutations sur six au-dessus de 10 ms. Aucune interruption observée. Le profil local confirme le coût du chargement Next.js. Les journaux hébergés ne permettent pas de classer chaque requête à chaud ou à froid.
- **Reprise.** Archive du 9 décembre à 20 h 58 UTC intacte. Contrôle en lecture du 12, 48 migrations, sept fonctions et onze compteurs concordants, sans preuve d’identité ligne à ligne. Clé définitive sous garde du propriétaire et sauvegarde fraîche avec enveloppe indépendante à vérifier avant bascule.

**Prochaine action.** Organiser une qualification ClamAV sur pilote synthétique sans toucher aux données du propriétaire, corriger la copie du devis avec profil SQL réévalué, tester le fournisseur simulé derrière la fonction et mesurer une optimisation du rendu chantier. Exiger une CI et une publication de qualification traçables au même candidat, puis réexaminer le GO. Aucune fusion, modification Auth ou migration de production sans accord. Les sections antérieures sont historiques. [Rapport opérateur](D:/Devisia-cf-final-20261212/RAPPORT.md) · [Procédure et repli](D:/Devisia-cf-final-20261212/BASCULE.md) · [Kit propriétaire](D:/Devisia-cf-final-20261212/recovery/FICHE-PROPRIETAIRE.md).

## Plans et métrés V1.3.6 · contrôle documentaire local

Le candidat local fait passer les imports par une file de quarantaine PostgreSQL. Un worker sortant récupère une réservation isolée par entreprise, contrôle l’objet avec `clamd` et rend un verdict authentifié. L’Edge vérifie l’empreinte sur l’objet Storage et sa structure avant finalisation. L’interface montre la progression et maintient l’accès au chantier pendant l’attente. Le [dossier d’exploitation](docs/operations/DEVIZIA_V136_ZERO_COST.md) décrit les quotas, le démarrage manuel, le delta de migration et le repli. Le projet de production reste refusé par le garde de cible.

Le scanner chaud a traité neuf fichiers représentatifs sans timeout et vingt petits PDF avec un P95 de 15,77 ms. Le parcours synthétique Storage privé, file PostgreSQL, worker `clamd` et broker dans Supabase Edge Runtime 1.79.2 a validé le PDF à deux pages et son empreinte exacte. Un fichier invalide a déclenché le rejet et la purge. Le lanceur Windows via SSH local regroupe les commandes d’exploitation. Le worker atteint 120 s entre interrogations quand la file est vide et peut rejouer une fois un reçu ambigu sans rescanner.

Le compte Vercel utilise Hobby et le frontend professionnel de qualification est servi localement. Le garde Git de la branche Plans empêche la Preview automatique.

**Qualification hébergée à 0 € du 9 décembre 2026.** Le projet Supabase Free `devizia-v136-qualification` (`vibvekzkhadsiabfvhkp`, eu-west-1) a été créé pour la qualification seule. La production `fwuwzoxanrmsobwfnbxe` et les anciens projets n’ont pas été modifiés.

- **Candidat.** Le profil de 59 versions de `6e7f33c` a été installé sans la phase financière 2 (`20261123140000`). Six fonctions Edge proviennent exactement des sources de ce SHA. Le bucket privé `project-plans` est limité à 20 Mio. Le fournisseur OpenAI est désactivé, l’arrêt d’urgence IA est actif et aucun appel modèle n’est enregistré.
- **Défaut bloquant corrigé.** La recette a révélé un défaut du candidat : toutes les RPC d’administration Beta échouaient en 42883. Elles appelaient `public.is_super_admin(uuid)`, alors que la production ne définit que `is_super_admin()`. La fixture de test masquait cet écart. La migration `20261209120000_beta_admin_production_super_admin_helper` corrige l’appel. Un test PGlite reproduit l’helper de production. L’isolat est passé à 60 versions et le profil `candidate_plans_v1_3_6` a été mis à jour.
- **Publication.** Les commits `09a38f5`, `d15144f` et `bd2228c` ont été poussés en avance rapide sur `codex/v13-plans-metres`, la branche de la PR #34. La CI 48331401329 a réussi sur `bd2228c`. Le profil `candidate_plans_v1_3_6` compte 60 versions, contre 48 en production, soit 12 migrations candidates. L’isolat contient ces 60 versions, sans la phase financière 2. La PR reste en brouillon et n’est pas fusionnée.
- **Recette finale.** Après le renouvellement du secret, la recette connectée a passé 112 contrôles : les 111 précédents et un vidage préalable de la file. Elle couvre l’administration Beta, l’isolation des deux entreprises, le worker sur fichiers sain, infecté et malformé, la révocation, l’empreinte du devis historique accepté et l’IA documentaire non déployée. Reçu : `hosted-qualification-20261209T1538-postrotation-e.json` dans `D:\Devisia-v136-qualification-preuves`. Le script de recette est désormais rejouable : vidage de file et version d’affinage lue avant l’appel. La Beta reste accordée à la seule entreprise pilote synthétique jusqu’au 23 décembre 2026, 15 h 38 UTC.
- **Accès temporaires.** Sur l’isolat, `devizia_qual_migrator` est en `NOLOGIN`, avec une limite de connexion à 0, sans mot de passe ni droit, et sans session. `devizia_qual_ops.run(text)`, une fonction `SECURITY DEFINER` qui exécute du SQL arbitraire, n’est plus exécutable que par `postgres`. Les `DROP` ont été refusés deux fois par le garde de l’outil. Ils restent à exécuter par le propriétaire, sans `CASCADE` : voir le [dossier d’exploitation](docs/operations/DEVIZIA_V136_ZERO_COST.md#clôture-de-la-qualification-2026-12-09).
- **Secret machine.** `PLAN_SCAN_QUEUE_TOKEN` de l’isolat a été renouvelé le 9 décembre. Seuls la valeur Edge et le coffre DPAPI du lanceur ont changé ; la nouvelle empreinte Edge commence par `92a0da66`. L’ancien secret et un secret aléatoire reçoivent 401, le nouveau 200. Le worker traite le document sain avec le nouveau secret. Aucune autre clé n’a été modifiée.
- **Erreurs métier.** La route Plans et l’enregistrement d’une connaissance classent désormais les `55000` connus : fermeture ou révocation en 403, proposition périmée ou capacité atteinte en 409, autres cas en 422. Les quatre appels RPC directs observés restent en HTTP 500 côté PostgREST. Leur correction demande une 61ᵉ migration et une décision du propriétaire.
- **Défaut AI Control Center.** `admin_reconcile_stale_ai_reservation` appelle `public.is_super_admin(v_actor)`. Sur le schéma dérivé de la production, l’appel échoue en 42883. Le rapprochement d’une réservation IA périmée depuis `/admin/ai` est donc inopérant, y compris pour la réservation historique de 0,343525 USD. Le correctif additif `20261209140000_ai_reconcile_production_super_admin_helper.sql` et son test PGlite sont commités en local sur `codex/ai-reconcile-super-admin-helper` (`2b96bfa`, worktree `D:\Devisia-ai-reconcile-fix`), issue de `main`. Rien n’est poussé ni appliqué. La lecture directe du catalogue de production a été refusée par le garde de l’outil : l’impact y est déduit du profil de production.
- **Purge.** pg_cron est absent. La réutilisation du worker demande un rapprochement filtré par entreprise, soit une migration et un lot distinct. Jusque-là, l’opérateur lance manuellement le rapprochement chaque semaine.
- **Lanceur.** `D:\Devisia-v136-qualification-run` fournit `Start-Devizia.cmd`, `Statut-Devizia.cmd` et `Stop-Devizia.cmd`, ainsi qu’un raccourci Bureau. Le frontend est servi sur `http://127.0.0.1:3136`, sans service permanent.
- **Compte unique (9 décembre, 17 h 50 UTC).** L’échec de connexion du propriétaire sur `127.0.0.1:3136` est expliqué. Le frontend local vise l’isolat, dont `auth.users` ne contient que quatre comptes synthétiques. Les journaux Auth montrent treize refus `Invalid login credentials` entre 16:09 et 16:53 UTC, et la production n’est pas en cause. L’Auth de production reste la seule source d’identité. L’isolat donne un accès temporaire sans mot de passe par lien à usage unique, sans copie de compte, d’empreinte ou de session. Le script `scripts/plans/send_qualification_magic_link.mjs` refuse la production et n’utilise que la clé publique. Fait à 18 h 45 UTC sur l’isolat seul : Site URL et redirection unique `/dashboard`, compte du propriétaire confirmé (`d16b3dfc…`), entreprise pilote, quatre accès Beta audités jusqu’au 23 décembre, worker rattaché à cette entreprise. Le parcours navigateur est vérifié : chantier, onglet Plans, dépôt synthétique, scan `clean`. Le garde de cible accepte désormais la production avec la seule double confirmation `PLAN_MEASUREMENTS_PRODUCTION_RELEASE`, absente partout. Suites : 439 Vitest, 70 Deno, 13 Python, TypeScript et lint réussis. La sauvegarde de production a été faite le 10 décembre (point suivant). Reste la décision d’hébergement. Voir le [dossier compte unique](docs/operations/DEVIZIA_COMPTE_UNIQUE.md).
- **Préparation de livraison (10 décembre 2026).** Le propriétaire a autorisé la sauvegarde de production en lecture seule et sa restauration locale isolée. Il a accepté que l’entreprise pilote synthétique ne soit plus servie par le worker. Faits, sans aucune écriture en production :
  - Sauvegarde chiffrée du 9 décembre à 20:58:28 UTC : 48 versions identiques avant, pendant et après le dump ; 87 tables, 4 657 lignes, 14 rôles sans mot de passe, 6 comptes Auth ; 0 objet Storage en production ; déchiffrement vérifié.
  - Restauration dans un conteneur PostgreSQL 17 sans réseau : lignes identiques à l’archive.
  - Répétition des 12 migrations de `49db78c` : 48 → 60 versions, phase 2 absente. Toutes les lignes historiques sont identiques ; seuls des ajouts. Comptes, chantiers, devis, devis acceptés, montants, coûts, abonnements et registre IA inchangés. RLS sur les 52 tables publiques ; aucune politique ni aucun droit retiré.
  - Feature Flags fermés par défaut, ouverts pour la seule entreprise du propriétaire, refusés (42501) aux autres entreprises, aux non-administrateurs et à l’anonyme. Révocation effective.
  - Repli scellé : déploiement Vercel `dpl_HrrHECCkwZHx2qrfifsxBTydqfFc` (`0a57103`) et eszip des 7 fonctions Edge de production, dont `generate-estimate` v45 et `refine-project` v11.
  - Worker de production préparé hors dépôt, non activé.
  - Hébergement : Cloudflare Workers Free autorise l’usage commercial. Le build OpenNext de Devisia tient dans la limite de 64 Mio. Restent une route OCR à adapter, le plafond de 10 ms de CPU, non mesurable sans compte, et le changement d’adresse, sujet reporté.

  **GO technique** pour la base, l’Edge et la Beta. **NO GO de publication** tant que l’hébergement du frontend n’est pas décidé. Dépense : 0 €. Voir le [dossier de livraison](docs/operations/DEVIZIA_V136_LIVRAISON.md).
- **Combaillaux.** L’analyse se fait sur `http://127.0.0.1:3136/demo/plans`, localement, sans téléversement ni IA. Le propriétaire choisit lui-même les planches et utilise le classeur comparatif existant. Aucun document professionnel n’a été transmis.

## Plans et métrés V1.3.5 · Beta privée

La PR #34 ajoute le registre réutilisable des ouvertures Fermé, Beta privée et Commercial, la gestion Super Administrateur et le contrôle par entreprise dans les opérations Plans & Métrés. Le mode projet réutilise les faits sans IA sur demande et affiche les volumes d’une planche après confirmation du repère. La livraison reste fermée par défaut. Le [dossier Beta](docs/operations/DEVIZIA_V135_BETA.md) décrit les dix migrations candidates sur le profil V1.2 connu à 48, les fonctions Edge, la durée des liens signés et le repli.

**L’ouverture de l’entreprise du propriétaire reste conditionnée.** Deux PDF synthétiques sains sur trois ont atteint le délai du scanner dans la VM isolée. Qualifier les signatures fraîches, la charge de l’antivirus hébergé, la restauration avec objets et le repli exact V1.2 avant de lever le garde de cible. Préserver le classeur de Combaillaux et commencer par le contrôle local des plans explicitement sélectionnés. La précision professionnelle reste non mesurée.

## Plans et métrés V1.3.3 · qualification du 6 décembre 2026

Le candidat de la PR #34 ajoute le registre versionné des informations du chantier, le rapprochement surface et hauteur, la réutilisation des valeurs compatibles dans l’affinage, la liste d’approvisionnement et le témoin volumique à deux niveaux. Le dossier témoin traite un conflit de coupes, une correction de hauteur et un nouveau brouillon. La migration additive et ses droits sont réservés aux essais locaux. La [recette, le protocole privé et les limites](docs/ai/PROJECT-ENGINE-V133.md) précisent les conditions de qualification. Les plans professionnels et le relevé indépendant du propriétaire restent nécessaires pour mesurer la précision métier.

## Plans et métrés V1.3.2 · qualification isolée

Le lot dérive du candidat V1.3.1 `37cc17543ceadd532b60d6fe52927abe8ab8e285` de la PR #34. Il ajoute l’analyse locale par dossier, la sélection des sources, les contours polygonaux simples et un worker ClamAV pour la quarantaine. Les quantités proposées passent par le parcours existant de validation et de préparation d’un nouveau brouillon. Le dossier et le protocole de contrôle sur plans du propriétaire sont documentés dans [Plans et métrés V1.3.2](docs/ai/PLANS-METRES-V132.md).

La recette locale du 4 décembre a vérifié 91 oracles sur 21 pages de 13 PDF synthétiques. Chromium a exercé le dossier de quatre pages à 1 440 et 390 px, y compris le doublon, le conflit de cotes, la navigation à la page source et le transfert de 18 m² dans un brouillon synthétique. Les preuves sont dans `D:/Devisia-v132-preuves/`. Le module reste réservé à la qualification. La précision sur plans d’architecte reste à mesurer avec un relevé indépendant.

## Production V1.2 et candidat V1.3.1 du 4 décembre 2026

La PR #33 est en production sur `devisia.vercel.app`. Le commit servi est `0a57103aaf78b16b63663fd80a89a0fcff998a96`. La CI de main a réussi ([run 47287614086](https://github.com/crashboom34/devisia/actions/runs/47287614086)). Le registre contient 48 migrations, dont la dernière `20261203143000`. Les 11 sources de `refine-project` v11 correspondent au candidat. Le smoke postpublication confirme le frontend, l'accès du compte synthétique à ses devis, la protection des instantanés et la déduplication. Les 155 devis, dont quatre acceptés, ont conservé leur empreinte hors colonnes additives. Les quatre devis acceptés historiques ont un instantané documentaire nul. L'arrêt global est levé. Le plafond de 30 USD englobe encore 0,343525 USD de réservation antérieure expirée au résultat fournisseur inconnu.

La [PR #34](https://github.com/crashboom34/devisia/pull/34) incorpore ce nouveau main. Le module reste candidat. Les migrations locales de réconciliation du stockage, des capacités et du préchiffrage sont propres à ce lot. Les propositions automatiques conservent leurs sources, nécessitent une validation professionnelle et alimentent un nouveau brouillon. Cinq lectures réelles de documents synthétiques ont consommé 0,028841 USD au tarif standard. Le protocole, les exemples de coûts et les limites sont décrits dans le [contrat V1.3.1](docs/ai/PLANS-METRES-V131.md). La recette détaillée se trouve dans `D:/Devisia-v131-preuves/ALL_IN_ONE.md`.

La qualification isolée a exercé deux entreprises avec Auth, PostgreSQL 17.6, Storage et Edge Runtime. Un métré géométrique de 20 m² validé par le membre a créé un brouillon inactif avec 25 m² à approvisionner et 8 heures de pose selon ses hypothèses. L’autre entreprise n’a obtenu aucun aperçu. Une seule des deux demandes simultanées a obtenu la dernière place en quarantaine. La purge a traité quatre imports abandonnés et la suppression d’un document libre a invalidé son ancienne URL. La migration isolée `20261204210000` reprend aussi un reçu de purge si le chemin exact de l’objet subsiste au catalogue.

Le corpus synthétique comprend 12 PDF, 17 pages et 73 résultats de référence concordants. ClamAV a analysé les 12 PDF sans détection. Avant une ouverture commerciale, restent à qualifier le traitement antivirus dans le service d’import, l’effacement d’une source liée à un devis, l’exploitation de la purge planifiée, la précision sur plans réels et le taux de correction professionnelle. La PR brouillon conserve le lien vers la Preview du candidat et sa CI.

Les sections suivantes conservent les étapes de qualification antérieures.

## V1.2 — parcours chantier et devis, candidat du 4 décembre 2026

Le lot B se relit au-dessus de la branche du lot A et de la fusion de la PR #32 sur `main`. Il réunit le dossier chantier, la navigation dans les questions, la correction versionnée d’une réponse sans nouvel appel au modèle, le chiffrage par lots et le document commercial A4. Le PDF utilise les données commerciales du devis. Les coûts internes et la rentabilité restent dans la vue métier. La configuration documentaire est rattachée à l’entreprise et les conditions propres au devis ont priorité.

Le tableau conserve maintenant l’intégralité des intitulés et descriptions, y compris en édition multiligne auto-ajustable. Les données restent séparées. La même information est conservée dans l’aperçu client et le PDF. Les tests couvrent des intitulés de 50, 150 et 500 caractères. Le 4 décembre, TypeScript, le lint ciblé, le build Next.js et les 337 tests applicatifs passent. La suite complète a été rejouée en série après sept expirations liées à la concurrence locale.

La migration candidate `20261203143000_organization_quote_document_settings.sql` ajoute les réglages documentaires, les champs de devis et leur conservation à l’acceptation. Elle est validée sur une restauration PostgreSQL 17 du profil de production à 47 migrations. La sortie contient 48 migrations, les 4 devis acceptés et les 2 834 lignes publiques hors nouveaux champs restent identiques, les 13 nouvelles colonnes sont nulles sur l’historique, et les contrôles RLS, instantané, acceptation et immutabilité passent. Reçu privé : `D:/Devisia-finalisation-preuves/restauration/migration-qualification.json`. Son application en production reste soumise à un accord distinct. Le plan de livraison ciblé est dans [DEVISIA_V1_2_RELEASE.md](docs/operations/DEVISIA_V1_2_RELEASE.md).

L’inventaire Supabase en lecture seule montre que `refine-project` est encore en production en v10 avec 11 fichiers, sans le contrat `body.corrections` ni `reviseAnswers`. La PR #33 modifie uniquement cette fonction Edge et `_shared/btp-refinement.ts` dans sa fermeture de dépendances ; elle exige donc une publication ciblée de `refine-project` avant le frontend, après autorisation de production explicite. Le paquet v10 de repli est archivé dans `D:/Devisia-v12-ouverture/edge/postdeploy/` : empreinte eszip compressée `8a1db430bf726034fe7728adf577b3bc8e3a1b2f008d4457384a4f8e4cb8f79e`, SHA-256 brut `185e816e58c98c97e6753ecaf1228a2e1c26db2a464d49d0e4fc67f629e84d0c`. Le paquet v9 du répertoire parent n’est pas le repli attendu.

La correction a été rejouée le 4 décembre sur le véritable handler Deno avec Supabase simulé et réseau limité à la boucle locale : HTTP 200, version 7 → 8, fait obsolète retiré, puis rejeu périmé refusé en HTTP 409. Une seule sauvegarde, zéro appel fournisseur et zéro requête inattendue sont observés. Reçu : `D:/Devisia-v12-preuves/refine-handler/handler-qualification.json`. Aucun runtime ou déploiement de production n’a été appelé.

## V1.3 · Plans & Métrés · candidat isolé du 4 décembre

Branche `codex/v13-plans-metres` issue de la fusion de la PR 32 (`eba0a12`). Les changements de présentation du devis restent dans la PR 33. Cette branche a son propre MVP et sa propre démonstration `/demo/plans`. La [PR 34](https://github.com/crashboom34/devisia/pull/34) rassemble ce candidat. Le parcours métier couvre le document versionné, la calibration par page, le métré revu et la proposition de nouveau brouillon à chiffrer. Les droits documentaires sont fermés par défaut. Les migrations locales `20261204120000` et `20261204133000` et les fonctions Edge documentaires attendent une autorisation de production distincte.

La lecture d’extraits passe par Responses API et la passerelle budgétaire existante. Les essais utilisent un fournisseur simulé. La lecture authentifiée du catalogue a confirmé Luna, Terra, Sol et des modèles GPT Image ; la mission n’a consommé aucun appel fournisseur payant. Les scans restent mesurables après calibration. L’étude IFC hors ligne retrouve 24 m² et 4,8 m³ sur le témoin. La rotation, le zoom, la visibilité du niveau et la sélection ont été exercés sur son GLB. Le rapport consolidé et la vue autonome sont conservés dans le dossier opérateur `D:/Devisia-finalisation-preuves`. [Architecture, coût et périmètre des traitements](docs/ai/PLANS-METRES-ARCHITECTURE.md).

La Preview synthétique a été exercée au navigateur sur le parcours 24 m² → validation → lot et nouveau brouillon. Une deuxième recette ouvre les deux niveaux, relève les deux portes, bloque deux cotes contradictoires et garde les pages sans échelle en validation manuelle. L’historique connecté affiche les analyses terminées de l’utilisateur pour la version courante. Le bucket privé réserve signature, lecture et purge aux services après vérification des droits du demandeur. Avant une ouverture à des clients, rejouer la chaîne connectée avec un projet de qualification disposant des services Storage et Edge, organiser la purge des imports abandonnés et demander l’accord sur le lot à ouvrir. Le projet de production est refusé par les fonctions documentaires.

## Admissions IA ouvertes le 3 décembre 2026 à 21 h 11, heure de Paris

Le propriétaire a autorisé l’ouverture à toutes les entreprises éligibles. La production a levé l’arrêt global à 20:11:49 UTC. Les 65 règles, les affectations Luna / Terra / Sol, les alertes et les plafonds sont identiques à la configuration commerciale qualifiée. Le plafond global bloquant reste de 30 USD. Le registre contient 47 migrations et le proxy historique reste en maintenance HTTP 503.

Une seule génération synthétique en production a utilisé GPT-6.2 Sol via OpenAI direct. Le brouillon de cinq postes inclut la quantité demandée de 12 m². Les totaux vérifiés sont de 342,00 € HT et 410,40 € TTC. La réservation et le créneau mensuel sont finalisés. Le coût calculé est de 0,012200 USD pour 2 312 tokens, soit 0,041034 USD de recette cumulée. Le rapprochement porte sur le devis et le journal persistants. Les preuves privées comprennent l’empreinte du chantier réel relevée avant ouverture et le rapprochement après la fenêtre.

La [PR 32](https://github.com/crashboom34/devisia/pull/32) livre les messages d’erreur et la protection des nouvelles tentatives. Les trois sources Edge du lot sont en production aux versions 45 pour la génération, 10 pour l’affinage et 15 pour la régénération. La version 8 du proxy reste neutralisée. Les trois paquets précédents ont été récupérés. Une sauvegarde chiffrée locale couvre le profil à 47 migrations.

Le rapport opérateur `D:/Devisia-v12-ouverture/ALL_IN_ONE.md` rassemble le SHA réellement servi, les résultats des 30 premières minutes, le contrôle du prochain jour ouvré et les reçus de retour arrière. La [PR 33](https://github.com/crashboom34/devisia/pull/33) et sa [démonstration synthétique actuelle](https://devisia-fxma88lkv-alexs-projects-8cfc52b5.vercel.app/demonstration.html) attendent la validation visuelle du propriétaire. L’ancienne URL `devisia-rhoq56iqw-…` est historique.

## V1.2 — admission et erreurs IA, 3 décembre 2026

La version V1.1 est en production sur la fusion de la PR #31, commit `10c76b070cc37757291a85dbe1324348d95be760`. Le profil Supabase comporte 47 migrations. L’arrêt d’urgence est actif. Les réservations sont refusées avant le fournisseur. Les 65 règles, les limites par organisation et les plafonds cumulés sont configurés. Le proxy historique reste neutralisé.

Cette branche rend la suspension, les limites et les erreurs d’enregistrement compréhensibles dans le parcours chantier. Une référence de corrélation relie le message à un diagnostic Super Admin. La modification concerne les fonctions Edge de génération, d’affinage et de régénération et leurs clients. La mise en service de la version déjà déployée et la publication de ces corrections sont deux décisions distinctes.

Sur une copie isolée du commit de production, trois générations synthétiques ont créé trois devis. Trois réservations ont été finalisées pour un total calculé de 0,018884 USD. Les modèles observés sont Luna, Terra et Sol pour Starter, Business et Pro. La classification et l’affinage ont également été enregistrés pour les trois offres. Business a conservé la question du modèle. Starter et Pro ont utilisé les questions de secours du moteur métier. Les neuf appels OpenAI totalisent 10 870 tokens et 0,028834 USD calculés. Les neuf réservations sont finalisées et visibles dans l’historique Super Admin. Toute ouverture en production requiert la décision du propriétaire et la surveillance de la fenêtre.

## Centre IA commercial, 2 décembre

**NO GO production.** La PR #31 reste en brouillon sur `codex/ai-control-center-v1`. Le candidat `929bd9d` applique Starter/Luna, Business/Terra, Pro/Sol, un budget global de 30 USD et aucun secours initial. Sol sur Business demande une autorisation explicite. Astra reste au catalogue administrateur. Les 339 tests du candidat, le navigateur et le retour frontend passent en CI. Sur le clone réel, Chromium a exercé le changement Business Terra → Sol → Terra depuis le panneau, avec audit et refus à l’admin ordinaire. Aucun appel fournisseur du 2 décembre.

La sauvegarde fraîche a été restaurée sur PostgreSQL 17. Le prérequis pour `ai_models.updated_at` précède désormais les deux migrations historiques et le correctif commercial. La cinquième migration corrige le retrait du premium via le RPC Super Admin. Le profil de sortie est `candidate_ai_control_v1_1_commercial_final` à 47, sans phase financière 2. La production observée reste à 42. Le déploiement Vercel de référence est `dpl_5Lf1Pkotz4tmkjefMyCiL2reEfi2`, SHA main `a63e1b84`. La version de production de `llm-proxy` reste irrécupérée. [Répétition sur sauvegarde](docs/ai/AI-REPETITION-20261202.md) · [Rapport courant](docs/ai/AI-TEST-REPORT.md) · [Recette](docs/ai/AI-RECETTE-V1-1.md) · [FinOps](docs/ai/AI-FINOPS.md) · [Runbook et opérations restantes](docs/ai/AI-SETUP.md) · [Fermeture Edge](docs/ai/AI-REPLI-EDGE.md)

## Historique du 1er décembre — qualification connectée

Branche `codex/ai-control-center-v1`, basée sur `a63e1b84`. Le nouveau panneau se trouve dans **Administration → Intelligence artificielle** (`/admin/ai`). Les modèles et les droits se règlent en base. Les migrations ciblées `20261201120000` et `20261201120100` ajoutent le contrôle IA puis protègent la version commerciale active lors d’une proposition de devis. Le budget applicatif initial est de 30 USD. Le benchmark isolé possède une limite de phase de 1 USD.

La V1.1 a repris la PR #31 à `5ab52fd`. Le code qualifié est `7a29b46`. OpenAI a listé 103 modèles. Luna, Terra, Sol et Astra ont répondu aux sept cas structurés chacun. Depuis le panneau, une modification de la règle a fait passer la génération suivante de Luna à Terra sans redéploiement. Au total, 31 Responses et quatre lectures fournisseur, pour 0,0459489 USD estimé. La règle de test est restaurée, l’arrêt d’urgence local est actif et le runtime a retrouvé sa configuration sans clé.

**GO qualification isolée. NO GO production immédiate.** Avant ouverture, répéter les deux migrations sur la restauration fraîche du profil à 42 et confirmer la suspension des anciennes fonctions, le retour arrière, le projet OpenAI et les plafonds. Le nouveau profil `candidate_ai_control_v1` attend 44 versions précises et exclut la phase financière 2. La PR reste en brouillon. [Rapport V1.1](docs/ai/AI-TEST-REPORT.md) · [Recette du panneau](docs/ai/AI-RECETTE-V1-1.md) · [Benchmark](docs/ai/AI-BENCHMARK.md) · [Plan de livraison](docs/ai/AI-SETUP.md) · [Simulation](docs/ai/AI-FINOPS.md)

## Production vérifiée le 29 novembre 2026

| Composant | État et preuve |
| --- | --- |
| GitHub | La [PR #26](https://github.com/crashboom34/devisia/pull/26) a été fusionnée à 13 h 09 UTC. Son candidat `992c3fd6fc276780a8d86beed80ae2e600845ddc` et le [commit de fusion](https://github.com/crashboom34/devisia/commit/1b192bf98161c917948ea7f16ea632ae4e2fd5c0) ont le même arbre Git, `8fd21e4d6a267dcf6c9925285cdf01868920abe7`. |
| Vercel | [devisia.vercel.app](https://devisia.vercel.app) sert la fusion `1b192bf`. Le [déploiement Git de production](https://devisia-50nq0u44m-alexs-projects-8cfc52b5.vercel.app) `dpl_D3ejUEeiQQXngip3woaRDxVEkbnh` est `READY`. |
| Supabase | Le [registre du projet de production](https://supabase.com/dashboard/project/fwuwzoxanrmsobwfnbxe/database/migrations) contient 42 versions, dont P0-B phase 1 `20261122120000` puis P1 `20261123130000`. **La phase 2 `20261123140000` est absente et reste interdite.** |
| Recette | Sur le domaine public, comptes de test sur ordinateur et mobile. Devis créé, dupliqué, modifié et accepté, chantier ouvert, heures, dépenses, avenant et capture vérifiés. Refus attendus pour le membre et l’autre entreprise. Les 2 290 lignes publiques antérieures ont conservé leurs valeurs. Le calcul indépendant des quatre chantiers a concordé au centime. |

Les reçus privés du lot sont classés hors Git dans `prod-992c3fd-20261129/`. Le rapport `RESULTATS.md`, le manifeste `empreintes-preuves.json`, les reçus de migration, `fusion.json`, `vercel-ready.json` et `recette/RESULTATS_RECETTE_PRODUCTION.md` permettent de recouper ces observations. Les comptes synthétiques de recette ont été conservés pour leur traçabilité.

## Décisions et historique à conserver

- **22 novembre · P0-A.** Après les instructions de projet (PR #23), la PR #24 a livré les [contrats financiers](docs/architecture/P0_A_CONTRATS_FINANCIERS.md) sur `22333b7`. La lecture du budget par l’écran et par les RPC pouvait diverger en présence de plusieurs versions.
- **22–24 novembre · P0-B.** Le [contrat P0-B](docs/architecture/P0_B_INTEGRITE_FINANCIERE.md) fige le budget v1 et les références. La RPC de résumé financier et les captures utilisent les agrégats complets. Les avenants sont validés sous verrou. Le membre autorisé peut lire les durées. Les finances chantier sont réservées aux administrateurs habilités. L’ancien frontend lit encore des colonnes historiques. Leur restriction demande le retrait vérifié des anciens clients, un retour applicatif compatible et une autorisation distincte. [Runbook P0-B](docs/operations/P0_B_RELEASE_GATE.md)
- **24 novembre · P1.** La [release combinée](docs/operations/DEVISIA_P0B_P1_RELEASE.md) a réuni la branche de la PR #25, le correctif de séquencement et la duplication. La copie crée un brouillon du même projet avec de nouvelles clés de postes. Le rejeu d’une demande réutilise son identifiant. Les montants, remises, coûts manuels et scénario sont conservés.
- **27–29 novembre · Qualification.** La répétition isolée a détecté la récursion RLS `42P17`, puis une erreur de délimitation SQL `42601` et une assertion de test incorrecte. Le candidat final `992c3fd` a passé la répétition sur PostgreSQL Supabase 17 sous Linux, la concurrence sur deux connexions, GoTrue, PostgREST et les deux frontends. La qualification de la phase 1 comptait **190 tests applicatifs réussis et trois exclus**, réservés à la phase 2. TypeScript et build réussis, quatre avertissements ESLint. Rapport privé `linux-verification/qual-992c3fd-20261129/RESULTATS.md`.
- **29 novembre · Sauvegarde avant publication.** La sauvegarde chiffrée de 12 h 51 UTC a été vérifiée par lecture de l’archive. Ses 76 tables, 3 842 lignes, rôles et droits concordaient avec la sauvegarde restaurée intégralement sous Linux. Cette équivalence a servi de preuve de restaurabilité pour la nouvelle archive. La recette et le rapprochement historique ont ensuite été effectués sur la production.

## Références de travail

Le [cahier maître](docs/product/DEVISIA_CAHIER_DES_CHARGES_MAITRE.md) décrit les 22 modules et les priorités métier. Le propriétaire a signalé l’achèvement de l’audit statique préliminaire. L’ordre des prochains lots et l’architecture cible restent à approuver. Conserver Next.js, Supabase, les historiques et l’isolation entre entreprises. Le lockfile fait foi pour les versions du frontend. Les instructions Bolt restent propres à cet outil. Le projet cité par l’ancien guide `APPLY_SCHEMA_INSTRUCTIONS.md` ne correspond pas à la production.

Avant le pointage mobile, revoir les droits sur les coûts salariaux et le lien salarié-compte. Restent à définir les taux datés, la clé de rejeu des dépenses et les contrats de ventilation des tâches et consommations. Les reports de facturation client, de signature, de changement de domaine et de refonte restent en vigueur.

## Prochaine décision

La [PR #27 de stabilisation](https://github.com/crashboom34/devisia/pull/27) a été fusionnée le 30 novembre dans `main@73ece70`. La recette de ce lot est décrite dans la [qualification sous Node 22](docs/operations/SECURITE_DEPENDANCES.md#finalisation-de-la-pr-27-sous-node-22). La section de production ci-dessus décrit le constat du 29 novembre.

L'[issue #28](https://github.com/crashboom34/devisia/issues/28) porte sur la récupération hors du profil Windows initial. Le garde opérateur distingue les 40 versions archivées des 42 versions approuvées pour les nouveaux exports, vérifiées avant, pendant et après la capture. La [fiche de reprise imprimable](docs/operations/RECUPERATION_HORS_WINDOWS.md) décrit la seconde enveloppe, les dépositaires et la vérification d'une future copie manuelle dans Drive ou OneDrive. La garde hors poste reste à établir par le propriétaire.

Le 30 novembre, la copie de l'archive du 29 a été déchiffrée dans un conteneur Linux neuf, puis restaurée sur PostgreSQL Supabase 17. Les empreintes de données concordent pour les 76 tables et 3 842 lignes, et le registre historique comporte les 40 versions attendues. Les reçus détaillés et le paquet réel restent chez l'opérateur.

La [revue des permissions Supabase](docs/operations/SECURITE_SUPABASE.md) et le [protocole de sauvegarde et de surveillance](docs/operations/SAUVEGARDE_ET_SURVEILLANCE.md) restent soumis à leurs décisions respectives. La phase SQL 2 et le script de revue des privilèges exigent des autorisations distinctes.
