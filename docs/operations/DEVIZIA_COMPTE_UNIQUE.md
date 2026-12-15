# Devizia · compte unique et intégration de la Beta V1.3.6

Rédigé le 9 décembre 2026. Ce dossier complète [la Beta V1.3.5](DEVIZIA_V135_BETA.md) et [le moteur documentaire V1.3.6](DEVIZIA_V136_ZERO_COST.md). La sauvegarde, le delta et le repli y restent décrits.

## Diagnostic de connexion

Le frontend local `http://127.0.0.1:3136` utilise le projet de qualification `vibvekzkhadsiabfvhkp`. Sa clé publique est dans `.env.local`. Ce projet possède sa propre table `auth.users`, distincte de celle de la production `fwuwzoxanrmsobwfnbxe`.

Le 9 décembre 2026, l’isolat comptait quatre comptes synthétiques et aucun compte à l’adresse du propriétaire. Les journaux Auth montrent treize refus `400: Invalid login credentials` en `grant_type=password`, entre 16:09 et 16:53 UTC. Le compte de production n’est ni bloqué ni modifié. Les identifiants habituels ne peuvent pas fonctionner sur un autre projet Supabase.

Les réglages Auth publics de l’isolat montrent l’inscription ouverte, la confirmation d’e-mail exigée et le fournisseur e-mail actif. Le client Supabase du frontend détecte une session transmise dans l’URL sur toutes les pages, sauf `/auth/reset-password`. Un lien de connexion à usage unique fonctionne donc sans modifier l’application.

## Décision d’identité

**Source d’authentification unique : le projet de production.** L’application finale est `devisia.vercel.app`, avec le compte, l’entreprise, les chantiers et les devis habituels. Les nouvelles fonctions y sont ouvertes par le registre Beta par entreprise.

Options écartées :

| Option | Raison |
| --- | --- |
| Copier le compte, l’empreinte du mot de passe ou une session vers l’isolat | Interdit. Duplique un secret et couple les deux environnements. |
| Faire accepter les jetons de production par l’isolat | L’isolat ferait confiance à l’Auth de production. Une compromission du test toucherait l’identité réelle. La séparation des environnements disparaîtrait. |
| Pointer le frontend local vers la production | Le code candidat agirait sur les données réelles avant la validation. Le garde de cible le refuse. |

**Accès temporaire retenu.** Un compte de qualification sans mot de passe, à l’adresse habituelle, ouvert par un lien à usage unique. Le lien arrive dans la boîte du propriétaire. Aucun agent ne voit le lien, un jeton ou un mot de passe. Ce compte ne contient aucune donnée de production. Il est supprimé à la fin de la qualification.

## État au 9 décembre 2026, 18 h 45 UTC

Exécuté sur l’isolat seul, depuis la session déjà ouverte du propriétaire :

- **URL Auth.** La Site URL est passée de `http://localhost:3000`, valeur par défaut, à `http://127.0.0.1:3136`. La seule redirection autorisée est `http://127.0.0.1:3136/dashboard`. Avec la valeur par défaut, tout lien aurait échoué.
- **Compte.** `d16b3dfc-0ffd-4b90-bc0d-f5ed0533ecb4` a été créé par lien, sans mot de passe connu. L’adresse a été confirmée à 18:34:33 UTC. L’entreprise par défaut, au même identifiant, s’appelle « Entreprise pilote du propriétaire (qualification) ».
- **Beta.** `plans_metres`, `plans_refinement`, `plans_purchasing` et `plans_3d` sont accordés jusqu’au 23 décembre 2026, 15:38:39 UTC. L’accord est passé par `set_beta_organization_access_admin`, au nom du Super Administrateur synthétique de l’isolat. L’audit compte quatre lignes `access_granted`.
- **Worker.** `PLAN_SCAN_QUEUE_ORGANIZATION_ID` vise désormais cette entreprise (empreinte `8b6d9b77d5…`, auparavant `66f66bc042…` pour l’entreprise synthétique `02b155da…`). Le jeton machine n’a pas changé. L’entreprise synthétique n’est plus servie par le worker, et ses 14 travaux étaient terminés.
- **Parcours navigateur.** Connexion par lien, tableau de bord, création du chantier « Essai Plans - chantier de démonstration », onglet Plans, dépôt de `public/plans-corpus/deux-niveaux.pdf`. Le worker a rendu `clean`, 2 pages, SHA-256 `0d107c14…`, en moins d’une minute. Le document est affiché « Disponible ».

