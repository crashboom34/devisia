# Devizia V1.2 — plan de livraison ciblé

État au 4 décembre 2026. La PR #33 reste une livraison indépendante du module Plans & Métrés V1.3.

## Candidat

- Base de production applicative : fusion de la PR #32, `eba0a122c9055b44ad9a95d1121f511b8efcc2a6`.
- Branche : `codex/v12-parcours`.
- Migration additive : `20261203143000_organization_quote_document_settings.sql`.
- Fonction Edge candidate : publier uniquement `refine-project`, dont le paquet reprend `refine-project/index.ts` et sa dépendance modifiée `_shared/btp-refinement.ts`. Aucune autre fonction Edge n'entre dans cette livraison.
- Référence de repli production : `refine-project` v10, active avec vérification JWT, 11 fichiers, empreinte eszip compressée `8a1db430bf726034fe7728adf577b3bc8e3a1b2f008d4457384a4f8e4cb8f79e`. Le paquet récupéré est `D:/Devisia-v12-ouverture/edge/postdeploy/hosted-refine-project.eszip`, SHA-256 brut `185e816e58c98c97e6753ecaf1228a2e1c26db2a464d49d0e4fc67f629e84d0c`.
- Correctif de reprise et d’idempotence de la PR #32 conservé dans la branche.

## Contrôles bloquants avant livraison

1. Confirmer la CI verte au SHA exact de la PR #33.
2. Valider la Preview aux largeurs 390, 768, 1440 et 1920 px, avec des intitulés de 50, 150 et 500 caractères et des descriptions longues.
3. Vérifier le PDF A4 multipage, les retours à la ligne, les sauts de page et l’absence de coût interne.
4. Refaire une sauvegarde chiffrée du profil de production à 47 migrations et vérifier son archive avant toute écriture distante.
5. Vérifier que la production vise toujours le projet Supabase `fwuwzoxanrmsobwfnbxe`, 47 migrations, et le SHA applicatif attendu.
6. Archiver et revérifier la source et le paquet de `refine-project` v10. Conserver le reçu `D:/Devisia-v12-ouverture/edge/postdeploy/refine-project.json` et les deux empreintes avant toute publication.
7. Construire le paquet candidat de la seule fonction `refine-project`, inventorier sa fermeture de dépendances et confirmer qu’aucune autre fonction Edge n’est incluse.
8. Rejouer la correction sans IA et le rejeu périmé sur le véritable handler avec services simulés. Exiger zéro appel fournisseur et une seule sauvegarde. Reçu courant : `D:/Devisia-v12-preuves/refine-handler/handler-qualification.json`.
9. Obtenir l’autorisation explicite du propriétaire pour la migration, la publication ciblée de `refine-project` et la promotion du frontend en production.

## Séquence autorisée après accord

1. Reconfirmer les sauvegardes de la base et de `refine-project` v10, leurs empreintes et les cibles production.
2. Appliquer uniquement la migration documentaire candidate.
3. Relire le registre à 48 migrations, les politiques et les privilèges, puis vérifier par lecture seule les devis acceptés, leurs instantanés, les droits et les totaux commerciaux.
4. Publier uniquement `refine-project` avec sa fermeture de dépendances qualifiée. Ne publier ni `generate-estimate`, ni `regenerate-estimate`, ni `llm-proxy`, ni une autre fonction.
5. Vérifier la nouvelle version, la vérification JWT et l’empreinte du paquet servi. Rejouer une correction synthétique sans appel fournisseur, puis son rejeu avec la version périmée ; attendre un succès unique suivi d’un conflit contrôlé.
6. Fusionner la PR #33 par son SHA qualifié, sans supprimer la branche, puis promouvoir exclusivement le frontend correspondant.
7. Attendre le déploiement Vercel `READY`, puis vérifier le SHA servi.
8. Exécuter un parcours synthétique sans appel IA payant : lecture du devis, correction d’une réponse, modification d’un brouillon, aperçu client et export PDF.
9. Surveiller les erreurs applicatives et Supabase pendant la fenêtre de livraison.

## Repli

- Ordre : réaffecter d’abord le frontend précédent, puis restaurer la fonction. Ne pas laisser le frontend #33 actif avec `refine-project` v10, qui ne comprend pas le contrat `corrections`.
- Frontend : réaffecter le déploiement Vercel précédent lié à `eba0a122c9055b44ad9a95d1121f511b8efcc2a6`.
- Fonction : republier à l’identique le paquet `refine-project` v10 archivé dans `D:/Devisia-v12-ouverture/edge/postdeploy/`, puis vérifier la version, la vérification JWT et les empreintes compressée et brute ci-dessus. Ne pas utiliser le paquet v9 du répertoire parent.
- Base : la migration est additive. En cas de repli frontend, conserver ses colonnes et politiques tant qu’aucune suppression distante distincte n’est autorisée.
- Données : arrêter la livraison en cas d’écart sur un devis accepté, un instantané, une politique RLS ou un total commercial. Préserver les preuves avant toute correction.

## Qualification de la migration

La répétition isolée sur PostgreSQL 17 valide le passage de 47 à 48 migrations. Les 4 devis acceptés restent inchangés. Les 2 834 lignes publiques hors 13 nouvelles colonnes restent identiques. Les champs ajoutés sont nuls sur les données historiques. L’acceptation fige l’instantané documentaire, l’immutabilité s’applique et les contrôles RLS passent. Reçu privé : `D:/Devisia-finalisation-preuves/restauration/migration-qualification.json`.

## Qualification de la correction sans IA

Le 4 décembre, le véritable handler Deno `refine-project` du candidat a été exécuté avec Supabase simulé localement et le réseau sortant limité à la boucle locale. Une correction passe en HTTP 200 et porte la version 7 à 8 ; le fait obsolète disparaît. Le rejeu avec la version 7 est refusé en HTTP 409. Une seule RPC de sauvegarde est observée, avec zéro appel fournisseur et zéro requête inattendue. Cette preuve qualifie la source candidate hors production ; elle ne prouve pas encore son paquet ni son exécution sur le runtime de production.
