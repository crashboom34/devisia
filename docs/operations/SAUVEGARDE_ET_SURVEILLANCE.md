# Sauvegarde chiffrée et surveillance

Ce protocole reste manuel. Il ne crée aucune tâche planifiée, option payante, clé ou infrastructure. Les archives, reçus et journaux restent dans un dossier opérateur protégé hors Git.

## Actions quotidiennes

1. Définir l'emplacement opérateur et contrôler l'espace libre.

   ```powershell
   $env:DEVISIA_OPS_ROOT = "<dossier-operateur-hors-git>"
   ```

2. Vérifier en lecture seule la cible `fwuwzoxanrmsobwfnbxe`, TLS `verify-full`, PostgreSQL 17 et les versions du registre contre le dernier état approuvé. Pour cette livraison, la référence est passée de 40 à 42 migrations avec P0-B `20261122120000` puis P1 `20261123130000`. La phase 2 `20261123140000` est absente. Conserver les versions relevées dans le reçu et examiner tout écart.
3. Utiliser le [garde de migrations](../../scripts/backup/migration_guard.py) et sa [référence versionnée](../../scripts/backup/migration_profiles.json). Pour un nouvel export, sélectionner le profil courant approuvé et comparer toutes les versions lues dans le registre. Un registre de même longueur avec une version remplacée doit faire échouer l'export. Le profil historique sert au contrôle des archives antérieures.
4. Lancer l'export manuel.

   ```powershell
   python "$env:DEVISIA_OPS_ROOT\sauvegarde-coffre.py"
   ```

   Le script utilise le coffre Windows, exporte base et rôles sans mots de passe, chiffre en AES-256-GCM, enveloppe la clé par DPAPI et vérifie le déchiffrement. Le code attendu est `0`.
5. Vérifier la présence des deux archives chiffrées, de `key.dpapi` et de `receipt.json`. Comparer les SHA-256 des deux archives au reçu. Fournir au vérificateur privé `verifier_archives.py` les dossiers à examiner, le dossier de sortie et les profils de migrations correspondant à leurs dates. Vérifier le déchiffrement authentifié et la lecture du catalogue, du schéma et des données avec `pg_restore`. Capturer puis éliminer les sorties brutes en mémoire.
6. Vérifier l'intégrité de l'archive contre son **propre** reçu. Comparer ensuite schéma, ACL, rôles et volumes au reçu précédent pour expliquer les écarts. L'activité normale peut changer le nombre de lignes et leur empreinte. Conserver la sauvegarde précédente jusqu'à validation.

7. Ajouter une [enveloppe portable](../../scripts/backup/README.md) pour la clé publique de récupération approuvée. Vérifier son empreinte auprès du dépositaire. Copier les archives chiffrées, le reçu, l'enveloppe, le guide, le logiciel de reprise et l'image Linux sur le support de secours. Relire les empreintes depuis le support final. Conserver indépendamment l'empreinte du reçu, de l'enveloppe et des outils.

Une exécution quotidienne viserait un RPO de 24 heures. Après qualification du flux et consentement spécifique, le Planificateur de tâches Windows pourrait lancer le même export avec le profil opérateur, contrôler le code de sortie, l'âge du dernier reçu valide et les empreintes. Consigner l'heure UTC et le statut dans un journal local et afficher une alerte locale au prochain accès si le contrôle échoue ou si le dernier reçu dépasse 24 heures. Conserver la dernière archive validée en cas d'échec. Cette proposition n'active pas de tâche.

## Rotation et copie de récupération

Après validation de la nouvelle archive, conserver sept sauvegardes quotidiennes et la dernière de chacune des quatre semaines précédentes. Avant toute suppression, produire une liste avec dates, tailles et SHA-256, puis faire relire les chemins exacts. L'archive du dernier test de restauration reste conservée.

Garder l'archive d'origine et `key.dpapi` intactes. Le jeu portable utilise une seconde enveloppe de la même clé AES. Conserver l'identité privée chiffrée séparément du support d'archives et son secret d'ouverture dans un coffre distinct. Deux disques internes protègent contre certaines pannes de disque. La perte de l'ordinateur entier exige que le paquet, l'identité et son secret aient chacun une copie récupérable hors du poste. La [fiche de reprise](RECUPERATION_HORS_WINDOWS.md) décrit la remise et la rotation.

## Restauration isolée trimestrielle

La release a validé une restauration complète dans `supabase/postgres:17.6.1.025`, sans réseau, avec 76 tables, 3 842 lignes et 1 175 entrées de table des matières. Ces nombres décrivent cette preuve. Les prochains contrôles utilisent le reçu de l'archive testée.

