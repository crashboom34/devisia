# Répétition sauvegarde, restauration et migrations — 2 décembre 2026

## Résultat

**VALIDÉ sur banc isolé** : une sauvegarde production fraîche, chiffrée et créée en lecture seule a été restaurée intégralement sous PostgreSQL 17. Le registre restauré correspond exactement aux 42 migrations de production, la phase financière 2 est absente, puis les migrations candidates ont été exercées jusqu'au profil final à 47.

**Aucun déploiement production** n'a été réalisé. Aucune migration, écriture, modification de secret, requête fournisseur ou activation de modèle n'a été effectuée en production.

## Sauvegarde fraîche

- Capture UTC : `20261202T073235Z`.
- Session production : TLS vérifié, transaction en lecture seule, contrôles du registre avant, pendant et après l'export.
- Registre : profil `production_p0b_p1`, 42 versions, dernière `20261123130000`.
- Phase 2 `20261123140000` : absente.
- Archives base et rôles : AES-256-GCM ; clé locale protégée par DPAPI.
- Rôles : 14 rôles exportés, aucun mot de passe de rôle.
- Inventaire authentifié de l'archive : 76 tables de données, 4 006 lignes, 1 215 objets TOC.
- `storage.objects` : 0 ligne.
- ACL privées : héritage désactivé, accès limité à l'opérateur, `SYSTEM` et Administrateurs ; aucun ACE large.
- Les anciennes sauvegardes n'ont pas été modifiées.

Les reçus détaillés, empreintes et journaux assainis restent hors Git dans le dossier privé de répétition.

## Restauration réelle PostgreSQL 17

- Image PostgreSQL vérifiée : `17.6.1.025`, identifiant `038fb64e7b085bbdd51ef97ae64f4603ffab095a72b9d08e0db2bd1aae178073`.
- Conteneur dédié, `--network none`, aucun port publié.
- PostgreSQL : `listen_addresses=''`, socket Unix privé, aucun écouteur TCP.
- 42 migrations restaurées exactement ; dernière `20261123130000` ; phase 2 absente.
- Comparaison archive/restauration avant migration : 76/76 tables et 4 006/4 006 lignes concordantes, zéro écart.
- RLS avant migration : 35/35 tables publiques.
- Politiques avant migration : 103.
- Métadonnées de base et séquence d'extension restaurées et contrôlées.

### RTO mesuré

Le délai mesuré entre le démarrage du conteneur isolé et la fin de la vérification exhaustive des lignes est de **276 secondes, soit 4 min 36 s** (`08:06:23Z` → `08:10:59Z`).

Cette mesure couvre le bootstrap PostgreSQL 17, la restauration complète, les métadonnées et la comparaison de toutes les lignes. Elle suppose l'image déjà disponible localement. Elle ne mesure ni le téléchargement hors poste, ni la récupération d'un facteur cryptographique indépendant, ni le temps de décision opérateur.

## Défaut reproduit et correction compatible

La première application de `20261201120000_ai_control_center.sql` sur le clone 42 a échoué proprement avec `SQLSTATE 42703` : `public.ai_models.updated_at` n'existait pas dans le schéma historique. La transaction a été entièrement annulée et le clone rouge à 42 a été conservé.

Le diagnostic sur une seconde copie a confirmé un seul prérequis manquant. Une migration additive distincte a donc été ajoutée avant les migrations historiques :

| Étape | Version | SHA-256 | Registre après succès |
|---|---:|---|---:|
| Compatibilité historique | `20261201115900` | `15886C1C971E6DC24AF65ED2FCB6A458A69CCB8F94F6FE9F8B582EBCE2387506` | 43 |
| Control Center | `20261201120000` | `FB320D6AE17BB4B62BE9482749CCAEAE1A0EE607D5920E51BC5517F706AEFE0E` | 44 |
| Revue des devis | `20261201120100` | `AD65126451644D52D80A0E171A15E40D578BFB83A4DEA24B5921178A1F0DEC4B` | 45 |
| Politique commerciale | `20261202120000` | `DA761D01C1F787CC4D61A66BBDCFE96B33C2E3D39E0010AFB3899F10455BC6AD` | 46 |
| Premium nullable | `20261202130000` | `618C655BD391DB1AF9DD68F692637B1888AE9383199FC6B5B0EC7907106168D3` | 47 |

Profil final : `candidate_ai_control_v1_1_commercial_final`, 47 versions exactes, phase 2 absente.

Chaque fichier intégral et son entrée de registre ont été liés dans la même transaction. Une collision ou une erreur annule toute l'étape. Aucun ajout de registre isolé, aucune réparation postérieure et aucun `ON CONFLICT DO NOTHING` n'ont été utilisés. Ce runner local qualifie la répétition SQL, **pas** la CLI de déploiement Supabase.

## Contrôles frais au profil 47

