# Devisia V1.3.8 — catalogue IA et garde-fous

## Périmètre du candidat

Ce lot réorganise le catalogue sans supprimer de modèle, d’usage, de devis ni de référence historique. Il ne modifie aucun abonnement, tarif commercial, droit d’entreprise, plafond FinOps ou routage Starter, Business et Pro.

Routage commercial à préserver :

- Starter : `gpt-6-luna` exclusivement ;
- Business : `gpt-6.1-terra` au minimum, Sol seulement selon les droits existants ;
- Pro : `gpt-6.2-sol` exclusivement.

Terra ne doit pas être désactivé sur le seul motif d’une absence d’usage récent.

## Catégories et comportement

Le champ additif `ai_models.catalog_category` classe les modèles en quatre groupes :

1. `operational` : modèles actifs au moment de la migration ;
2. `specialized` : modèles inactifs avec capacité visuelle ou audio déclarée ;
3. `experimental` : modèles inactifs en préversion et nouveaux modèles découverts ;
4. `archived` : autres modèles inactifs conservés pour l’historique.

Le classement initial ne change pas `is_active`. Le panneau affiche initialement les trois références commerciales OpenAI et les défauts réellement enregistrés par abonnement. La recherche et les quatre filtres donnent accès au reste du catalogue, six fiches par page. Le classement enregistré détermine les résultats jusqu’à la sauvegarde de la fiche. Un modèle archivé reste lisible par ses références historiques.

Le trigger `guard_ai_model_activation` ne réécrit aucun modèle déjà actif. Pour une nouvelle ligne active ou un passage explicite d’inactif à actif, il exige côté serveur :

- la catégorie `operational` ;
- une disponibilité `available` issue d’une découverte fournisseur et un fournisseur actif dont la connexion a été contrôlée ;
- des tarifs d’entrée et de sortie datés, une source HTTPS, ainsi que les limites de contexte et de sortie ;
- un profil de capacités non vide ;
- un modèle différent de GPT-6.3 Astra, dont l’activation est interdite dans ce candidat.

Une archive active reste également refusée, y compris via le rôle de service. La synchronisation fournisseur :

- n’active jamais un modèle existant ;
- crée toute découverte en `experimental` et inactive ;
- peut actualiser la disponibilité d’une archive, sans la réactiver ;
- marque toujours indisponible et inactive un modèle qui disparaît du catalogue fournisseur.

Pour réutiliser une archive, un Super Administrateur doit la reclasser explicitement, faire attester sa disponibilité par le fournisseur, compléter sa préparation puis enregistrer l’état actif dans une écriture auditée. Cette action reste distincte d’une activation commerciale.

Le rôle navigateur `authenticated`, y compris pour un Super Administrateur, ne peut ni modifier `availability` ou `last_discovered_at`, ni exécuter `DELETE` sur `ai_models`. Le fournisseur est attesté par le chemin serveur et les références historiques ne peuvent pas être supprimées depuis le client.

## Préparation d’un modèle

La simulation du panneau contrôle localement :

- la disponibilité déclarée ;
- la catégorie ;
- les tarifs d’entrée et de sortie, leur date et leur source ;
- les limites de contexte et de sortie ;
- les capacités demandées : sorties structurées, outils, vision et audio.

La simulation n’appelle aucun fournisseur, n’active aucun modèle, ne modifie aucune politique et n’accorde aucun droit commercial.

Un Super Administrateur peut aussi ajouter une entrée manuelle à qualifier. Elle est créée avec `is_active = false`, une disponibilité inconnue et la catégorie `experimental`. Son ajout ne crée aucune politique, liste autorisée ou activation fournisseur. La suppression physique n’est pas proposée.

La [fiche publique GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) ne prouve aucun accès de ce projet. L’inventaire du 13 décembre ne contenait aucune entrée correspondante. Le candidat ne crée donc pas GPT-6.3 Astra et ne l’active nulle part.