**Deux incidents corrigés.** Un même lien rouvert après usage renvoie `One-time token not found`. La bibliothèque Supabase efface alors la session du navigateur. N’ouvrir chaque lien qu’une fois, et ne pas rouvrir un ancien message. Une panique Turbopack « stale TaskId » a suivi la compaction du cache de `next dev`. Le redémarrage du seul frontend l’a résolue.

## Procédure d’accès temporaire à l’isolat

1. **Fait le 9 décembre.** Dans **Authentication → URL Configuration** du seul projet `vibvekzkhadsiabfvhkp` : Site URL `http://127.0.0.1:3136`, redirection unique `http://127.0.0.1:3136/dashboard`. Le projet de production n’a pas été modifié.
2. **Envoi du lien.** Depuis `D:\Devisia-v13-plans`, exécuter :

   ```powershell
   node scripts/plans/send_qualification_magic_link.mjs <adresse-habituelle> --create
   ```

   `--create` sert seulement au premier envoi. Les déclencheurs d’inscription créent alors le profil et une entreprise par défaut dans l’isolat. Pour les connexions suivantes, omettre `--create`. Le script refuse la production. Il utilise seulement la clé publique et redirige toujours vers `http://127.0.0.1:3136/dashboard`. Le serveur SMTP intégré de Supabase limite les envois à quelques messages par heure. Il n’écrit qu’aux adresses des membres de l’organisation Supabase. Le refus `email_address_not_authorized` signale une adresse hors équipe.
3. **Connexion.** Démarrer le lanceur `Start-Devizia.cmd`. Ouvrir le lien reçu dans le navigateur du poste, dans l’heure. La session reste ensuite active dans ce navigateur.
4. **Ouverture Beta de l’entreprise d’essai.** Après la première connexion, un Super Administrateur de l’isolat accorde `plans_metres`, puis `plans_refinement`, `plans_purchasing` et `plans_3d`. L’accord passe par `set_beta_organization_access_admin`, avec motif et échéance. L’IA documentaire et `plans_architectural` restent fermés.
5. **Fin de qualification.** Révoquer les accès Beta. Supprimer le compte et l’entreprise d’essai de l’isolat. Mettre ensuite l’isolat en pause.

Les chantiers et devis réels n’apparaissent pas dans l’isolat. Leur copie demanderait une autorisation distincte et resterait déconseillée. L’essai porte sur des chantiers de démonstration ou ressaisis.

## Intégration en application unique

Cible : `devisia.vercel.app` + `fwuwzoxanrmsobwfnbxe`. Plans & Métrés, l’affinage, les achats et la 3D sont visibles seulement pour l’entreprise du propriétaire. Le frontend n’affiche l’onglet Plans que si `get_plan_measurement_capability` l’autorise pour l’entreprise du chantier. Les politiques RLS restrictives `Plans rollout access` appliquent la même règle en base. Le registre est géré par le Super Administrateur depuis l’administration Beta, avec audit.

L’isolat reste indépendant jusqu’à la validation finale. Ses clés, son secret machine et son frontend ne référencent jamais la production.

### Blocages indispensables avant l’intégration