- Rejeu complet des quatre migrations menant à 46 : réussi une fois ; politique commerciale rejouée une seconde fois.
- Migration 47 : application et rejeu réussis.
- Matrice commerciale : Starter → Luna seul ; Business → Terra seul ; Pro → Sol seul.
- Astra : présent au catalogue, autorisé dans zéro abonnement.
- Modèle premium initial : nul pour Starter, Business et Pro.
- Triggers de protection : activés (`O`).
- Politiques actives hors allowlist : zéro.
- RLS final : 44/44 tables publiques.
- Droits sensibles de `ai_models` et du journal d'audit : conformes ; la clé fournisseur n'est lisible ni par `authenticated`, ni par `service_role`, ni par `anon`.
- RPC d'administration à 47 : `authenticated` autorisé ; `service_role` et `anon` refusés.
- Suppression du premium par RPC : réussie, audit observé, puis rollback transactionnel.
- Écriture directe d'une politique hors allowlist : refus `23514`.
- Administrateur ordinaire : refus `42501`.
- Super Administrateur : ajout temporaire de Sol à Business, politique Sol admise, réservation budgétaire Sol acceptée, audit observé, puis rollback à Terra seul.

Les appels ci-dessus ont été exécutés directement sur PostgreSQL 17. Aucun PostgREST ni HTTP n'a été connecté à la restauration issue de production. La recette HTTP appartient à un banc synthétique distinct.

## Concurrence et régénération

Contrôles frais, déterministes et exécutés avec deux sessions PostgreSQL réellement distinctes :

- Budget mensuel : attente de verrou observée ; une réservation acceptée, une refusée avec `AI_MONTHLY_BUDGET` ; un seul débit réservé.
- Dernier slot mensuel de devis : attente de verrou observée ; un slot accepté, un refusé avec `MONTHLY_ESTIMATE_LIMIT` ; un seul slot réservé.
- Régénération d'un devis accepté : nouvelle ligne distincte, statut `draft`, inactive ; le devis source reste `accepted` et actif.

## Données, repli et compatibilité

Trois sentinelles entièrement synthétiques ont été ajoutées après le palier 46 : un devis, un brouillon et une écriture de ledger IA.

- Repli forward-only : `emergency_stop=true`.
- SQL descendant : aucun.
- Les trois sentinelles ont conservé la même empreinte avant et après le repli, l'application de 47 et le rejeu de 47.
- Comparaison finale avec les 4 006 lignes archivées : zéro ligne métier historique perdue ou altérée.
- `subscription_tiers` et `plan_ai_policies` sont les deux tables de configuration dont les valeurs sont volontairement migrées ; leurs identifiants historiques sont tous conservés.
- Au moment des assertions, le clone source rouge était resté à 42 et le clone candidat final était à 47.

Une preuve financière complémentaire a été exécutée sur une troisième copie 47 réservée aux fixtures synthétiques, sans faire évoluer les clones gelés :

- réservation en cours : identifiant et requête stables, statut `reserved`, montant estimé de 60 micro-USD, aucun montant réel ;
- réservation finalisée : identifiant stable, statut `finalized`, montant estimé de 70 micro-USD et montant réel de 55 micro-USD ;
- après `emergency_stop=true`, les deux réservations conservent exactement statut, identifiant et montants dans une nouvelle connexion ;
- aucune libération automatique de la réservation en cours n'est observée ;
- une nouvelle admission est refusée avec `AI_EMERGENCY_STOP` et ne crée aucune réservation.

Le retour à un ancien schéma n'est pas exercé : la stratégie validée est additive et forward-only. Le repli fonctionnel conserve le schéma et les données, puis ferme les appels IA avec l'arrêt d'urgence.

### État après arrêt

Le conteneur de restauration a été arrêté après les dernières preuves. PostgreSQL et toutes les bases de travail utilisaient `/tmp` monté en `tmpfs` : le clone 42, les paliers 46/47 et les copies synthétiques étaient donc **volatils**. Après l'arrêt, aucun processus PostgreSQL associé et aucun montage du `tmpfs` ne subsistent ; ces clones ne sont plus disponibles pour une nouvelle requête.

Restent volontairement sur disque : la sauvegarde chiffrée, sa clé DPAPI, les reçus assainis, les empreintes et les rapports privés. Aucun `database.dump` ni `roles.sql` déchiffré ne reste sur le poste. L'objet conteneur est conservé à l'état `exited`, sans données PostgreSQL dans son ancien `tmpfs`.

## Storage et récupération hors poste

### Storage

`storage.objects=0` a été vérifié directement dans l'archive fraîche. Le dump SQL ne contient jamais les octets des objets Storage. Il n'y avait donc aucun objet à restaurer dans cette capture, mais cela ne qualifie pas un futur projet contenant des fichiers. Dès que `storage.objects` devient non nul, une sauvegarde et une restauration séparées des objets sont obligatoires.

### Hors poste

**NON VALIDÉ pour cette sauvegarde fraîche** : la clé est protégée par DPAPI et dépend du poste/compte Windows courant. Aucun transfert cloud de cette nouvelle sauvegarde, aucune enveloppe de récupération indépendante et aucun essai depuis un autre appareil n'ont été réalisés pendant cette mission.

La restauration locale est validée. La récupération après perte complète du poste reste une étape propriétaire séparée, avec facteur privé et sauvegarde conservés sur des circuits distincts.

## Limites

- Durée de création de la sauvegarde : non chronométrée.
- RTO hors poste : non mesuré.
- CLI réelle de déploiement : non qualifiée par le runner local.
- PostgREST/HTTP sur données restaurées : volontairement non utilisé.
- Aucun commit ni push n'a été effectué par l'opérateur de cette répétition.
