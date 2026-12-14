# Devisia V1.3.8 — scanner Windows supervisé

## Correctif indispensable au kit portable du 14 décembre 2026

Ne pas installer le premier paquet produit depuis la branche applicative. Une analyse effective y a échoué avant lecture des PDF. Les [notes officielles ClamAV](https://github.com/Cisco-Talos/clamav/blob/main/NEWS.md?plain=1) et le [modèle de configuration Windows](https://github.com/Cisco-Talos/clamav/blob/main/win32/conf_examples/clamd.conf.sample) expliquent le rôle du répertoire des autorités de vérification des signatures détachées.

L’autorité attendue pour cette distribution est le fichier `clamav-1.5.5.win.x64/certs/clamav.crt` de 1 976 octets, SHA-256 `60200e4b4b1b1b7257bb4550487aeb142034341f3300a8526e77a3134a940e9d`. L’archive éditeur épinglée est `90169f5e551010bfbd0208b50d9b2fa8988ef396cccbd46b0cc8cae03e22a4a4`. Conserver cette autorité uniquement dans le répertoire du kit. Ne pas la verser dans le magasin Windows. Ne jamais contourner la vérification des bases.

Le témoin des tests Windows dans `scripts/plans/windows/test-fixtures/clamav.crt` reproduit le certificat public fourni par [Cisco Talos dans ClamAV 1.5.5](https://github.com/Cisco-Talos/clamav/releases/tag/clamav-1.5.5). Il n’est jamais utilisé comme autorité de secours. La règle Git binaire préserve les octets de l’archive y compris sous Windows. La construction prélève le certificat dans la distribution qualifiée et conserve sa licence avec les exécutables.

Après construction, comparer le manifeste complet au relevé externe. Avant toute inscription d’une tâche, vérifier le chargement des signatures avec l’exécutable autonome `clamscan.exe` du kit et son option `--database` pointant sur le dossier des bases du même paquet. Utiliser des PDF synthétiques aux empreintes connues sans transmettre leurs octets. Laisser le moteur résoudre sa propre autorité, sans variable de substitution. Contrôler le code de sortie, le nombre de signatures, le nombre exact de fichiers effectivement lus et chaque verdict. Zéro fichier analysé constitue un échec même avec zéro détection. La recette du service connecté et le démarrage de session restent deux preuves distinctes.

## Résultat préparé

Le lanceur Windows reste gratuit, portable et sortant uniquement. Il supervise le moteur ClamAV et le consommateur, empêche deux superviseurs du même profil, reprend la file après interruption, actualise les signatures chaque jour UTC et arrête le consommateur avant FreshClam. Un arrêt normal laisse le document actif se terminer avant d’envoyer `SHUTDOWN` à ClamAV.

Rien n’est installé par le dépôt : `PrepareAutostart` produit seulement un XML de tâche planifiée. La commande d’installation est affichée, jamais exécutée. Une autorisation distincte reste obligatoire pour l’enregistrer sur Windows.

Fichiers sources :

- `scripts/plans/windows/Scanner-Documents.ps1` : contrôle et supervision ;
- `scripts/plans/windows/Manage-ScannerAutostart.ps1` : installation et désinstallation explicites de la seule tâche utilisateur ;
- `scripts/plans/windows/TaskScheduler.ps1` : lecture COM du Planificateur distinguant absence certaine et erreur de lecture ;
- `scripts/plans/windows/Build-ScannerKit.ps1` : assemblage privé sans activation, sans copie du jeton et sans appel réseau ;
- `scripts/plans/windows/worker-portable.py` : consommateur mémoire, sans fichier documentaire persistant ;
- `scripts/plans/windows/Test-ScannerDocuments.ps1`, `Test-ScannerAutostart.ps1`, `Test-ScannerLifecycle.ps1` et `test_worker_portable.py` : tests locaux sans réseau ;
- `supabase/migrations/20261214092000_plan_scanner_heartbeat.sql` : dernier passage fiable et lecture Super Administrateur.

## Contrat de sécurité

- Le jeton de file reste un `SecureString` DPAPI dans un fichier local ignoré par Git. Il passe au worker par son entrée standard, jamais dans la ligne de commande, l’XML, le statut ou les journaux.
- `Plan`, `Preflight` et `Status` du profil Production ne lisent pas le jeton et ne montrent ni UUID d’entreprise, ni chemin du coffre, ni dernières lignes du journal. `Preflight` vérifie seulement la présence des dépendances, le projet attendu et l’écoute `127.0.0.1:23313`, sans processus ni réseau.
- Le profil local est un JSON nommé `.env.scanner.local`, lui aussi ignoré par Git. Aucun UUID d’entreprise ni chemin personnel n’est versionné.
- Le worker vérifie ClamAV et la fraîcheur des signatures avant chaque `claim`. Aucune réservation n’est faite si ce contrôle échoue.
- Le heartbeat est l’appel SQL `claim_plan_scan_job`, même si la file est vide. Il est dans la même transaction que le claim : une erreur SQL annule le heartbeat. Aucun ancien worker ni jeton de broker ne doit changer.
- `get_plan_scanner_status()` exige un JWT authentifié dont `public.is_super_admin()` est vrai. La table privée refuse tout accès direct, y compris au rôle `service_role` exposé via PostgREST.
- `reachable` indique un passage sur la file SQL il y a moins de trois minutes. Entre trois et dix minutes, l’état est `stale`. Au-delà, il devient `offline`. Le serveur ne peut en déduire ni la validité d’un téléchargement Storage ni le verdict du moteur. Une lecture impossible apparaît comme non vérifiée. Le tableau se rafraîchit chaque minute tant qu’il est ouvert.
- Le superviseur local distingue ce signal de la réussite d’une consultation complète du broker. Il attend un signal daté du consommateur avant de déclarer le scanner prêt. Les pannes, rafales de requêtes refusées et signaux périmés génèrent des alertes bornées. Le contrôle FreshClam s’interrompt après 300 secondes. Une mise à jour en échec ne permet une reprise dégradée qu’avec des signatures encore vérifiées.
- L’arrêt ordonné laisse le consommateur finir. Le moteur possédé reçoit ensuite `SHUTDOWN` sur la boucle locale. Une configuration interdisant cette commande peut imposer un arrêt forcé du seul moteur identifié. Ce cas doit rester visible dans le reçu et ne vaut pas une qualification de l’arrêt propre. Aucune écoute distante n’est admise. Une application locale pouvant joindre ce port peut aussi demander un arrêt si la commande est disponible. Ne jamais laisser le consommateur traiter un document sans contrôle du moteur et de ses signatures.
- Les documents restent en mémoire, en quarantaine côté Storage, et ne deviennent utilisables qu’après le reçu existant. Les baux et URL signées ne sont pas exposés à l’administration.

## Préparer une copie opérateur sans l’activer

Copier dans un nouveau dossier opérateur le kit ClamAV déjà qualifié et les sources suivantes, sans modifier le dossier de preuves du 13 décembre :

```text
Scanner-Documents.ps1
Manage-ScannerAutostart.ps1
TaskScheduler.ps1
worker-portable.py
worker-modules/clamd_scanner.py
worker-modules/scan_queue_worker.py
worker-modules/scan_worker.py
```

Conserver aussi les configurations `runtime/Qualification/{clamd,freshclam}.conf` et le dossier éditeur `clamav-1.5.5.win.x64`. Vérifier les empreintes contre le manifeste opérateur `evidence/empreintes-kit.json` du 13 décembre et conserver les preuves d’origine.

Créer uniquement dans la copie opérateur `runtime/Qualification/.env.scanner.local` :

```json
{
  "projectRef": "vibvekzkhadsiabfvhkp",
  "organizationId": "<UUID_DE_L_ENTREPRISE_SYNTHETIQUE_AUTORISEE>",
  "tokenFile": "<CHEMIN_ABSOLU_DU_COFFRE_DPAPI_EXISTANT>"
}
```

Ce fichier ne contient pas le jeton. Restreindre les ACL du dossier à l’opérateur, `SYSTEM` et les administrateurs, comme dans le kit qualifié. Ne pas recréer ni lire le secret pour la recette.

Vérifier le plan hors ligne :

```powershell
$scanner = '<COPIE_OPERATEUR>/Scanner-Documents.ps1'
pwsh -NoProfile -File $scanner -Profile Qualification -Action Plan -KitRoot '<COPIE_OPERATEUR>'
```

La sortie doit viser exclusivement `vibvekzkhadsiabfvhkp`, le port `23312`, le broker `process-plan-scan-job` et `InstallsNothing=True`.

Préparer l’autostart, toujours sans l’installer :

```powershell
pwsh -NoProfile -File $scanner -Profile Qualification -Action PrepareAutostart -KitRoot '<COPIE_OPERATEUR>'
```

Contrôler dans l’XML : `InteractiveToken`, `LeastPrivilege`, `IgnoreNew`, le profil `Qualification`, aucun jeton et aucun argument Production. Ne pas exécuter la commande `schtasks /Create` affichée sans autorisation distincte.

## Kit définitif privé préparé sur D

Le générateur refuse tout arbre Git sale, tout SHA différent de `HEAD`, une destination non vide, un lien de répertoire, un coffre absent, une identité d’entreprise invalide, une tâche existante, une erreur de lecture du Planificateur, un service Devisia ou un port `23313` déjà occupé. Il protège la destination pour l’opérateur, `SYSTEM` et les administrateurs locaux. Les scripts et modules sont exportés octet pour octet depuis les blobs du SHA approuvé, sans conversion CRLF du checkout. Le constructeur vérifie les empreintes des 32 binaires ClamAV, du certificat, de la licence et des six fichiers de signatures. Il ne copie aucun autre binaire du dossier source. Le profil référence le coffre DPAPI de production existant. Le jeton reste dans ce coffre.

Partir du SHA revu et d’un dépôt propre. Utiliser un nouveau chemin dans le répertoire privé de préparation. Le constructeur refuse une destination existante. Conserver les kits et preuves antérieurs. Les variables de chemin ci-dessous sont définies uniquement sur le poste opérateur.

Commande de préparation, sans installation ni contact réseau :

```powershell
$approvedSha = (git rev-parse HEAD).Trim()
pwsh -NoProfile -File scripts/plans/windows/Build-ScannerKit.ps1 `
  -ApprovedSourceSha $approvedSha `
  -DestinationRoot $nouveauDossierPrive `
  -QualifiedKitRoot $kitQualifie `
  -ProductionOrganizationFile $identiteEntreprise `
  -ProductionTokenFile $coffreExistant `
  -VendorManifest $manifesteEditeur
```

Le résultat attendu dans `manifest.json` est : `schema=2`, `approvedSourceSha=$approvedSha`, `sourceTreeDirty=false`, `sourceFilesExportedAsGitBlobs=true`, `taskInstalled=false`, `serviceInstalled=false`, `processStarted=false`, `networkContact=false`, port `23313` et profil Production. La construction relit ensuite l’intégralité du manifeste, les ACL et le XML. `runtime/Production/Devisia-Scanner-Production.xml` est un plan, pas une tâche enregistrée.

Contrôle Production autorisé avant tout accord, limité aux lectures non sensibles :

```powershell
$kit = $nouveauDossierPrive
$scanner = "$kit/Scanner-Documents.ps1"
$manager = "$kit/Manage-ScannerAutostart.ps1"
pwsh -NoProfile -File $manager -Action VerifyKit -Profile Production `
  -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $kit
pwsh -NoProfile -File $scanner -Action Plan -Profile Production `
  -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $kit
pwsh -NoProfile -File $scanner -Action Preflight -Profile Production `
  -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $kit
pwsh -NoProfile -File $scanner -Action Status -Profile Production -KitRoot $kit
```

Ces commandes ne démarrent rien et n’appellent ni Supabase, ni ClamAV distant. Tant que l’installation et la liaison ne sont pas autorisées, ne pas utiliser `Start`, `RunSupervisor`, `Once`, `Update` ou `Stop` sur le profil Production.

## Installation après accord explicite seulement

Le gestionnaire installe une tâche à l’ouverture de la session de l’utilisateur courant. Une absence n’est acceptée que si l’API COM du Planificateur renvoie explicitement « introuvable » ; accès refusé, service indisponible ou XML illisible arrêtent l’opération. Une tâche présente n’est jamais remplacée. Avant toute réussite d’installation, arrêt ou suppression, il compare l’instance au modèle couvert par le manifeste d’empreintes : SID courant, profil et référence, exécutable PowerShell, argument unique exact, `WorkingDirectory`, `InteractiveToken`, `LeastPrivilege`, `IgnoreNew`, une action `Exec` et un seul déclencheur `LogonTrigger`. Il ne crée aucun service et ne démarre pas le scanner pendant l’installation.

Présenter d’abord le plan :

```powershell
$kit = $nouveauDossierPrive
$manager = "$kit/Manage-ScannerAutostart.ps1"
pwsh -NoProfile -File $manager -Action Plan -Profile Production `
  -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $kit
```

Après une autorisation distincte qui cite le profil Production, la tâche et le branchement de la file, exécuter exactement :

```powershell
pwsh -NoProfile -File $manager -Action Install -Profile Production `
  -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $kit `
  -Authorization 'INSTALL:Devisia-Scanner-Production:fwuwzoxanrmsobwfnbxe'
```

La sortie doit être `autostart_installed_not_started_identity_verified`. Vérifier ensuite `Status` : `TaskState=present` et `TaskIdentityVerified=true`, mais aucun processus n’a été lancé avant la prochaine ouverture de session. Une installation lancée avec `-WhatIf` ne change rien et ne vaut pas recette.

## Recette à la prochaine ouverture de session

Cette recette est préparée mais n’est pas exécutée dans le lot de préparation. Ne jamais redémarrer le poste automatiquement. Le propriétaire ferme puis rouvre sa session ou redémarre lui-même dans une fenêtre annoncée, après l’autorisation d’installation et de liaison Production.

1. Avant la fermeture de session, conserver `manifest.json`, le résultat de `Status`, l’absence de processus gérés et l’état visible dans Devisia. Ne déposer aucun document.
2. À la nouvelle ouverture de session, attendre au plus sept minutes. `Status` doit rendre `autostart_installed`, `supervisor_running`, `state=running`, `clamd_ready 127.0.0.1:23313` et `worker_running`. Une seconde commande `Start` n’est pas nécessaire.
3. Contrôler que la tâche vise le SID courant, reste en `LeastPrivilege` et n’a créé aucun service. Un seul superviseur, un seul `clamd.exe` possédé et un seul worker sont admis.
4. Dans Devisia, un Super Administrateur consulte seulement l’état scanner. Un membre ordinaire reste refusé. Attendre le premier passage authentifié avant de conclure `reachable`. L’écran ne prouve toujours aucun verdict documentaire.
5. Pour la mise à jour quotidienne, constater la date UTC et l’état. Le changement de jour ou une demande autorisée doit publier `updating`, arrêter proprement worker puis ClamAV, exécuter FreshClam et rester `starting` jusqu’au premier passage sain. En cas d’échec, conserver l’alerte et l’état dégradé ; ne pas masquer l’incident.
6. Vérifier la notification locale avec un incident synthétique déjà couvert ou la sonde Qualification dédiée. Ne jamais provoquer une panne Production ni afficher un nom de document.
7. Interrompre la recette au premier écart de cible, de privilège, de doublon, de boucle locale, de signature ou d’état. Arrêter seulement les processus dont le PID, l’image et l’heure de démarrage correspondent aux reçus du kit.

Le passage réel d’une journée complète, l’affichage vu par le propriétaire et le démarrage après ouverture de session restent `NON MESURÉS` jusqu’à cette recette physique.

## Désinstallation simple et conservatrice

La désinstallation exige une phrase distincte. Elle vérifie deux fois l’identité complète de la tâche, dont une fois immédiatement avant l’arrêt, puis demande l’arrêt coopératif du superviseur et de ses deux enfants et supprime uniquement cette tâche exacte. Une tâche homonyme étrangère ou une lecture incertaine provoque un refus sans arrêt. Elle ne supprime ni le coffre, ni les signatures, ni les journaux, ni `status.json`, afin de préserver preuve et reprise.

```powershell
pwsh -NoProfile -File $manager -Action Uninstall -Profile Production `
  -ProductionRelease fwuwzoxanrmsobwfnbxe -KitRoot $kit `
  -Authorization 'UNINSTALL:Devisia-Scanner-Production:fwuwzoxanrmsobwfnbxe'
```

Attendre `autostart_removed_scanner_stopped_identity_verified` et `runtime_and_evidence_retained`. Puis exécuter `Status` et vérifier `TaskState=absent`, `supervisor_stopped`, `clamd_unavailable`, `worker_stopped`, aucun service Devisia et port `23313` libre. Si un document est encore en cours, l’arrêt refuse le forçage et la tâche reste installée ; reprendre après la fin du travail. La suppression ultérieure du dossier ou du coffre est hors périmètre et demanderait une autorisation séparée.

## Tests locaux sans service externe

Depuis le checkout :

```powershell
pwsh -NoProfile -File scripts/plans/windows/Test-ScannerDocuments.ps1
pwsh -NoProfile -File scripts/plans/windows/Test-ScannerAutostart.ps1
pwsh -NoProfile -File scripts/plans/windows/Test-ScannerLifecycle.ps1
python -m unittest -v scripts/plans/windows/test_worker_portable.py
```

Ces tests vérifient le parsing, l’XML non installé, les phrases d’autorisation, l’absence certaine, l’erreur de lecture, la tâche exacte, la tâche homonyme étrangère, les manifestes, la lecture Production expurgée, le refus d’un kit incomplet, le claim vide après contrôle des signatures, le refus de claim si les signatures sont indisponibles, le reçu propre, la reprise, la mise à jour et l’arrêt coopératif. Les tests Install/Uninstall utilisent seulement des fixtures et `-WhatIf`. Le helper de nettoyage exige son marqueur propriétaire et refuse un dossier extérieur même si `ScratchRoot` est redéfini. Ils ne lisent aucun coffre réel et n’ouvrent aucune connexion externe.

## Protocole connecté sur l’isolat uniquement

Cette partie est à exécuter dans une fenêtre coordonnée. Elle n’est pas autorisée par la seule présence des scripts.

1. Vérifier la référence de l’isolat et son registre. Répéter d’abord la migration `20261214092000` sur la base jetable. Sur l’isolat, ne jamais rejouer un numéro présent. Vérifier le contrat et l’authentification machine du relais. Ne modifier aucun secret. Voir la procédure ci-dessous si son entreprise de test diffère de celle du dossier.
2. Rejouer `tests/sql/plan-scan-jobs.sql` sur la base jetable attendue. Il doit prouver l’accès Super Administrateur, le refus d’un membre ordinaire, le heartbeat du claim avec et sans travail, la quarantaine et les reçus historiques.
3. Vérifier `Plan`, puis démarrer le profil Qualification :

   ```powershell
   pwsh -NoProfile -File $scanner -Profile Qualification -Action Start -KitRoot '<COPIE_OPERATEUR>'
   pwsh -NoProfile -File $scanner -Profile Qualification -Action Status -KitRoot '<COPIE_OPERATEUR>'
   ```

   Attendre `supervisor_running`, `state=running`, `clamd_ready 127.0.0.1:23312` et `worker_running`. Une seconde commande `Start` doit retourner le même superviseur sans créer de second moteur ni consommateur.
4. Depuis une session Super Administrateur de l’isolat, appeler `get_plan_scanner_status`. Avec une file vide, attendre au plus 3 minutes et vérifier `reachable`, `pending_jobs=0`, `scanning_jobs=0`. Un utilisateur authentifié ordinaire doit recevoir `42501`; `anon` ne possède pas `EXECUTE`.
5. Déposer seulement les témoins synthétiques déjà autorisés : un PDF sain du corpus puis EICAR. Vérifier les mêmes invariants que le rapport du 13 décembre : reçu propre et aperçu pour le PDF, rejet et purge pour EICAR, aucune sortie de quarantaine sans reçu.
6. Tester la reprise : arrêter proprement le scanner, déposer un nouveau PDF synthétique, confirmer `queued/quarantined`, redémarrer puis confirmer son traitement en une réservation valide. Ne pas tuer un scan réel en cours.
7. Demander `Update`. Vérifier `updating/SIGNATURE_UPDATE_RUNNING` avant l’arrêt du consommateur et de ClamAV, puis le lancement de FreshClam. Le redémarrage doit afficher `starting` jusqu’à un premier passage sain. Un échec de mise à jour reste visible. Seules les signatures encore fraîches permettent une reprise dégradée. Un ordre d’arrêt pendant FreshClam doit empêcher toute relance.
8. Arrêter et observer le vieillissement sans écriture artificielle : `stale` après 3 minutes, `offline` après 10 minutes. Une lecture RPC en échec doit rendre « non vérifié » dans `ScannerStatus`, jamais « joignable ».
9. Terminer par `Stop`, confirmer l’absence des trois processus gérés et conserver les journaux, le `status.json`, le résultat SQL et les heures UTC. Ne pas enregistrer la tâche planifiée durant cette qualification.

## Identité du superviseur

Le XML appelle directement `RunSupervisor`. Le processus qui acquiert le verrou du profil enregistre son PID et l’heure de démarrage avant de déclarer son état. Les commandes `Status`, `Start`, `Stop` et `Update` reconnaissent ainsi la même instance après un lancement manuel ou direct. Le consommateur n’obtient le jeton machine qu’après enregistrement de son identité. L’arrêt du moteur contrôle aussi le PID qui écoute sur le port local.

Les lectures de statut permettent le remplacement du fichier. Si un autre programme conserve brièvement le fichier ouvert, l’écriture tente à nouveau le remplacement pendant une seconde au maximum de délais cumulés. Un échec persistant doit rester visible.

## Alerte sur le poste de l’opérateur

Windows 10 Famille sur le poste de recette n’expose pas `msg.exe`. Le lanceur écrit dans `scanner-alert.log` et appelle [WTSSendMessageW](https://learn.microsoft.com/en-us/windows/win32/api/wtsapi32/nf-wtsapi32-wtssendmessagew) sur le poste et la session de son propre processus. Le texte est fixe et ne contient ni nom de document, ni compte, ni secret. Les alertes normales ne bloquent pas la boucle en attendant une réponse. Une remise indisponible laisse la mention `NOTICE_UNAVAILABLE` dans le journal. Ce mécanisme suppose une session Windows interactive.

Pour contrôler uniquement la notification sur le profil de recette, utiliser la commande ci-dessous. Elle lance un message de test borné à cinq secondes, sans démarrer le moteur et sans interroger le relais.

```powershell
pwsh -NoProfile -File $scanner -Action TestNotification -Profile Qualification -KitRoot '<COPIE_OPERATEUR>'
```

Le résultat `notice_delivered 1` ou `notice_delivered 32000` rapporte la réponse de Windows ou le délai écoulé. Il ne prouve pas une acceptation par le propriétaire. Avec `-NoPopup`, seule la suppression du message est testée. L’essai explicite est refusé pour le profil Production.

## Relais temporaire de l’isolat

Le relais canonique de qualification lit son entreprise depuis sa configuration. Le 13 décembre, les essais du pilote ont utilisé une variante éphémère limitée à son entreprise synthétique. Le secret machine reste obligatoire. La variante vérifie le projet, l’origine Supabase, les interrupteurs existants et une expiration UTC fermée par défaut. Les autres fichiers, le contrat et la validation documentaire restent identiques. Le refus anonyme doit rester un HTTP 401. Cette variante ne doit jamais être promue.

Avant le test, conserver les trois sources, leur empreinte, l’état de vérification JWT et la version distante. Refuser toute divergence, tout autre travail en attente ou un fournisseur actif. Rapprocher les octets après publication et conserver le reçu de la fenêtre. Fermer dès la fin des témoins, avant l’échéance. Arrêter les processus possédés, contrôler l’état de la file et le dernier déploiement, puis rétablir les octets canoniques sur le seul projet de qualification. Relire le code, l’empreinte et le refus anonyme sans marqueur de recette. Une expiration coupe le traitement, elle ne remet pas automatiquement le code d’origine.

## Critères de GO

Pour qualifier le lanceur, réunir sur la même révision les tests SQL, le refus du double démarrage, l’arrêt et la reprise, la fraîcheur des signatures, les deux verdicts, un passage à vide réservé au Super Administrateur et le vieillissement `reachable → stale → offline`. Vérifier aussi la conservation du secret, le retour aux octets du relais initial et l’absence de transfert de documents professionnels. Distinguer une recette avec relais éphémère d’un démarrage sur le profil définitif. Un essai avec `-NoPopup` ne prouve aucune notification visuelle sur le Bureau.

En cas d’écart, utiliser `Stop`, garder les travaux en quarantaine, conserver les preuves et classer NO GO pour le périmètre concerné. Le branchement définitif, la vérification à l’ouverture d’une session Windows et l’installation de la tâche restent soumis à une autorisation distincte. Aucune rotation de jeton n’est incluse dans ce lot.