1. **Garde de cible : levé dans le code le 9 décembre, inactif par défaut.** Le serveur Next et les sept fonctions Edge utilisent `supabase/functions/_shared/plans-target.ts`. Le worker Python et `worker.ps1` appliquent la même règle. La production n’est acceptée que si `PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF` et `PLAN_MEASUREMENTS_PRODUCTION_RELEASE` valent toutes deux `fwuwzoxanrmsobwfnbxe`. Pour le worker, l’option est `-ProductionRelease fwuwzoxanrmsobwfnbxe`. Sans cette seconde variable, le refus est inchangé. Le lanceur de qualification, hors dépôt, refuse toujours la production. Tests : 4 cas Deno, 4 cas Vitest, 1 cas Python.
2. **Sauvegarde et répétition sur données réelles.** L’isolat a été construit depuis le profil de schéma, sans données réelles. Il faut une sauvegarde fraîche chiffrée de la base et des objets Storage, puis une restauration vérifiée. Les 12 migrations du profil `candidate_plans_v1_3_6`, de 48 à 60 versions, y sont répétées. Les empreintes des devis historiques doivent rester identiques. La phase financière 2 `20261123140000` reste exclue.
3. **Artefacts de repli scellés.** Le frontend V1.2 `0a57103`, `refine-project` v11 et le paquet courant de `generate-estimate` sont scellés avant tout remplacement.
4. **Secret machine de production distinct.** Le worker de production utilise un secret propre, différent de celui de l’isolat, et l’identifiant de l’entreprise du propriétaire. Le scan d’un document attend que le poste et le lanceur soient démarrés. Cette contrainte est acceptable pour une Beta réservée au propriétaire.

**État au 10 décembre.** Les blocages 2, 3 et 4 sont traités. La sauvegarde fraîche, la restauration isolée, la répétition des 12 migrations sur données réelles, le scellement des artefacts de repli et la préparation du worker de production sont décrits dans le [dossier de livraison V1.3.6](DEVIZIA_V136_LIVRAISON.md).

**Hébergement, décision du propriétaire.** Les conditions Vercel limitent Hobby à un usage personnel ou non commercial. Cet écart concerne déjà toute la production Devisia dès lors que des abonnements payants sont proposés. La V1.3.6 ne le crée pas. Correction du 10 décembre : la limite Cloudflare Workers Free est de 64 Mio non compressés, et non de 3 Mio compressés. Le Free n’interdit pas l’usage commercial. Le build OpenNext de Devisia y tient. Restent le plafond de 10 ms de CPU par requête, non mesurable sans compte, et le changement d’adresse. Voir le § 6 du [dossier de livraison](DEVIZIA_V136_LIVRAISON.md#6-hébergement-à-0-).

Les points suivants ne bloquent pas l’intégration. Le correctif `admin_reconcile_stale_ai_reservation` relève d’une PR distincte. Les quatre RPC directes en HTTP 500 demandent une 61ᵉ migration, à décider. La purge reste manuelle chaque semaine. L’IA documentaire reste fermée.

### Livraison coordonnée

Chaque étape demande l’accord explicite du propriétaire pour la cible de production.

1. Le garde de cible est sur la branche de la PR #34. La CI doit réussir.
2. Faire la sauvegarde fraîche, base et objets, puis la restauration vérifiée et la répétition des 12 migrations, selon le blocage 2.
3. Appliquer les 12 migrations en production, une par une, en relevant le registre. Le mode `plans_metres` reste `closed`.
4. Créer le bucket privé `project-plans` de 20 Mio. Déployer les fonctions Edge documentaires avec les variables de cible, dont `PLAN_MEASUREMENTS_PRODUCTION_RELEASE`, et le nouveau secret machine. La fonction `process-plan-scan-job` est comprise.
5. Fusionner la PR #34 dans `main`, après relecture. Vercel publie alors la production automatiquement. Le frontend doit donc arriver après la base et l’Edge. Laisser `NEXT_PUBLIC_PLANS_METRES_ENABLED` absent pour cette première publication. Faire le smoke V1.2 : connexion, devis, chantier, acceptation.
6. Définir les variables Plans en production sur Vercel, puis republier. Passer `plans_metres` en `beta`. Accorder les quatre fonctions à la seule entreprise du propriétaire, avec motif et échéance.
7. Vérifier l’onglet Plans sur un chantier du propriétaire. Vérifier son absence pour une autre entreprise. Faire un import synthétique puis le scan.

### Retour arrière

Fermer `plans_metres` et révoquer les accords Beta : l’onglet disparaît et les politiques RLS refusent l’accès. Arrêter le worker. Republier si nécessaire le déploiement Vercel V1.2 scellé et les paquets Edge scellés. Les migrations sont additives et restent en place. Les données des chantiers et devis ne sont pas touchées. Une restauration de base demande un point de reprise vérifié et un accord distinct. Ce plan n’utilise ni achat, ni abonnement, ni VPS.
