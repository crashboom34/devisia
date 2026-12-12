# Devizia V1.3.5 · Beta privée et livraison coordonnée

## Accès par entreprise

Le registre distingue **Fermé**, **Beta privée** et **Commercial**. Une nouvelle capacité est fermée à l’installation. Une capacité indisponible reste verrouillée dans le panneau. Le mode Beta exige une autorisation explicite de l’entreprise, avec auteur, motif, date d’effet et expiration facultative. Le mode Commercial lit le droit de l’abonnement existant. Aucun droit commercial Plans n’est publié dans ce lot. Les modes et changements d’accès sont audités. Le rôle Super Administrateur existant contrôle la gestion.

Plans & Métrés conserve son interrupteur général côté serveur. Les enfants Affinage, Achats et Volumétrie exigent aussi leur propre ouverture et l’accès au parent. Analyse documentaire IA et Rendus architecturaux restent indisponibles. Le droit Beta donne accès aux outils documentaires locaux dans la Beta. Il ne modifie ni abonnement, ni droits commerciaux IA, ni modèle, ni budget. Les droits projet et rôles s’appliquent en plus. [Migration du registre](../../supabase/migrations/20261206110000_organization_beta_access.sql)

Le panneau se trouve dans **Administration → Accès Beta**. L’onglet du chantier relit la capacité au retour sur la page et toutes les 15 secondes lorsqu’elle est visible. L’API, les RPC, les RLS et les Edge Functions contrôlent l’accès lors des opérations. Le refus reste effectif sur les nouvelles signatures, admissions, validations, écritures métier, propositions et applications de proposition. Les devis existants gardent leurs permissions et leur contenu.

## Parcours connecté

Après import et validation, les sources et métrés peuvent alimenter le registre et un nouveau brouillon. **Reprendre les faits validés des plans** met à jour l’affinage dans Devizia par règles locales, sans appeler de modèle. Les faits concordants, leurs sources et les réponses manuelles sont conservés par le contrat d’affinage. La nouvelle action conserve le contrôle de version. Lors d’un nouveau chiffrage IA, le serveur relit les faits Plans déjà repris. Un refus ou une lecture indisponible les retire de l’entrée de chiffrage, tout en préservant les réponses manuelles et les révisions existantes. Les opérations IA historiques continuent de passer par l’admission centrale.

Le préchiffrage et la liste d’achats conservent leurs calculs et leurs unités. La reprise d’un coût interne exige l’accès Achats et les permissions historiques du coût. Vérifier la date, le fournisseur et le conditionnement avant de l’utiliser. Les coûts internes et les prix fournisseur vérifiés gardent leur provenance.

La vue professionnelle est disponible par planche. Enregistrez le nom et l’altitude du niveau dans son registre. La vue associe uniquement les surfaces et volumes validés dont le contour, le repère page et l’échelle concordent. Les versions et sources restent visibles. Le rapprochement spatial entre planches de niveaux différents demande un repère commun validé. La démonstration conserve son témoin multipage.

## Révocation et objets signés

La révocation retire l’accès aux nouvelles opérations sans effacer les faits, métrés ni devis. Les liens déjà délivrés gardent leur durée propre. Aperçu jusqu’à **600 s** et admission signée jusqu’à **7 200 s** dans le contrat Storage. Une admission préémise vise son chemin en quarantaine et interdit l’écrasement. Elle ne donne aucun droit de finalisation. Après révocation, la purge opérateur reste disponible et les octets déjà copiés restent sous la responsabilité du destinataire.

