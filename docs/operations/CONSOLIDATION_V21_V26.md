# Consolidation V2.1 à V2.6 — rapport de qualification locale

Daté du 22 décembre 2026. Branche locale `integration/v26-consolidation-qualification`, issue de `80a2740`, dans le worktree `D:\Devisia-integration-v26`. Rien n'est poussé, fusionné, déployé ni appliqué sur une base distante. Aucun appel IA payant. Données uniquement synthétiques.

## 1. État initial vérifié

Les têtes distantes ont été relues le 22 décembre avec `git ls-remote`.

| Lot | PR (brouillon) | Branche | Tête | Migration |
| --- | --- | --- | --- | --- |
| Base servie en production, V1.3.9 A | #48 | `codex/v139-local-securise` | `80a2740` | aucune (registre 71) |
| V2.1 commande IA | #49 | `codex/v21-commande-ia-devis` | `fe1b4b8` | aucune |
| V2.2 duplication vers un projet | #50 | `codex/v22-duplication-projet` | `3b80fa2` | `20261221120000` |
| V2.3 bibliothèque d'ouvrages | #51 | `codex/v23-bibliotheque-ouvrages` | `67c5efd` | `20261221130000` |
| V2.4 marge en temps réel | #52 | `codex/v24-marge-temps-reel` | `7f2a3bf` | aucune |
| V2.5 radar anti-oubli | #53 | `codex/v25-radar-anti-oubli` | `91b0257` | `20261221140000` |
| V2.6 import de devis PDF | #54 | `codex/v26-import-devis-pdf` | `f776e64` | `20261221150000` |

`main` est à `5ec32e0`. Il est en retard sur la production : la base de travail est `80a2740`, pas `main`.

## 2. Architecture des branches

- #49, #50, #51 et #54 partent chacune de #48.
- #51 → #52 → #53 forment une pile. Chaque commit commun n'est intégré qu'une fois.
- Les branches d'origine sont intactes.

Ordre d'intégration, dans l'historique de la branche :

| Commit | Contenu |
| --- | --- |
| `1637499` | V2.2 |
| `45d20cc`, `319e7c7`, `aa5f806` | V2.3, V2.4, V2.5, dans l'ordre de la pile |
| `52add57` | V2.6 |
| `1002bf7` | V2.1 |
| `265d94a` à `abde28e` | Corrections et tests de la consolidation |

## 3. Fonctions intégrées

Un devis PDF importé peut être corrigé, complété depuis la bibliothèque, modifié par la commande IA, contrôlé (marge et radar), dupliqué vers un autre projet, puis exporté en PDF client. Ce parcours complet a été joué dans un vrai navigateur, relié à un vrai PostgreSQL 17 qui porte les 71 migrations de production et les quatre nouvelles. Seule la réponse du modèle d'IA est simulée.

## 4. Anomalies trouvées et corrigées

| Anomalie | Conséquence | Correction |
| --- | --- | --- |
| Un coût interne non saisi était compté comme zéro dans l'éditeur | Marge flatteuse | Un coût inconnu reste inconnu et la marge devient « non calculable » (`265d94a`) |
| Les coûts d'une ligne ne suivaient pas un changement de quantité | Marge fausse après modification | Coûts recalculés à coût unitaire constant, à la main comme par IA (`265d94a`) |
| Une ligne importée puis corrigée restait « Contrôlée » avec l'ancien montant | Relecture trompeuse | Mention « Corrigée par vous » (`7dcaf18`) |
| `min-h-11` était sans effet avec Tailwind 3.3 | Boutons sous 44 px sur téléphone | Valeur ajoutée à la configuration (`cd65d20`) |
| « Modifier avec l'IA » s'affichait pour un simple membre et sans droit commercial | Bouton menant à un refus du serveur | Mêmes conditions que le serveur (`27b6bc2`) |
| Un appui hors de la fenêtre fermait l'import PDF, la commande IA ou la fiche d'ouvrage | Saisie perdue | La fenêtre reste ouverte. Annuler, la croix et Échap ferment toujours (`8776dc1`) |
| Après une réponse réseau perdue, un import renvoyé avec des lignes corrigées rendait l'ancien devis avec un message de succès | Anciens prix enregistrés à l'insu de l'utilisateur | L'empreinte du contenu est comparée et la demande est refusée avec `23505` (`abde28e`) |

