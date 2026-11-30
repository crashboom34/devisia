# Restauration Linux isolée PostgreSQL 17

Ce mode opératoire restaure une archive Devisia portable sans Windows, DPAPI,
connexion réseau ni volume persistant. Il ne s'applique jamais à la production.

## Prérequis

- une machine Linux AMD64 avec un moteur de conteneur et sans swap actif ;
- l'image PostgreSQL 17 qualifiée `supabase/postgres:17.6.1.025`, contrôlée
  contre une empreinte conservée hors du paquet ;
- le paquet `database.dump.aesgcm`, `roles.sql.aesgcm`, `receipt.json` et
  `recovery-envelope.json` ;
- l'identité privée PKCS#8 chiffrée et son secret, conservés séparément ;
- ce dépôt, dont les empreintes ont été vérifiées.

Ne copiez pas `key.dpapi` dans la cible Linux. N'utilisez pas un ancien volume
PostgreSQL. N'inscrivez jamais le secret dans une option de commande, une
variable d'environnement ou un journal.

## Cible jetable

Vérifiez que l'image locale correspond à l'empreinte approuvée, puis créez une
cible neuve. L'option `--network none` retire les interfaces IPv4 et IPv6 sauf
la boucle locale. La racine est en lecture seule et `/tmp` est le seul stockage
inscriptible :

```sh
docker run -d --name devisia-recovery \
  --network none --read-only --user postgres --cap-drop all \
  --entrypoint sleep \
  --tmpfs /tmp:rw,nosuid,nodev,exec,mode=1777 \
  supabase/postgres:17.6.1.025 infinity
```

Créez `/tmp/recovery` avec le mode `0700`. Transmettez séparément, par l'entrée
standard du moteur, le paquet chiffré, les scripts, l'identité chiffrée et le
secret. Ne montez aucun dossier hôte. Chaque fichier transmis doit être créé
avec un `umask 077`. Le secret doit arriver par un tube ou un descripteur privé.
Le dossier du paquet, `recovery-envelope.json`, l'identité, le secret, le
cluster, le socket et les journaux doivent tous rester sur le `tmpfs`.

Exemple depuis le shell **de la machine Linux**, dans le kit vérifié. Définir
`PAQUET` comme le répertoire contenant les quatre fichiers chiffrés et leur
reçu, `IDENTITE` comme le chemin de la clé privée chiffrée et `OUVERTURE`
comme le chemin d'un descripteur ou fichier privé remis par le dépositaire.
Ces variables contiennent des chemins. Le secret lui-même reste hors du shell.

```sh
set -eu
docker exec devisia-recovery sh -eu -c 'umask 077; mkdir -p /tmp/recovery/backup /tmp/recovery/code'
for nom in database.dump.aesgcm roles.sql.aesgcm receipt.json recovery-envelope.json; do
  docker exec -i devisia-recovery sh -eu -c 'umask 077; cat > "/tmp/recovery/backup/$1"' sh "$nom" < "$PAQUET/$nom"
done
tar -cf - scripts/__init__.py scripts/backup/__init__.py scripts/backup/recovery_envelope.py \
  scripts/backup/migration_guard.py scripts/backup/migration_profiles.json \
  scripts/backup/linux/__init__.py scripts/backup/linux/restore_postgres17.py | \
  docker exec -i devisia-recovery sh -eu -c 'umask 077; tar -xf - -C /tmp/recovery/code'
docker exec -i devisia-recovery sh -eu -c 'umask 077; cat > /tmp/recovery/identity.pk8.pem' < "$IDENTITE"
docker exec -i devisia-recovery sh -eu -c 'umask 077; cat > /tmp/recovery/unlock' < "$OUVERTURE"
```

Avant la restauration, vérifiez dans la cible :

```sh
test "$(id -u)" -ne 0
test "$(findmnt -n -o FSTYPE /tmp)" = tmpfs
awk 'NR > 1 { exit 1 }' /proc/swaps
test "$(find /sys/class/net -mindepth 1 -maxdepth 1 -printf '%f\n')" = lo
test ! -e /tmp/recovery/backup/key.dpapi
```

## Déchiffrer, restaurer et contrôler

Choisissez le profil qui correspond exactement à la date de l'archive :
`pre_release_20261129` attend 40 migrations ; `production_p0b_p1` en attend 42.
La version restrictive P0-B phase 2 reste interdite dans les deux profils.

Depuis le shell Linux, lancer la restauration dans le conteneur :

```sh
docker exec -w /tmp/recovery/code devisia-recovery sh -eu -c \
  'python3 -B -m scripts.backup.linux.restore_postgres17 \
  --backup /tmp/recovery/backup \
  --envelope /tmp/recovery/backup/recovery-envelope.json \
  --identity /tmp/recovery/identity.pk8.pem \
  --profiles /tmp/recovery/code/scripts/backup/migration_profiles.json \
  --profile pre_release_20261129 \
  --passphrase-fd 3 3</tmp/recovery/unlock'
```

Cette commande refuse le réseau, le swap, une interface autre que `lo`, un
support autre que `tmpfs`, DPAPI, l'exécution root, une cible non vierge ou un
registre de migrations inattendu. Elle authentifie les deux archives en
mémoire, restaure rôles, extensions, schéma, données, métadonnées et ACL, puis
compare chaque ligne restaurée à l'archive. Elle arrête PostgreSQL même en cas
d'échec et ne supprime jamais l'identité ou le secret fournis par l'opérateur.

Un résultat acceptable est un unique JSON avec `"verified": true`. Conservez
ce reçu dans un dossier de preuve privé, sans données client ni secret. Toute
erreur maintient la sauvegarde en attente d'examen.

## Fin de test

Arrêtez puis supprimez uniquement le conteneur jetable dont le nom et l'identité
ont été revérifiés. Cette suppression libère le `tmpfs` et détruit les copies
temporaires. Elle ne doit jamais viser le support de secours, l'identité privée
originale ou un volume PostgreSQL existant.
