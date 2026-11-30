# Fiche de reprise Devisia · PostgreSQL 17

**À imprimer pour le dépositaire.** Renseigner les emplacements sur l'exemplaire privé. Conserver la fiche hors de l'ordinateur qui produit les sauvegardes. Ne pas inscrire de phrase secrète sur cette page.

| Élément à retrouver | Emplacement ou dépositaire |
| --- | --- |
| Support des archives chiffrées, reçu, enveloppe et kit Linux | __________________________ |
| Identité privée de récupération, au format PKCS#8 chiffré | __________________________ |
| Coffre indépendant du secret d'ouverture de cette identité | __________________________ |
| Empreintes indépendantes du reçu, de l'enveloppe et du kit | __________________________ |
| Date de la dernière remise et restauration vérifiées | __________________________ |

## Préparer la remise

1. Choisir un support existant qui restera hors du poste. Préparer un autre emplacement pour l'identité privée chiffrée. Placer son secret d'ouverture sous la garde du propriétaire ou de son dépositaire.
2. Depuis le profil Windows autorisé, ajouter une enveloppe avec la **clé publique** du dépositaire et son empreinte vérifiée par un canal indépendant. La commande refuse de remplacer un fichier existant. Conserver les deux archives et l'enveloppe DPAPI d'origine. [Commandes de création et de vérification](../../scripts/backup/README.md)
3. Copier `database.dump.aesgcm`, `roles.sql.aesgcm`, `receipt.json`, `recovery-envelope.json`, le kit logiciel et cette fiche sur le support d'archives. Le support de secours doit pouvoir fournir Python, la bibliothèque `cryptography`, les outils PostgreSQL 17 et les extensions Supabase. Le paquet qualifié utilise l'image Linux AMD64 `supabase/postgres:17.6.1.025`.
4. Calculer et comparer les SHA-256 **depuis le support remis**. Conserver une empreinte du manifeste de remise côté dépositaire, indépendamment du paquet. Débrancher le support après contrôle.

## Variante sans disque externe · Drive ou OneDrive

1. Dans son compte existant, vérifier l'espace libre et l'accès depuis un autre appareil, y compris le second facteur et son moyen de secours. Utiliser l'interface web pour un dépôt manuel. Créer un dossier privé daté, avec accès limité au propriétaire. [Aide Google Drive](https://support.google.com/drive/answer/2424368?hl=fr) · [Aide OneDrive](https://support.microsoft.com/fr-fr/office/charger-des-photos-et-des-fichiers-dans-onedrive-b00ad3fe-6643-4b16-9212-de00ef02b586)
2. Sélectionner individuellement les **deux archives chiffrées**, `receipt.json` et `recovery-envelope.json`. Ajouter la fiche générique et les outils non secrets vérifiés. Si l'espace disponible ne permet pas de garder l'image, conserver sa référence exacte et son empreinte indépendante pour la récupérer ultérieurement. L'enveloppe contient la clé AES sous forme chiffrée. Garder hors de ce dossier l'identité privée, son secret, la fiche de garde nominative, les sorties SQL et les journaux opérateur.
3. Depuis une nouvelle session, télécharger le jeu complet dans un dossier neuf. Comparer le SHA-256 de **chaque fichier** au manifeste d'origine conservé indépendamment. Rejouer la restauration Linux sur ce téléchargement et enregistrer le résultat, la date et l'emplacement. Conserver la copie locale validée.
4. Confier l'identité privée **chiffrée** à un second dépositaire ou à un coffre numérique déjà disponible, récupérable indépendamment de ce compte cloud et du PC. Conserver sa phrase d'ouverture séparément, par exemple sur papier scellé dans un lieu sûr. Vérifier en privé que le dépositaire peut retrouver l'identité et que le propriétaire peut retrouver le secret après perte du poste. Le compte qui héberge les archives ne doit jamais réunir les trois éléments.

La restauration sur une machine isolée valide la technique. La protection contre la perte du PC devient effective après la vérification du téléchargement cloud **et** du circuit indépendant de récupération de l'identité et du secret. Aucun transfert ni synchronisation ne fait partie de l'exécution locale.

## Reprendre après perte de Windows

1. Démarrer une machine Linux isolée et un cluster PostgreSQL neuf. Charger l'image depuis le support vérifié. Désactiver le réseau du conteneur et le swap. Placer la base d'essai, les fichiers temporaires et les facteurs de déchiffrement sur des volumes mémoire à accès restreint. N'attacher aucun disque de données existant.
2. Comparer le manifeste du support à l'empreinte du dépositaire. Introduire dans la cible le paquet, puis l'identité chiffrée et son secret par des canaux séparés. Fournir le secret à l'invite masquée ou par un descripteur privé. Écarter les arguments de commande, les variables d'environnement et les journaux pour cette saisie.
3. L'outil valide le reçu et les archives, ouvre l'enveloppe RSA-OAEP/SHA-256 et authentifie les deux flux AES-256-GCM en mémoire. Appliquer le [mode opératoire Linux](../../scripts/backup/linux/README.md) aux flux vérifiés. La restauration des rôles sans mots de passe, des extensions Supabase et des métadonnées de base demande l'ordre précisé dans ce guide.
4. Accepter le test après un `pg_restore` complet et le rapprochement du schéma, des permissions, des fonctions, des séquences et des lignes avec l'archive. Vérifier les versions exactes des migrations **à la date de la sauvegarde**. Une sauvegarde antérieure à P0-B et P1 contient 40 versions. Les nouveaux exports de cette release en attendent 42. Dans les deux cas, la phase 2 est absente.
5. Écrire seulement les statuts, agrégats, empreintes et durées dans un reçu privé. Arrêter le conteneur et libérer les volumes mémoire. Tout écart maintient la sauvegarde en attente d'examen. Une remise en service en production relève d'une autre autorisation.

## Faire tourner l'identité de récupération

Créer une nouvelle identité hors ligne et vérifier son empreinte. Ajouter une enveloppe distincte pour chaque archive à conserver depuis un profil DPAPI encore disponible. Qualifier une restauration avec la nouvelle identité avant de retirer l'ancienne. Si le poste initial est déjà perdu, conserver l'ancienne identité tant que des archives en dépendent. Une copie hors site ne devient opérationnelle qu'après confirmation de la remise du paquet, de l'identité et de l'accès au coffre.