## Protection du routage

La migration `20261214103000` contrôle les trois modèles par offre, les listes, les politiques et les nouvelles réservations. Elle s’arrête si les droits initiaux ont évolué. Les deux inventaires ont donné un seul modèle par offre, zéro premium, zéro secours et zéro autorisation Sol sur Business. Une exception Business future exige une décision commerciale distincte. La migration ne modifie aucun droit existant. Les ajustements d’abonnement passent par la RPC auditée, la sélection historique depuis la page Abonnements renvoie au centre IA.

Les contrôles ont relevé en production une fonction Edge `get-user-ai-model` v6 absente du dépôt initial et de l’isolat. Sur erreur du RPC, elle pouvait retourner le modèle actif le moins cher, y compris un ancien fournisseur. Elle présentait aussi des noms obsolètes codés en dur. Aucun appel n’a été trouvé dans le client courant. La relève candidate authentifie la session, limite la RPC à l’utilisateur connecté, exige une réponse unique conforme et refuse le service en cas d’ambiguïté. Elle n’utilise aucune clé privilégiée. **Avant toute désactivation, prouver le remplacement de la v6 ou sa mise hors service sur la cible autorisée et vérifier les consommateurs externes.** La version de production est inchangée.

## Accès directs

La page conserve la route `/admin/ai`. Les liens redondants dans son en-tête ont été retirés ; les accès de la Super Administration continuent d’utiliser les fragments suivants :

- `/admin/ai#modeles` ;
- `/admin/ai#abonnements` ;
- `/admin/ai#consommation` ;
- `/admin/ai#budgets` ;
- `/admin/ai#securite` ;
- `/admin/ai#parametres`.

Le fragment sélectionne l’onglet existant et place la section demandée à l’écran. Les autres onglets et fonctions restent disponibles.

## Correctif du rapprochement des réservations

La RPC appliquée historiquement appelait `public.is_super_admin(v_actor)`, tandis que la production expose `public.is_super_admin()` et contrôle `auth.uid()`. L’appel échouait donc en `42883` avant toute modification d’une réservation.

La migration additive `20261214081000` reprend le corps appliqué avec ce seul changement de signature, puis rétablit les droits d’exécution : `authenticated` seulement, jamais `anon`. Les validations de preuve, l’idempotence, le verrou sur les réglages, les statuts terminaux et la journalisation restent inchangés.

Ce correctif ne rapproche et ne libère aucune réservation automatiquement. Une réservation ambiguë reste bloquée jusqu’à la saisie d’une preuve par un Super Administrateur.

## Candidats à une désactivation ultérieure

Les six modèles OpenRouter suivants restent actifs dans ce candidat :

- `mistralai/mistral-large-2` ;
- `openai/gpt-4.1` ;
- `openai/gpt-4.1-mini` ;
- `openai/gpt-5.6-luna` ;
- `openai/gpt-5.6-sol` ;
- `openai/gpt-5.6-terra`.

Les lectures de préparation n’ont identifié ni politique active, ni préférence active, ni modèle par défaut, ni droit de plan actif, ni événement ou réservation en cours pour ces entrées. Des références historiques existent toutefois dans les devis, journaux d’API, régénérations, audits et anciennes listes de modèles aujourd’hui désactivées. Elles imposent l’archivage, jamais la suppression physique.

Les six recherches cumulées ont compté 11 lignes de listes désactivées, 40 correspondances dans les anciens journaux API, 45 dans les devis, 6 dans les régénérations et 62 dans les audits. Ces sommes de correspondances ne représentent pas des utilisateurs ou des documents distincts. La répétition PGlite `tests/ai-archive-rehearsal-db.test.ts` vérifie le refus avec un lien actif, le classement des six références synthétiques, la préservation des trois modèles commerciaux et des historiques, la résistance à une redécouverte, puis le retour par annulation de la transaction.

Avant toute désactivation effective, répéter sur la cible autorisée et dans une même fenêtre en lecture seule :