Pour interrompre immédiatement un accès déjà signé à un objet précis, décider selon les contraintes de conservation de l’objet et de ses références, puis démontrer le retrait effectif de l’objet et la réponse de téléchargement. Une alternative future consiste à servir l’aperçu au travers d’un proxy qui revérifie le droit à chaque lecture. La rotation de secrets et la suppression d’une source référencée relèvent d’une opération séparée. [Liens de lecture Supabase](https://supabase.com/docs/reference/javascript/storage-from-createsignedurl) · [Liens d’admission Supabase](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl)

## Delta exact des migrations

La référence V1.2 connue compte **48** versions. Le delta vers V1.3.5 ajoute les versions ci-dessous, pour **58** attendues, sous réserve d’une relecture du registre réel avant la fenêtre.

| Version | Fichier |
| --- | --- |
| 20261204120000 | `plan_measurement_foundation.sql` |
| 20261204133000 | `plan_ai_registry.sql` |
| 20261204150000 | `plan_storage_reconciliation.sql` |
| 20261204170000 | `takeoff_capabilities.sql` |
| 20261204180000 | `plan_quote_preparation.sql` |
| 20261204190000 | `plan_review_settlement.sql` |
| 20261204200000 | `plan_storage_org_limits.sql` |
| 20261204210000 | `plan_storage_orphan_reconciliation.sql` |
| 20261206100000 | `project_knowledge.sql` |
| 20261206110000 | `organization_beta_access.sql` |

Utiliser les noms complets `<version>_<fichier>` du répertoire des migrations et le manifeste de livraison. L’historique Git contient des migrations hors de ce périmètre. Sélection explicite obligatoire, sans poussée globale, avec exclusion de la phase financière 2 `20261123140000`.

## Préparer puis décider la fenêtre

1. Relever en lecture seule le dépôt, le SHA candidat, la Preview, le registre Supabase, l’alias Vercel V1.2 et les versions Edge. Vérifier le profil attendu et sceller les empreintes des fichiers.
2. Créer une sauvegarde fraîche chiffrée, avec rôles, base et octets Storage. Restaurer en isolé et comparer lignes, droits, identifiants et objets. Sceller le frontend de repli exact et le paquet Edge `refine-project` v11. Le retour frontend de la CI utilise un prédécesseur ancien et ne couvre pas l’alias exact V1.2.
3. Répéter les migrations ciblées dans l’ordre sur la restauration et relever le registre après chaque migration. Contrôler que les devis historiques, acceptés et brouillons conservent leurs empreintes. Déployer l’Edge ciblée dans l’isolat, puis le frontend de qualification. Les six Edge documentaires du delta sont `manage-plan-storage`, `validate-plan-upload`, `manage-plan-measurement`, `reconcile-plan-storage`, `analyze-plan-page` et `analyze-plan-visual`. Vérifier ensemble `refine-project` et `generate-estimate`, qui relit les faits lors d’un nouveau chiffrage. Sceller le paquet de retour de chacune avant remplacement. Les fonctions IA documentaires restent fermées pour le pilote.
4. Qualifier le worker hébergé avec Storage privé, simulation de rapprochement, purge bornée, preuve d’absence de l’objet, durée de conservation et restauration. Le scanner existant exige la boucle locale et un jeton. Garder la référence de production refusée côté backend jusqu’à la validation de cette architecture et à une autorisation distincte. L’interrupteur général et toutes les capacités restent fermés à l’installation initiale.
5. Pour une ouverture ultérieure autorisée, confirmer la cible serveur, ouvrir le verrou général et le mode **Beta privée**, puis enregistrer uniquement l’entreprise du propriétaire, avec motif et échéance si retenue. Ouvrir séparément les seuls enfants qualifiés. Rejouer les refus pour une entreprise du même abonnement et fermer le pilote en cas d’écart. Conserver un reçu de la décision, des contrôles et de la surveillance.

### Retour arrière

Fermer le mode et révoquer les autorisations du pilote. Couper les nouvelles admissions avant de retirer le frontend ou les Edge. Vérifier l’arrêt des nouvelles lectures/authentifications métier, conserver les reçus de facturation et traiter les liens signés résiduels. Préserver tables, audits, métrés et devis. Revenir aux artefacts V1.2 scellés si nécessaire, vérifier les devis legacy et refaire le contrôle de réserve globale. Une restauration des données suppose un accord distinct et le choix d’un point de reprise vérifié. Répéter ce déroulé sur une restauration avant la fenêtre.

## Antivirus et qualifications en attente

La VM isolée a mesuré un PDF sain accepté et deux PDF sains arrivés au délai maximal, sur trois fichiers synthétiques. La concurrence et l’indisponibilité se ferment correctement. Les mesures de la VM ne déterminent pas le débit, le P95 ni la mémoire à la rotation d’un service hébergé. Les signatures quotidiennes avaient environ 64 h lors du test. Qualifier le renouvellement des signatures, un seuil de fraîcheur et un moteur chaud avec des documents synthétiques représentatifs avant d’ouvrir le stockage client.

Première option chiffrée pour un essai synthétique en France, **OVHcloud VPS-2, 8 Go, dès 7,21 € HT par mois**. Vérifier disponibilité, durée, options réseau, supervision et conditions de conservation. Réutiliser le comparatif V1.3.4 pour Hetzner et Scaleway. Le VPS doit s’inscrire dans une colocalisation qualifiée ou une file authentifiée, avec un scanner sans réseau et une voie séparée pour les signatures. [Tarifs OVHcloud](https://www.ovhcloud.com/fr/vps/) · [Mémoire ClamAV](https://docs.clamav.net/manual/Installing/Docker.html)

Les contrôles V1.3.5 utilisent des données synthétiques. Le classeur V1.3.4 reste la référence pour Combaillaux. Le propriétaire désigne les planches et le relevé indépendant avant la recette locale. Écarts et gains restent non mesurés. L’analyse professionnelle commence localement, avec un accord séparé pour le stockage connecté et pour tout envoi documentaire à un fournisseur.
