# Sauvegardes PostgreSQL Devisia

Ces modules sont du code opérateur non secret. Les mots de passe, archives,
clés, reçus privés et chemins du poste restent hors Git.

## Envelopper une archive existante

Depuis la racine du kit ou du dépôt, utiliser Python 3.11+ avec les [dépendances](requirements-recovery.txt). Le poste d'origine utilise aussi `pywin32` pour l'ouverture DPAPI. La restauration Linux utilise `cryptography` et l'identité de récupération. Elle ne demande ni compte Windows ni mot de passe Supabase.

1. Créer une identité de récupération sur un environnement de confiance hors ligne. La clé privée RSA est conservée en PKCS#8 chiffré. L'outil demande deux fois la phrase secrète sans écho. Transmettre seulement le fichier public à l'opérateur et noter son empreinte `sha256:…` par un canal indépendant.

   ```text
   python -m scripts.backup.recovery_envelope generate-identity --private-key CHEMIN_IDENTITE_PRIVEE --public-key CHEMIN_CLE_PUBLIQUE
   ```

2. Sur Windows, saisir l'empreinte validée du destinataire et désigner un **nouveau** fichier de sortie en dehors de l'archive d'origine. En PowerShell, définir les quatre variables ci-dessous avec les chemins autorisés et l'empreinte publique. Aucune de ces variables ne contient le secret d'ouverture.

   ```powershell
   python -m scripts.backup.recovery_envelope wrap-dpapi --backup "$source" --recipient "$clePublique" --recipient-fingerprint "$empreintePublique" --output "$paquet/recovery-envelope.json"
   ```

   L'outil vérifie le destinataire avant de solliciter DPAPI. Il authentifie les octets des deux archives avec AES-256-GCM et enveloppe la clé en mémoire avec RSA-OAEP/SHA-256. L'enveloppe est liée au projet, à la date, aux empreintes des archives et aux octets du reçu. Conserver le SHA-256 de l'enveloppe et du reçu côté dépositaire.

3. Copier les deux fichiers `.aesgcm` et le reçu original dans le paquet. Pour un contrôle de déchiffrement seul, utiliser le CLI `verify` depuis un environnement isolé avec la phrase saisie sans écho. Pour une restauration complète et ses contrôles, suivre le [guide Linux](linux/README.md).

   ```text
   python -m scripts.backup.recovery_envelope verify --backup DOSSIER_PAQUET --envelope CHEMIN_ENVELOPPE --identity CHEMIN_IDENTITE_PRIVEE
   ```

Le CLI accepte également un descripteur privé avec `--passphrase-fd`. Le résultat affiche le statut et les libellés d'archives. [Fiche de garde imprimable et copie Drive ou OneDrive](../../docs/operations/RECUPERATION_HORS_WINDOWS.md)

## Fichiers à installer ensemble

- `migration_guard.py` valide la cible TLS et le registre.
- `migration_profiles.json` contient les séquences de migrations approuvées.
- `operator_backup_flow.py` encadre la capture en mémoire avant toute création
  de dossier de sauvegarde.

Les trois fichiers doivent être copiés à côté du script opérateur. Le script
importe `validate_connection_config` et `capture_database_archive`. Il conserve
son mécanisme existant d'obtention du mot de passe et ne le transmet jamais à
ces modules.

## Séquence d'intégration

1. Construire l'environnement PostgreSQL avec le projet et le pooler attendus,
   `sslmode=verify-full`, la CA approuvée et
   `default_transaction_read_only=on`.
2. Appeler `validate_connection_config`. Ce contrôle lie le host, l'utilisateur
   `postgres.<projet>`, la base, la CA, TLS et le mode lecture seule.
3. Fournir à `capture_database_archive` le wrapper `run` existant. Sa signature
   est `run(binary, arguments, input_data=None)` et sa sortie est en octets.
4. La fonction interroge l'identité et la session TLS, puis lit les versions
   avec la requête suivante.

   ```sql
   select version
   from supabase_migrations.schema_migrations
   order by version;
   ```

5. Elle exécute `pg_dump` en mémoire, puis demande à `pg_restore` uniquement le
   flux de données de `schema_migrations`. La séquence contenue dans les octets
   du dump doit correspondre exactement au profil approuvé.
6. Elle relit l'identité et le registre actif après le dump. Un écart avant,
   pendant ou après la capture arrête le flux.
7. Le script opérateur peut ensuite exporter les rôles, chiffrer les octets,
   écrire le dossier et inclure `migration_registry` dans son reçu.

Le profil `production_p0b_p1` contient les 42 versions approuvées, y compris
P0-B phase 1 et P1. La phase 2 figure dans la liste interdite. Le profil
`pre_release_20261129` décrit les 40 versions réellement extraites des archives
antérieures. Il sert à vérifier ces snapshots et ne doit pas autoriser une
nouvelle sauvegarde de la production.

## Contrats d'échec

Le flux s'arrête notamment si le projet, le host, l'utilisateur, la CA, TLS,
PostgreSQL 17, le mode lecture seule, une version, l'ordre ou le nombre de
migrations diffère. Une phase 2 injectée dans le dump après un précontrôle
valide est refusée avant l'export des rôles et avant la création d'un dossier
annoncé comme sauvegarde.

Exécuter les tests sans secret.

```powershell
python -B -m unittest discover -s tests/backup -v
python -B -m unittest discover -s scripts/backup/tests -v
```