Les contrôles des deux dernières corrections ont été vus en échec sur l'import avant d'être corrigés. L'appui extérieur est testé sur l'import et la commande IA, pas sur la fiche d'ouvrage.

## 5. Migrations nécessaires

Profil de garde `candidate_consolidation_v2_6` : les 71 versions de production, puis dans cet ordre :

| Version | SHA-256 | Effet |
| --- | --- | --- |
| `20261221120000` | `b3e475e9a22b…` | `duplicate_quote` accepte un projet cible. L'ancienne signature à trois arguments est conservée. |
| `20261221130000` | `6ed95fdc63fd…` | Table et RPC de la bibliothèque |
| `20261221140000` | `987b343e9f02…` | Entrée du radar attribuable, fermée |
| `20261221150000` | `c1076b96fc9d…` | RPC d'import PDF, entrée attribuable et fermée |

- **`20261221150000` diffère de celle de la PR #54** (`5e15b848ac62…`), à cause de la dernière correction du § 4. Il faut livrer celle-ci.
- Les quatre migrations sont additives. Les empreintes des devis, abonnements, offres et plafonds existants sont inchangées après application.
- **Aucun droit n'est ouvert** par ces migrations.
- **L'isolat n'est pas à 71** : le handoff y relève 72 versions, dont une migration du scanner et une migration enregistrée sous un autre horodatage. Il faut relire son registre avant toute application. Ce profil ne lui convient pas tel quel.

## 6. Résultats des tests

| Contrôle | Résultat |
| --- | --- |
| Tests unitaires et PGlite | 807 réussis sur 807, 99 fichiers |
| Répétition SQL complète, PostgreSQL 17.12 | Réussie, 169 contrôles, dont 34 propres à la consolidation : isolation, rôles, anonyme, falsification de totaux, révision périmée, devis accepté, double envoi simultané, repli |
| Arrondis navigateur et PostgreSQL | 288 680 lignes comparées, aucun écart |
| Parcours complet | Réussi à 360, 390, 768 et 1 440 px, sans débordement horizontal de la page |
| Parcours par fonction | Commande IA, duplication, bibliothèque et import PDF réussis |
| Typecheck et lint | Aucune erreur ; 4 anciens avertissements |
| Fonctions Edge (Deno) | 97 tests réussis |
| Garde des migrations | 33 tests réussis |
| Dépendances | Aucune vulnérabilité signalée par npm ni Deno |
| Build Next.js et Worker | Réussis. Worker de 10,18 Mio pour 64 autorisés, 175 fichiers statiques. Aucun secret trouvé dans le bundle. |
| Repli du front | Candidat, retour à `80a2740`, puis retour au candidat : pages de connexion et d'administration servies à chaque étape. Ce contrôle ne joue pas de parcours connecté. |

Contrôles non exécutés :
- CI GitHub, faute de push. L'étape ajoutée au workflow n'a donc jamais tourné en CI.
- Tests du scanner réservés à Linux : neuf du client ClamAV et un de la file.
- Réponse d'un vrai modèle d'IA, dictée et téléphone physique.

Une exécution des tests en trois lots parallèles a échoué par manque de mémoire sur le poste : délais dépassés et processus interrompus, sans assertion fausse. Le passage unique à quatre processus (`npx vitest run --maxWorkers=4`) est la référence.

## 7. Limites

Comportements déjà présents avant la consolidation, non modifiés :
- **PDF client** : la TVA et son détail sont affichés avant la remise, qui s'applique sur le TTC. La présentation est à valider avec un comptable.
- **PDF client** : quantité affichée « 27.5 », et numéro de devis très long.
- **Droits** : la vue « Rentabilité » et les coûts contenus dans les lignes sont lisibles par tout membre, même sans le droit `cost_engine_basic`. Seul le nouveau panneau de marge respecte ce droit.
- **Base** : `sync_quote_cost_items_from_estimate` enregistre 0 pour un composant de coût absent.
- **Anciens devis** : un devis enregistré avec un seul composant de coût peut porter un `cost_price` partiel, compté comme complet.

