# Devizia V1.3.6 · Moteur documentaire et Beta privée

## Architecture

Le navigateur envoie le document directement au bucket privé Supabase via l’admission existante. Vercel transporte les commandes et l’état du chantier. PostgreSQL conserve un travail par version avec l’organisation, le chantier, l’identité et la version de l’objet Storage. Le worker local retire un travail avec un secret dédié à une seule entreprise, reçoit une URL signée de 60 secondes et ne télécharge que cet objet. Il envoie les octets à `clamd` par socket Unix, puis efface sa copie temporaire. Supabase vérifie le SHA-256 sur les octets canoniques et applique les contrôles structurels existants. PostgreSQL confirme le bail, l’objet exact, le droit Beta et le membre avant de publier le résultat.

Le contrôle coûte une lecture de l’objet pour le poste et une lecture serveur pour un verdict propre ou infecté. En file vide, le délai augmente de 20 à 40, 80 puis 120 secondes. Au régime établi, cela représente environ 21 600 interrogations vides en 30 jours de fonctionnement continu ou 240 en huit heures. Les aperçus, réessais et autres usages de l’organisation s’ajoutent à ces estimations.

Le bail dure jusqu’à deux minutes. Le traitement dispose de trois tentatives et d’une fenêtre de 90 minutes au maximum, bornée à deux heures après création de la version. Le métier reste utilisable pendant l’attente. Un travail épuisé ou expiré laisse le document inaccessible et relève du rapprochement Storage. Une nouvelle version peut être importée après le retour du poste. Les dimensions métier, l’OCR local, la calibration, les calculs, les achats et la visualisation utilisent les outils existants.

## Ressources et coût

| Scénario | Capacité et disponibilité | Coût et décision |
| --- | --- | --- |
| Vercel et Supabase hébergés | Vercel Hobby sous Fluid annonce 1 vCPU, 2 Go et 300 s. Requête 4,5 Mo par défaut. Supabase Edge Free annonce 256 Mo, 2 s CPU et 150 s de durée de processus. Les octets vont directement vers Supabase Storage. | Vercel Hobby et l’absence de moyen de paiement ont été confirmés dans Billing le 7 décembre 2026. L’offre réserve l’usage au personnel non commercial. Le frontend de qualification professionnelle est servi localement. |
| Worker sur le poste, Vercel et Supabase existants | `clamd` garde les signatures chargées. Le conteneur de scan utilise un CPU, deux threads internes au plus et 2 Gio plafonnés. Disponibilité liée à la session manuelle, au réseau, à la veille et à la fraîcheur des signatures. | Retenu pour préparer une Beta privée. Aucune licence ou machine supplémentaire requise. L’électricité et le débit côté client restent à mesurer. La montée en charge se mesure avant de relever la concurrence. |
| Service gratuit externe | Cloudflare Workers Free annonce 128 Mo et 10 ms CPU par requête. Une VM Oracle A1 Always Free peut disposer de 2 OCPU et 12 Go selon capacité dans la région principale, avec reprise possible des instances inactives. GitHub Actions sert aux tests synthétiques du dépôt public. | Oracle demande une carte à l’inscription. Aucun service externe gratuit retenu pour traiter les plans du propriétaire. |

Le 7 décembre, le connecteur Supabase a confirmé l’offre **Free** de l’organisation du projet existant, dans la région `eu-west-1`. Les plafonds publiés sont 500 Mo de base par projet, 1 Go de Storage, 5 Go de transfert non mis en cache et 5 Go mis en cache séparément, 500 000 invocations Edge, 50 Mo par fichier dans l’offre et deux projets gratuits. L’application plafonne un plan à 20 Mio, quatre versions en quarantaine simultanément et trente admissions par heure par entreprise par défaut. Son plafond existant de 1 Gio par entreprise dépasse 1 Go décimal. Sur l’environnement isolé, relever l’usage réel puis fixer une limite pilote qui laisse de la marge pour les autres données et les reprises. À titre d’ordre de grandeur, 5 Go décimaux couvrent 238 téléchargements complets de 20 Mio avant tout autre transfert. `pg_cron` prend en charge les tâches planifiées. Les jobs SQL utilisent les ressources de la base. La réservation manuelle fonctionne sans planificateur. Les forfaits payants peuvent facturer les dépassements applicables.

