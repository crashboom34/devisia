# Devizia V1.2 — plan de livraison ciblé

État au 4 décembre 2026. La PR #33 reste une livraison indépendante du module Plans & Métrés V1.3.

## Candidat

- Base de production applicative : fusion de la PR #32, `eba0a122c9055b44ad9a95d1121f511b8efcc2a6`.
- Branche : `codex/v12-parcours`.
- Migration additive : `20261203143000_organization_quote_document_settings.sql`.
- Fonctions Edge : aucun changement à publier pour cette livraison.
- Correctif de reprise et d’idempotence de la PR #32 conservé dans la branche.

## Contrôles bloquants avant livraison

1. Confirmer la CI verte au SHA exact de la PR #33.
2. Valider la Preview aux largeurs 390, 768, 1440 et 1920 px, avec des intitulés de 50, 150 et 500 caractères et des descriptions longues.
3. Vérifier le PDF A4 multipage, les retours à la ligne, les sauts de page et l’absence de coût interne.
4. Refaire une sauvegarde chiffrée du profil de production à 47 migrations et vérifier son archive avant toute écriture distante.
5. Vérifier que la production vise toujours le projet Supabase `fwuwzoxanrmsobwfnbxe`, 47 migrations, et le SHA applicatif attendu.
6. Obtenir l’autorisation explicite du propriétaire pour la migration et la promotion en production.

## Séquence autorisée après accord

1. Appliquer uniquement la migration documentaire candidate.
2. Relire le registre à 48 migrations, les politiques et les privilèges.
3. Vérifier par lecture seule les devis acceptés, leurs instantanés, les droits et les totaux commerciaux.
4. Fusionner la PR #33 par son SHA qualifié, sans supprimer la branche.
5. Attendre le déploiement Vercel `READY`, puis vérifier le SHA servi.
6. Exécuter un parcours synthétique sans appel IA payant : lecture du devis, modification d’un brouillon, aperçu client et export PDF.
7. Surveiller les erreurs applicatives et Supabase pendant la fenêtre de livraison.

## Repli

- Frontend : réaffecter le déploiement Vercel précédent lié à `eba0a122c9055b44ad9a95d1121f511b8efcc2a6`.
- Base : la migration est additive. En cas de repli frontend, conserver ses colonnes et politiques tant qu’aucune suppression distante distincte n’est autorisée.
- Données : arrêter la livraison en cas d’écart sur un devis accepté, un instantané, une politique RLS ou un total commercial. Préserver les preuves avant toute correction.

## Qualification de la migration

La répétition isolée sur PostgreSQL 17 valide le passage de 47 à 48 migrations. Les 4 devis acceptés restent inchangés. Les 2 834 lignes publiques hors 13 nouvelles colonnes restent identiques. Les champs ajoutés sont nuls sur les données historiques. L’acceptation fige l’instantané documentaire, l’immutabilité s’applique et les contrôles RLS passent. Reçu privé : `D:/Devisia-finalisation-preuves/restauration/migration-qualification.json`.