Les scripts qualifiés se trouvent, relativement au dossier opérateur, dans `linux-verification/qual-992c3fd-20261129/`. Pour une nouvelle archive, créer un dossier de preuve restreint et adapter uniquement l'entrée d'archive et le transport du conteneur. Conserver l'ordre et les garde-fous suivants.

1. `archive_input.py` vérifie le reçu, les SHA-256 et AES-GCM. Ses appels `pg_restore` capturent stdout. Configurer sa source sur l'archive testée et interdire toute sortie brute.
2. `commencer.py` démarre la cible sans réseau, sans capacités Linux et avec un volume temporaire. Vérifier l'identité de l'image qualifiée.
3. `restore_linux.py bootstrap` initialise la cible. `restore_linux.py restore` vérifie le socket explicite, `listen_addresses=''`, le répertoire de données, `supabase_admin` OID 10, l'absence de tables publiques et les versions requises des extensions. Il remplace le `CREATE ROLE supabase_admin` archivé par un garde de bootstrap, puis restaure rôles et archive en transactions avec arrêt à la première erreur. Cette séquence évite la collision de rôle rencontrée avec une restauration brute.
4. `restore_platform_baseline.py` rejoue l'ordre validé des objets GraphQL, des extensions et des privilèges fournis par l'image. Il vérifie que `postgres` redevient non-superuser.
5. `restore_database_metadata.py` applique à `devisia_restore` les quatre métadonnées de base extraites de l'archive et contrôle la séquence GraphQL régénérée.
6. `verify_rows.py` compare chaque table restaurée aux lignes de l'archive par compte et empreinte, sans journaliser leur contenu. Vérifier ensuite extensions, fonctions, contraintes, RLS, rôles, ACL et registre des migrations.
7. Arrêter la cible et confirmer l'absence d'écoute. Mesurer chaque étape. L'objectif de RTO est 4 heures. Il reste proposé tant qu'un test chronométré ne l'a pas démontré.

Une restauration de production exige une autorisation distincte et un plan de réconciliation des écritures postérieures au point repris.

## Storage

Un export PostgreSQL sauvegarde les métadonnées `storage.buckets` et `storage.objects`, sans les octets des fichiers. [Sauvegardes Supabase](https://supabase.com/docs/guides/platform/backups)

Si l'inventaire en lecture seule révèle des objets, ouvrir une action séparée pour exporter les octets via l'API Storage, enregistrer bucket, chemin, taille et empreinte disponible, puis tester leur restauration. Si aucun objet n'existe, consigner le résultat et ne pas déclencher d'alerte Storage. Le reçu de novembre indiquait `storage_objects: 0`, ce qui ne vaut pas preuve permanente.

## Surveillance et incident

Chaque jour ouvré, examiner Supabase et Vercel avec les fonctions incluses dans les plans actuels. Après un déploiement autorisé, vérifier SHA, deployment ID, état `READY`, alias et erreurs pendant 30 minutes, puis le jour ouvré suivant. Chaque semaine, relever Security Advisor, sauvegardes disponibles et quotas. Les requêtes automatiques répétées de logs restent exclues car elles consomment le quota. [Logs Supabase](https://supabase.com/docs/guides/observability/logs) · [Usage des logs](https://supabase.com/docs/guides/platform/manage-your-usage/logs-query) · [Runtime Logs Vercel](https://vercel.com/docs/logs/runtime)

Ouvrir un incident pour un 5xx persistant, une erreur RPC ou RLS, une divergence financière, un SHA public inattendu, une sauvegarde invalide, une alerte aggravée ou un quota menacé. Noter heure UTC, impact, SHA, deployment ID, registre et request IDs. Exclure jetons et données client. Suspendre les mutations planifiées concernées et vérifier le rétablissement avant clôture.

## Verdicts

| Correction | Verdict |
| --- | --- |
| Sauvegarde quotidienne manuelle | GO conditionnel après paramétrage du garde de migrations et trois exécutions réussies |
| Restauration Linux trimestrielle | GO avec la séquence qualifiée et une archive explicitement sélectionnée |
| Rotation locale | GO conditionnel après mesure de capacité et relecture des suppressions |
| Garde hors poste | Vérifier la remise physique du paquet et, séparément, la disponibilité de l'identité et du secret d'ouverture |
| Sauvegarde des octets Storage | applicable uniquement si l'inventaire trouve des objets |
| Surveillance manuelle | GO, sans planification ni option payante |