Le compte courant est l’unique Owner de l’organisation Supabase Free. Un projet actif et quatre suspendus étaient visibles. Le formulaire de création Free était accessible pour la deuxième place. Le tableau affichait 0,00 Go sur 1 Go de Storage, 0,00 Go sur chacun des quotas de transfert de 5 Go et 0 invocation Edge sur 500 000 sur le cycle consulté. Vercel affichait sur 30 jours 150,5 Mo sur 100 Go de transfert, 22,36 Mo sur 10 Go de transfert d’origine et 253 invocations sur 1 000 000. Ces valeurs sont des relevés d’interface arrondis et la seconde cible Supabase reste à provisionner. Les commits sur la branche `codex/v13-plans-metres` désactivent la création automatique d’une Preview. [Facturation Supabase](https://supabase.com/docs/guides/platform/billing-faq) · [Quotas Hobby](https://vercel.com/docs/plans/hobby) · [Configuration Git Vercel](https://vercel.com/docs/project-configuration/git-configuration)

Le rapprochement doit être exécuté par un opérateur autorisé lors de la qualification isolée. Appeler l’Edge `reconcile-plan-storage` d’abord avec `{"dryRun":true,"limit":10}`, puis avec `dryRun:false` après validation du lot synthétique. Le secret de service reste dans le canal opérateur isolé. Relever les compteurs, les reçus de purge et la réponse Storage avant et après. Répéter pour vérifier l’idempotence. Les imports abandonnés et travaux expirés rejoignent le rapprochement après la fenêtre Storage de 2 h 15 min. Les documents encore référencés conservent leurs octets conformément aux règles existantes.

Vercel gère l’interface et les outils locaux existants. ClamAV utilise un socket Unix sur le poste. Le coût électrique incrémental s’obtient par puissance mesurée en watts × heures ÷ 1 000 × tarif du kWh.

- [Supabase — tarifs](https://supabase.com/pricing) · [Edge](https://supabase.com/docs/guides/functions/limits) · [Transfert Storage](https://supabase.com/docs/guides/storage/serving/bandwidth) · [Cron](https://supabase.com/docs/guides/cron)
- [Vercel — fonctions](https://vercel.com/docs/functions/limitations) · [Cron](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) · [Gestion des dépenses](https://vercel.com/docs/spend-management) · [Conditions Hobby](https://vercel.com/legal/terms)
- [Cloudflare Workers — limites](https://developers.cloudflare.com/workers/platform/limits/) · [Oracle Always Free — ressources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) · [Oracle — inscription](https://www.oracle.com/cloud/free/faq/) · [GitHub Actions — facturation et usage](https://docs.github.com/en/actions/concepts/billing-and-usage) · [ClamAV — mémoire et conteneur](https://docs.clamav.net/manual/Installing/Docker.html)

## Lancement manuel en isolé

1. Reprendre [les dix migrations V1.3.5](DEVIZIA_V135_BETA.md), puis `20261207100000_plan_scan_jobs.sql`. Le profil de sauvegarde `production_v1_2_20261207` compte 48 migrations. Le profil de répétition `candidate_plans_v1_3_6` en attend 59. Tous deux figurent dans [le registre des profils](../../scripts/backup/migration_profiles.json). Vérifier que PostgREST voit le nouveau RPC après le rechargement du cache de schéma isolé. Préparer l’Edge et le frontend avant d’ouvrir l’accès Beta. Le garde refuse toujours la référence Supabase de production. La phase financière 2 est hors périmètre. [Cache PostgREST](https://docs.postgrest.org/en/stable/references/schema_cache.html)
2. Configurer `PLAN_MEASUREMENTS_BACKEND_ENABLED=true` et la référence Supabase isolée exacte `PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF`. Laisser `PLAN_SCAN_QUEUE_ENABLED` désactivé jusqu’à disponibilité du candidat isolé. Programmer son passage simultané à `true` pour le frontend serveur et les Edge, dont `validate-plan-upload`. Préparer `process-plan-scan-job` avec la vérification JWT de passerelle désactivée pour ce seul point d’entrée. L’Edge impose à la place le secret machine. Pour une qualification loopback uniquement, fixer `PLAN_SCAN_QUEUE_PUBLIC_URL` à l’origine du tunnel local d’où le worker lit Storage.
3. Créer un secret machine aléatoire neuf d’au moins 32 octets, en base64url sans remplissage. Le provisionner sous `PLAN_SCAN_QUEUE_TOKEN` dans les secrets de l’Edge isolée et dans l’environnement temporaire du worker. Fixer `PLAN_SCAN_QUEUE_ORGANIZATION_ID` dans l’Edge. Gérer ces valeurs hors dépôt, journaux et navigateur. Le poste n’a besoin d’aucune clé Supabase. Si le secret est exposé, fermer le canal isolé et remplacer ce secret dédié avant reprise. Une machine ou un secret compromis pourrait soumettre un verdict antivirus mensonger pour un travail autorisé. L’Edge vérifie indépendamment l’objet et la structure, et la portée du secret limite le risque à l’entreprise définie.
4. Sur le Linux existant disposant de Podman et Python 3, choisir le digest de l’image ClamAV officielle supportée déjà vérifiée. Le worker doit s’exécuter côté Linux au même emplacement que le socket. Utiliser un compte opérateur dédié et le répertoire d’état privé du script. Ne provisionner ici aucun service Windows, tâche de démarrage, conteneur à redémarrage automatique ou port entrant.

```sh
export DEVIZIA_CLAMD_IMAGE='sha256:<digest-local-vérifié>'
sh scripts/plans/clamd_service.sh seed /chemin/prive/cvd-officiels
sh scripts/plans/clamd_service.sh start
sh scripts/plans/clamd_service.sh status
```

5. Renseigner `PLAN_SCAN_QUEUE_ENDPOINT` avec l’URL complète `https://<isolat>.supabase.co/functions/v1/process-plan-scan-job`. Fournir le secret par une invite masquée du poste ou le gestionnaire de secrets, puis démarrer au premier plan. Ajouter `--once` pour une prise unique ou `--health` pour contrôler seulement le scanner. Réserver au moins 20 Mio disponibles dans `/dev/shm`. Vérifier le chiffrement du poste et l’absence de swap non chiffré avant les plans professionnels. Le worker efface les octets après traitement et récupère ses résidus au prochain lancement. Un verrou local limite le poste à un worker par compte. Après `Ctrl+C`, arrêter le conteneur et retirer la variable de la session.

```sh
scan_socket="${DEVIZIA_CLAMD_STATE:-$HOME/.local/state/devizia-clamd}/run/clamd.sock"
python3 scripts/plans/scan_queue_worker.py --socket "$scan_socket"
sh scripts/plans/clamd_service.sh stop
unset PLAN_SCAN_QUEUE_TOKEN
```

6. Vérifier la fraîcheur et la version chargée. `clamd_service.sh update` utilise FreshClam séparément, valide les CVD puis demande leur rechargement. Comparer les versions de part et d’autre avec `clamd_service.sh health`. Une signature quotidienne de plus de 72 h, une version inattendue pendant le contrôle, une erreur de protocole ou un délai dépassé bloquent le verdict sain. Pendant le rechargement ou après la veille, vérifier le socket et présenter un petit témoin synthétique. Le worker n’accuse jamais réception d’un fichier sain si le scanner échoue. En cas de disque plein, vérifier l’espace temporaire puis reprendre dans la fenêtre du travail.

### Poste Windows

Utiliser PowerShell 7.3 ou ultérieur avec OpenSSH et le Linux Podman déjà accessible par SSH en boucle locale. Vérifier l’empreinte de la clé hôte avant la première utilisation de `worker.ps1`. Renseigner les chemins Linux d’un checkout et du dossier d’état du compte opérateur. Utiliser une identité SSH et un fichier `known_hosts` existants.

```powershell
$vm = @{
    LinuxRepo = '/chemin/linux/du/depot'
    LinuxState = '/chemin/linux/etat'
    VmUser = 'restore'
    VmPort = 22224
    IdentityFile = '<identité SSH existante>'
    KnownHostsFile = '<fichier known_hosts existant>'
    HostKeyAlias = '<alias connu dans le fichier>'
}
$image = 'sha256:<digest-local-vérifié>'
./scripts/plans/worker.ps1 Seed @vm -ImageDigest $image -SeedDirectory '/chemin/linux/cvd'
./scripts/plans/worker.ps1 Start @vm -ImageDigest $image
./scripts/plans/worker.ps1 Status @vm
./scripts/plans/worker.ps1 Run @vm -Endpoint 'https://<isolat>.supabase.co/functions/v1/process-plan-scan-job'
```

`Run` demande le secret machine avec saisie masquée. Garder la fenêtre au premier plan. Après `Ctrl+C`, utiliser `Stop @vm` pour arrêter le moteur. `Restart @vm -ImageDigest $image` redémarre le moteur, `Update @vm -ImageDigest $image` actualise les signatures et `Errors @vm` affiche les derniers états du worker et du moteur. Pour une VM sans Internet, fournir les CVD officiels déjà récupérés et vérifiés à `Seed`. `-Once` limite `Run` à une seule prise. Au repos, le délai augmente jusqu’à 120 s et revient au délai court dès qu’un travail est trouvé. Si l’accusé Edge est interrompu, un seul rejeu du même reçu est possible avec le même bail et le même SHA-256. Le service reste un processus lancé par l’opérateur.

Sur une VM Alpine où Podman tourne sans privilèges et sans délégation systemd, ajouter `-DelegatedCgroup` à `Start` et `Restart`. Après chaque démarrage de la VM, déléguer `+cpu +memory +pids` au sous-arbre du compte opérateur et rendre `/dev/net/tun` accessible.

### Lanceur de qualification du poste (2026-12-09)

Le lanceur de qualification reste hors du dépôt car il contient les chemins du poste. Il démarre la VM QEMU avec une redirection SSH limitée à `127.0.0.1`. Il prépare ensuite le cgroup et TUN, puis démarre clamd et attend le chargement des signatures. Il lance enfin le worker en boucle dans un processus caché. Le secret machine est lu depuis le coffre DPAPI de l’utilisateur et transmis par l’entrée standard SSH. Le frontend `next dev -H 127.0.0.1` démarre en dernier. Le lanceur affiche l’état de la VM, de ClamAV, du worker, des erreurs récentes, du frontend et du broker. Il ne crée aucun service ni démarrage automatique. Sous WHPX, la VM a mis entre 4 et 5 minutes à répondre en SSH. Un démarrage à froid complet, avec signatures et frontend, a pris 426 s. L’attente SSH est bornée à 10 minutes. `Stop` signale l’arrêt au worker, arrête clamd et le frontend, puis éteint la VM. Le script `dev` du dépôt écoute sur toutes les interfaces : ne pas l’utiliser pour la qualification.

### Cible Free à préparer après accord

Préparer un nouveau projet `devizia-v136-qualification` en Irlande (`eu-west-1)) dans l’organisation Free actuelle, avec données synthétiques et un mot de passe de base unique conservé par le propriétaire. Relever à nouveau les plafonds, la place libre et le projet ciblé avant le clic de création. Préparer l’initialisation sur le profil V1.2 de 48 versions puis le delta de 12 migrations. La douzième, `20261209120000`, corrige l’appel de `public.is_super_admin()` par l’administration Beta, car la production ne définit que la forme sans argument. Établir le registre du projet avant toute ouverture. Maintenir les quatre projets suspendus dans leur état actuel. Lier le frontend de qualification sur le poste, le bucket privé et l’Edge au seul projet nouvellement vérifié.

Dans le panneau d’administration isolé, mettre Plans & Métrés en mode Beta et ajouter un droit à l’unique entreprise pilote vérifiée. Le registre de connaissances accompagne la capacité Plans. Ouvrir séparément Affinage, Achats et Volumétrie après leur contrôle. Laisser Analyse documentaire IA et Rendus architecturaux fermés. Contrôler une seconde entreprise synthétique et conserver une procédure de révocation avec les TTL résiduels.

### Clôture de la qualification (2026-12-09)

**Accès temporaire.** Sur l’isolat seulement, le rôle `devizia_qual_migrator` ne possédait aucun objet et n’avait aucune session. Il est passé en `NOLOGIN`, avec une limite de connexion à 0 et sans mot de passe. Ses droits sur `devizia_qual_ops`, `supabase_migrations` et `devizia_qual_ops.run(text)` sont révoqués. Cette fonction est `SECURITY DEFINER`, appartient à `postgres` et exécute un SQL arbitraire. Elle n’est plus exécutable que par `postgres`, et aucun objet ne la référence. Les suppressions `drop function devizia_qual_ops.run(text) restrict`, `drop schema devizia_qual_ops restrict` et `drop role devizia_qual_migrator` ont été refusées deux fois par le garde de l’outil d’exécution. Elles restent à exécuter par le propriétaire dans l’éditeur SQL de l’isolat, dans cet ordre et sans `CASCADE`.

**Renouvellement du secret machine.** Générer 32 octets aléatoires et les encoder en base64url sans remplissage, soit 43 caractères. Conserver une copie DPAPI de l’ancien secret pour le test de refus. Passer la nouvelle valeur à `supabase secrets set --remote=<ref-isolat> --yes --env-file <fichier>` depuis un fichier temporaire du profil utilisateur, supprimé aussitôt. Écrire ensuite la valeur dans le coffre DPAPI du lanceur. Vérifier que l’empreinte SHA-256 publiée par `secrets list` correspond au coffre. Redémarrer le worker par `Stop -KeepVm` puis `Start`. N’afficher que des booléens et des préfixes d’empreinte. Supprimer la copie de l’ancien secret après les contrôles. Le 9 décembre, l’ancien secret et un secret aléatoire ont reçu HTTP 401 lors de quatre essais sur 90 s. Le nouveau secret a reçu 200 sur la file vide. Le worker resté sur l’ancien secret a journalisé `broker_refused`. La recette hébergée lance son propre passage `Once` : arrêter d’abord le worker en boucle, sinon elle échoue sur `worker_already_running`.

**Erreurs métier.** PostgREST transforme tout SQLSTATE `55000` en HTTP 500. `lib/plans-metres/database-errors.ts` classe désormais les messages connus. La fermeture ou la révocation de l’entreprise donne 403. Une proposition périmée et la capacité de connaissances atteinte donnent 409. Les autres `55000` restent en 422, et une erreur inconnue reste un 500 générique. Cette classification s’applique à la route `/api/projects/[projectId]/plans` et au message de `saveProjectKnowledge`. Les appels RPC directs, utilisés aussi par le navigateur pour `save_project_knowledge_fact`, gardent leur statut 500 : le corriger demande une migration supplémentaire, qui porterait le candidat à 61 versions.

**Purge sans pg_cron.** `reconcile-plan-storage` exige la clé `service_role`, qui ne doit pas résider sur le poste du worker. Une réutilisation sûre passerait par une action `reconcile` du broker `process-plan-scan-job`, authentifiée par le secret machine. Elle aurait un lot fixe de 10, un intervalle minimal d’une heure tenu en base et les reçus de purge existants, sans changer la fenêtre Storage de 2 h 15 min. Les règles actuelles de `claim_stale_plan_storage` conservent les documents référencés par un devis. Une interrogation horaire représente au plus 744 invocations par mois, contre 500 000 incluses. Le rapprochement actuel n’est toutefois pas filtré par entreprise, alors que le secret machine l’est. L’action demande donc un RPC limité à `PLAN_SCAN_QUEUE_ORGANIZATION_ID`, soit une migration et un lot distinct. D’ici là, le rapprochement reste manuel : `dryRun` puis `dryRun:false` par l’opérateur, une fois par semaine pendant la Beta privée.

## Recette et repli

1. Sur le seul isolat autorisé et sur données synthétiques, tester les deux entreprises, l’admission, la quarantaine, la reprise, le rejet, le rapprochement et l’expiration d’un lien. Vérifier l’Edge sur les formats représentatifs jusqu’à 20 Mio avant utilisation professionnelle. Les limites de 2 s CPU et de 256 Mo s’appliquent aussi au parseur structurel. Ses défaillances laissent le fichier en quarantaine.
2. Sceller le build, le SHA, la CI, les manifestes des migrations et les artefacts V1.2. Réutiliser la [sauvegarde PostgreSQL et rôles](../../scripts/backup/README.md). Inventorier et sauvegarder séparément les octets Storage avec le chemin privé, la taille et le SHA-256 de chaque objet. Chiffrer avant conservation et garder le manifeste avec le reçu. Contrôler une restauration séparée en comparant métadonnées, octets, empreintes, droits, métrés, références et devis. Une copie indépendante du poste est nécessaire pour récupérer après perte du disque. Vérifier `refine-project`, `generate-estimate`, la frontière IA documentaire et l’arrêt d’urgence sans clé modèle active dans l’isolat.
3. Fermer le mode Beta et les admissions avant un repli. Arrêter le worker. Le lien du worker déjà émis reste utilisable jusqu’à 60 secondes. Les URL historiques d’aperçu et d’admission conservent leurs propres durées. Le retour applicatif utilise le SHA V1.2 exact et les paquets Edge scellés. Conserver les devis, métrés, travaux et reçus. Une restauration réelle demande son propre point de reprise et une autorisation séparée.
4. Demander au propriétaire de désigner les planches et le relevé de Combaillaux. Commencer localement avec le classeur comparatif existant. Ouvrir seulement son entreprise dans un environnement distinct qualifié. Toute transmission d’un plan à un fournisseur demande son accord distinct.

Le périmètre FinOps reste celui de V1.2 et de la V1.3.5. Starter utilise GPT-6 Luna, Business au minimum GPT-6.1 Terra, Pro exclusivement GPT-6.2 Sol et Astra reste au catalogue administrateur. Les plafonds existants, la réserve atomique et l’arrêt d’urgence s’appliquent aux admissions IA. Le budget global applicatif de 30 USD mensuels ne constitue pas un crédit. Conserver la réservation historique ambiguë jusqu’à son rapprochement justificatif.

## Contrôles de développement

```sh
npm run typecheck
npm run lint
python3 -m unittest discover -s scripts/plans -p test_clamd_scanner.py
python3 -m unittest discover -s tests/plans -p test_scan_queue_worker.py
deno test --no-config --node-modules-dir=none --frozen --lock=deno.lock supabase/functions/_tests/plan-scan-queue-edge.test.ts
```

Exécuter `tests/sql/plan-scan-jobs.sql` avec `ON_ERROR_STOP=1` sur une base d’essai contenant les migrations V1.3.5 et V1.3.6. Consigner séparément les résultats HTTP réels et les doubles de test.