1. rechercher les identifiants et libellés dans `plan_ai_policies`, `subscription_tiers`, `subscription_tier_ai_models`, `ai_user_preferences`, l'ancienne table `user_preferences` et les modèles par défaut ;
2. vérifier les `api_keys` encore actives, les configurations système, les listes autorisées même désactivées et les dépendances hors registre courant ;
3. vérifier `ai_usage_events`, `ai_budget_reservations`, les journaux API, devis, régénérations et audits structurés ;
4. comparer la fonction Edge réellement publiée, ses variables de configuration non secrètes et toute configuration non versionnée ;
5. confirmer que les trois modèles commerciaux et leurs politiques restent actifs et disponibles ;
6. produire un état avant intervention avec identifiants, catégorie et état actif dans un dossier de preuve hors Git.

La recette réelle du 14 décembre 2026 sur l'isolat `vibvekzkhadsiabfvhkp` a déjà établi les prérequis suivants : le lecteur refuse sans abonnement, après annulation de l'abonnement et avec un rattachement OpenRouter non admissible ; il répond 200 avec la route commerciale Starter `gpt-6-luna` active. La fonction d'administration refuse l'anonyme en 401 et un utilisateur ordinaire en 403, puis autorise le Super Administrateur QA à exécuter `inspect_catalog` en lecture seule. Ces preuves doivent être rejouées sur la cible autorisée au début de la fenêtre d'archivage ; elles ne valent pas autorisation de production.

L'archivage reste **bloqué** tant que le lecteur à liste blanche n'est pas publié et vérifié en production. L'absence de référence cliente dans le dépôt et l'absence d'appel observé dans sept fenêtres journalières de logs ne prouvent pas l'absence de consommateur externe, dormant ou plus ancien que la rétention consultée. Cette limite doit rester visible dans la décision de mise en production.

Si et seulement si ces contrôles restent conformes et qu’une autorisation distincte est donnée, exécuter une transaction bornée qui place chaque candidat en `is_active = false` et `catalog_category = 'archived'`. Ne toucher ni aux lignes historiques ni aux listes désactivées. Contrôler ensuite le routage commercial, les réservations, les politiques et le journal d’audit avant validation de la transaction.

## Repli

- Avant application : une migration en échec doit laisser la transaction inchangée.
- Après application du catalogue : conserver les colonnes et le trigger additifs. En cas de défaut UI, revenir au code précédent ; les données historiques restent compatibles. Pour annuler un classement, restaurer uniquement `catalog_category` depuis l’état avant intervention.
- Tant que la transaction d’archivage est ouverte, exécuter `ROLLBACK` à la moindre anomalie. Après validation, conserver le modèle inactif si le fournisseur est arrêté ou les métadonnées sont insuffisantes. Une réactivation impose les vérifications courantes et une autorisation séparée. Ne jamais désarmer le trigger ou supposer qu’une ancienne paire de valeurs est restaurable.
- Pour le rapprochement : ne pas réinstaller la définition incompatible. Si une anomalie est constatée, bloquer l’usage du panneau et remplacer la fonction par une définition contrôlée qui conserve l’appel `is_super_admin()` et ses droits actuels.

## Validation attendue

- tests unitaires de simulation et des fragments ;
- test PGlite des quatre catégories, de la conservation des lignes, du maintien des modèles déjà actifs, des droits de colonne, du refus de suppression et des gardes d’activation ;
- test PGlite reproduisant `42883`, puis les refus admin/membre, le succès Super Administrateur et le rejeu idempotent ;
- tests de sécurité du panneau et de la synchronisation ;
- typecheck et lint ciblés ;
- contrôle navigateur desktop et mobile des cinq fragments, filtres, archives, simulation et fonctions historiques ;
- aucune suppression physique, désactivation de production ou requête fournisseur. Le journal de qualification distingue les essais locaux, le déploiement sur isolat et les décisions de production.
