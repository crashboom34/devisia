# Devizia V1.3.6 — livraison coordonnée en production

État au 10 décembre 2026. Candidat `49db78c8a691ad82dc3bfb4d34627275a6fcfdf4` (PR #34, CI 48380083102). Production V1.2 : commit `0a57103`, Supabase `fwuwzoxanrmsobwfnbxe` à 48 migrations.

**Verdict : GO technique pour la base, les fonctions Edge et la Beta de l'entreprise du propriétaire. NO GO de publication tant que l'hébergement du frontend n'est pas tranché** (voir § 6). Aucune étape de ce dossier n'a modifié la production.

## 1. Sauvegarde fraîche du 9 décembre, 20:58:28 UTC

Le kit opérateur du 3 décembre a été repris avec le profil `production_v1_2_20261207`. Il lit le secret dans le coffre Windows, ouvre une session TLS `verify-full` en lecture seule et contrôle le registre avant, pendant et après le dump.

| Contrôle | Résultat |
| --- | --- |
| Registre vivant et registre de l'archive | 48 versions identiques, dernière `20261203143000`, phase 2 absente |
| Archive | `pg_dump` custom d'un seul instantané, 87 tables, 4 657 lignes, 1 495 objets TOC |
| Rôles | 14 rôles, sans mot de passe |
| Auth | 6 comptes et 6 identités inclus |
| Storage | 0 bucket et 0 objet en production : aucun octet de fichier à sauvegarder |
| Chiffrement | AES-256-GCM par fichier, clé protégée par DPAPI, déchiffrement relu depuis le disque |

Les archives restent hors Git, dans `D:\Devisia-backup-ops-20261209\prod-v12-avant-v136\backup-20261209T205828Z`. La clé est liée au compte Windows du propriétaire. La clé publique de récupération hors Windows n'a pas été retrouvée : l'enveloppe `recovery_envelope wrap-dpapi` reste à produire par le propriétaire.

## 2. Restauration isolée

Image `supabase/postgres:17.6.1.025` (archive SHA-256 `989f31b9…`, identifiant `038fb64e7b08`). Conteneur Podman sans réseau (`lo` seule), racine en lecture seule, `/tmp` en tmpfs, utilisateur non root, aucune capacité. Aucun secret de production n'y entre. Sans réseau, aucun appel à OpenAI, Stripe ou un service d'e-mail n'est possible.

La procédure segmentée déjà qualifiée a restauré les rôles puis l'archive. Les 87 tables et les 4 657 lignes restaurées sont identiques aux flux `COPY` de l'archive.

## 3. Répétition des 12 migrations candidates

Fichiers lus dans l'arbre Git de `49db78c`, appliqués par `postgres`, une transaction par migration, de `20261204120000` à `20261209120000`. La phase financière 2 `20261123140000` est exclue et toujours absente. Registre : 48 → 60 versions.

| Indicateur | Avant | Après |
| --- | --- | --- |
| Comptes Auth / entreprises / membres | 6 / 5 / 6 | identiques |
| Chantiers / devis / devis acceptés | 62 / 155 / 4 | identiques |
| Lignes de coût / chantiers d'exécution | 1 923 / 4 | identiques |
| Abonnements / offres | 2 / 3 | identiques |
| Usage IA / réservations / réservation ouverte | 6 / 7 / 1 | identiques |
| Sommes de toutes les colonnes numériques (16 tables financières et IA) | — | identiques |
| Tables publiques sous RLS | 44 / 44 | 52 / 52 |
| Politiques | 123 | 137, aucune retirée ni modifiée |
| Droits de table retirés | — | aucun |
| Fonctions publiques exécutables par `anon` | 0 | 0 |

**Préservation ligne à ligne.** Les 4 657 lignes de l'archive existent toutes à l'identique après migration. Les seuls ajouts sont : 30 lignes d'audit IA, 27 droits d'offre, 3 politiques IA Plans, le bucket privé `project-plans` et 12 lignes de registre. Aucune colonne n'est ajoutée aux tables existantes. Nouvelles tables : 8 publiques et 6 privées.

## 4. Compte unique et Feature Flags (copie restaurée, transaction annulée)

Les sessions sont simulées comme PostgREST (`request.jwt.claims` et rôle `authenticated`). L'identité testée est le compte de production du propriétaire, dans la copie, sans mot de passe ni réinitialisation.

- Les données du propriétaire sont intactes et visibles sous RLS : 56 chantiers et 140 devis, autant que la vérité serveur. Aucun chantier d'une autre entreprise n'est visible.
- Défaut après migration : les 6 fonctionnalités sont `closed`, l'interrupteur global est éteint et aucune entreprise n'a d'accès.
- Ouverture : interrupteur global, modes `beta`, puis accès accordé à la seule entreprise du propriétaire. Plans, Affinage, Achats et Volumétrie s'ouvrent. L'IA documentaire reste fermée.
- Refus :
  - un membre d'une autre entreprise reste fermé sur ses propres chantiers ;
  - le même membre reçoit 42501 sur le chantier du propriétaire, comme l'anonyme ;
  - un non-administrateur qui tente de s'accorder la Beta ou de changer un mode reçoit 42501 ;
  - le propriétaire, Super Admin de production, ne peut pas lire l'audit Beta directement (42501).
- La révocation ferme immédiatement l'accès. L'annulation finale laisse 0 accès et l'interrupteur éteint.

## 5. Artefacts de retour arrière

| Artefact | Référence et empreinte |
| --- | --- |
| Frontend servi | `dpl_HrrHECCkwZHx2qrfifsxBTydqfFc`, commit `0a57103`, `READY`, alias `devisia.vercel.app` |
| `generate-estimate` v45 | eszip `71c8ea6d…`, identique à l'archive du 3 décembre |
| `refine-project` v11 | eszip `a3b1868a…` |
| `regenerate-estimate` v15 | eszip `26a14035…`, identique à l'archive du 3 décembre |
| `admin-ai-control` v1, `finalize-estimate` v5, `get-user-ai-model` v5, `llm-proxy` v8 | archivés avec leur empreinte |

Les paquets et leurs manifestes sont dans `D:\Devisia-backup-ops-20261209\edge-repli`. Le différentiel V1.3.6 ne modifie que `generate-estimate` et `refine-project` parmi les fonctions existantes. Il ajoute 7 fonctions Plans, absentes en production.

Le retour arrière est applicatif : on republie le frontend V1.2 et les paquets Edge archivés. Le schéma additif et les données nouvelles sont conservés. On ne restaure jamais l'ancienne base pour revenir à la V1.2.

## 6. Hébergement à 0 €

**Mise à jour du 10 décembre.** Le propriétaire a retenu Cloudflare Workers Free sous réserve de qualification. La route OCR est corrigée, la qualification gardée est prête et Vercel ne publiera plus `main` automatiquement. Conditions, mesures et attente du compte Cloudflare : [dossier Cloudflare Free](DEVIZIA_CLOUDFLARE_FREE.md). Le constat initial ci-dessous est conservé.

| Option | Constat |
| --- | --- |
| Vercel Hobby | Les conditions réservent Hobby à un « personal or non-commercial use ». Le contenu Hobby peut aussi servir à entraîner des modèles. Non conforme pour un SaaS commercial ; situation antérieure à la V1.3.6. |
| Cloudflare Workers Free + OpenNext | Les conditions Self-Serve n'interdisent pas l'usage commercial du Free. Mesures locales sur la branche `codex/cf-opennext-experiment` (non poussée) : `@opennextjs/cloudflare` 1.20.20 construit Next 16.4.6 sous Windows ; Worker de 10 168 Kio (2 129 Kio gzip), sous la limite Free de 64 Mio ; 123 assets, aucun au-delà de 25 Mio ; 37 routes, dont 6 dynamiques. En `wrangler dev` local, les pages et l'API répondent (401 sans session). |
| Blocages Cloudflare mesurés | 1. `/api/plans/ocr-assets` lit `node_modules` par `fs` : HTTP 500. Correctif borné : copier les 5 fichiers (3,9 Mio au plus) en assets statiques. 2. Plafond Free de **10 ms CPU par requête** : non mesurable en local (latence à chaud de 30 à 150 ms sous Windows, qui n'est pas du CPU facturé). Une mesure exige un compte Cloudflare. 3. Nouvelle adresse `*.workers.dev` ou domaine propre : c'est un changement de domaine, sujet reporté par `AGENTS.md`, et il faut l'ajouter à l'Auth Supabase. 4. 100 000 requêtes par jour et 50 sous-requêtes par requête. |
| Traitements serveur | Les traitements lourds (OCR, PDF, analyse de plans) tournent déjà dans le navigateur ou dans Supabase Edge. Seules deux routes Next.js sont côté serveur. |

Sources : [limites Workers](https://developers.cloudflare.com/workers/platform/limits/), [OpenNext](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/), [migration Vercel](https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/nextjs/), [conditions Cloudflare](https://www.cloudflare.com/terms/), [conditions Vercel](https://vercel.com/legal/terms).

## 7. Worker documentaire de production

La configuration est préparée hors dépôt dans `D:\Devisia-v136-production-worker-prep` et n'est pas activée. Elle prévoit :

- un secret machine neuf, distinct de l'isolat ;
- le rattachement à l'entreprise du propriétaire seule ;
- les deux gardes, côté Edge et côté worker ;
- le parcours sain, infecté et malformé avec quarantaine et ClamAV ;
- la reprise d'un reçu ambigu, le rapprochement manuel hebdomadaire (pg_cron absent) et la révocation Beta.

Aucun secret de production n'est créé ni modifié.

## 8. Procédure coordonnée (chaque étape demande l'accord du propriétaire)

1. **Sauvegarde.** Refaire une capture avec `sauvegarde-v136.py`. Elle doit trouver les 48 versions et le même inventaire (0 objet Storage).
2. **Profil.** Le registre vivant doit égaler `production_v1_2_20261207`. Arrêter s'il en diffère.
3. **Migrations.** Appliquer les 12 fichiers de `49db78c`, dans l'ordre, une transaction chacun. Le registre doit égaler `candidate_plans_v1_3_6` (60 versions), sans `20261123140000`.
4. **Edge.**
   - Poser `PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF` et `PLAN_MEASUREMENTS_PRODUCTION_RELEASE` à `fwuwzoxanrmsobwfnbxe`.
   - Déployer les 7 fonctions Plans, puis `generate-estimate` et `refine-project`. Contrôler versions et `verify_jwt`.
5. **Frontend.** Fusionner la PR #34 : `vercel.json` empêche toute publication Vercel de `main`. Construire avec les seules variables publiques de production, contrôler `check-free-limits.mjs <outdir> fwuwzoxanrmsobwfnbxe`, puis publier le Worker `devisia` (`opennextjs-cloudflare deploy`), avec `NEXT_PUBLIC_PLANS_METRES_ENABLED` absent. Ajouter la nouvelle adresse aux redirections Auth de production, puis en faire la Site URL, en gardant `devisia.vercel.app`. Smoke : connexion du propriétaire avec ses identifiants habituels, chantiers, devis, PDF, `/health`. Le bucket `project-plans` est créé par les migrations. Détails : [dossier Cloudflare Free](DEVIZIA_CLOUDFLARE_FREE.md) § 6 et 7.
6. **Beta.** Définir les variables Plans du frontend et republier. Allumer l'interrupteur global. Depuis `/admin/beta`, passer les 4 fonctionnalités en `beta` et accorder l'accès à la seule entreprise du propriétaire, avec une échéance.
7. **Worker.** Suivre `README.md` du dossier de préparation : `Once` sur sain, EICAR puis malformé, et refus d'une autre entreprise.
8. **Non-régression.**
   - Rejouer `check_preserved.py` en lecture seule, contre la sauvegarde de l'étape 1 prise juste avant : aucune ligne historique disparue.
   - Sur un chantier synthétique, sans génération IA : ouvrir, modifier, dupliquer et accepter un devis, puis contrôler le PDF.
   - Vérifier le refus Plans pour une autre entreprise.
9. **Surveillance.**
   - Pendant 30 minutes : journaux Edge et Auth, réservations IA, file `plan_scan_jobs`, erreurs 5xx.
   - Le jour ouvré suivant : registre, inventaire et quotas.
10. **Retour arrière.**
    - Révoquer la Beta et éteindre l'interrupteur.
    - Republier `dpl_HrrHECCkwZHx2qrfifsxBTydqfFc`, puis `generate-estimate` v45 et `refine-project` v11 depuis les eszip archivés.
    - Garder les migrations additives et ne jamais restaurer l'ancienne base.

## 9. Dépense

0 €. Aucun achat, aucun abonnement, aucun appel OpenAI, aucun changement Stripe, de tarif ou de clé. Aucun compte externe n'a été créé.