Limites des nouvelles fonctions :
- Les PDF scannés ne sont pas lus. Une remise lue sur le PDF est signalée, pas reprise.
- Les décisions du radar restent sur l'appareil.
- La commande IA n'a pas de quota mensuel dédié.
- À 768 px, « Enregistrer », « Annuler » et « Accepter et créer le chantier » font 36 px de haut. Sur téléphone, seules la croix de fermeture et les cases à cocher restent sous 44 px.

## 8. Risques résiduels

1. **Bouton IA visible dès la livraison du front.** Le droit `quote_review` est déjà ouvert dans les offres Starter, Business et Pro. Sans la fonction `edit-estimate-command`, chaque administrateur verrait un bouton en échec. Il faut publier la fonction avant le front, ou décider de fermer l'accès.
2. **Coût IA réel inconnu.** Aucune mesure n'a été faite avec un vrai modèle.
3. **Deux bibliothèques concurrentes.** Les PR #43 et #51 couvrent le même besoin.
4. **Boutons agrandis.** La correction des 44 px touche aussi des écrans existants, comme prévu par leur code.

## 9. Procédure de qualification privée

Chaque étape demande l'accord du propriétaire.

1. Pousser la branche, ouvrir une PR vers `codex/v139-local-securise` et attendre une CI verte sur ce SHA.
2. Relire le registre de l'isolat `vibvekzkhadsiabfvhkp`, puis établir et répéter en local le profil qui lui correspond.
3. Sauvegarder l'isolat, appliquer les migrations manquantes dans l'ordre du § 5, puis vérifier que les trois droits sont fermés.
4. Publier `edit-estimate-command`, puis le Worker de qualification.
5. Ouvrir les fonctions à une seule entreprise de test, en **deux actions auditées** : passer chaque fonction en mode `beta`, puis accorder l'exception à l'entreprise. Une exception seule n'ouvre rien tant que le mode est `closed`.
6. Jouer les dix étapes du parcours métier, puis dix commandes IA réelles avec mesure du coût.
7. Vérifier sur un téléphone physique, dictée comprise.

**Critères de réussite :** aucun enregistrement sans confirmation, totaux identiques entre écran, base et PDF, aucun coût interne dans le PDF client, aucun accès depuis une autre entreprise.

## 10. Procédure de repli

Du plus léger au plus lourd :
1. **Une entreprise** : exception `deny`, ou retrait de l'exception.
2. **Une fonction, partout** : mode `closed`. L'arrêt est global et l'emporte sur toute exception. Il est testé pour la bibliothèque, le radar et l'import ; les devis et la bibliothèque sont conservés.
3. **Le front** : rétablir le Worker précédent. En production, il s'agit de la version `ebe5f5bf-8b48-4f68-8455-38e4217f95ad`, selon le handoff. L'ancienne interface garde son appel de copie à trois arguments, testé sur la nouvelle base.
4. **La base** : ne rien supprimer. Les migrations sont additives et les devis créés restent des devis normaux. Aucune restauration automatique de données.

## 11. Prochaine priorité de la feuille de route

- **Cahier maître, partie I § 8** : après la vague 1A (devis), la vague 1B, soit les tâches issues du devis accepté, les affectations, le pointage et la rentabilité par tâche.
- **`AGENTS.md`** place avant elle l'analyse des factures fournisseurs (7) et l'historique des prix d'achat (8). Le cahier les met en vague 3.
- **Recommandation** : commencer par la génération des tâches depuis un devis accepté (priorité 11). Elle réutilise les devis consolidés ici, et le pointage et la rentabilité en dépendent. Il faut d'abord choisir entre l'étude #44 et une reprise sur cette base.

## 12. Avis

| Périmètre | Avis | Motif |
| --- | --- | --- |
| Consolidation locale | GO | Les contrôles du § 6 sont réussis |
| Qualification privée | GO technique, accord requis | Commencer par la CI et le registre de l'isolat |
| Production | NO GO | Ni CI, ni isolat, ni IA réelle, ni téléphone physique |
| Ouverture commerciale | NO GO | Coût IA, quotas et présentation de la TVA après remise à trancher |

Un avis technique favorable n'autorise aucun déploiement.
