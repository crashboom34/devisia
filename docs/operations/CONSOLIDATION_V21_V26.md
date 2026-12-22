# Consolidation V2.1 à V2.6 — rapport de qualification

Daté du 22 décembre 2026. Branche `integration/v26-consolidation-qualification`, issue de `80a2740`, dans le worktree `D:\Devisia-integration-v26`. [PR #55](https://github.com/crashboom34/devisia/pull/55), en brouillon vers `codex/v139-local-securise`. Rien n'est fusionné, déployé ni appliqué sur une base distante. Aucun appel IA payant. Données uniquement synthétiques.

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
| après `f69c00a` | Préqualification : confidentialité, couverture des coûts, disponibilité de la commande IA, repli étendu |

## 3. Fonctions intégrées

Un devis PDF importé peut être corrigé, complété depuis la bibliothèque, modifié par la commande IA, contrôlé (marge et radar), dupliqué vers un autre projet, puis exporté en PDF client. Ce parcours complet a été joué dans un vrai navigateur, relié à un vrai PostgreSQL 17 qui porte les 71 migrations de production et les six nouvelles. Seule la réponse du modèle d'IA est simulée.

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

Ajoutées pendant la préqualification du 22 décembre :

| Anomalie | Conséquence | Correction |
| --- | --- | --- |
| Coûts, budgets et marges accessibles à tout membre de l'entreprise | Données confidentielles exposées | Règle portée par la base, accord nominatif : [confidentialité](../architecture/CONFIDENTIALITE_RENTABILITE.md) |
| À l'acceptation, un coût manquant comptait pour zéro dans le budget | Marge de chantier flatteuse | Couverture enregistrée avec le budget, marge « Non calculable » |
| La génération IA écrivait 0 pour un coût inconnu | Coût faux pris pour une valeur | Le coût reste absent : [coûts et quantités](../metier/COUTS-ET-QUANTITES-V26.md) |
| Bouton IA affiché même sans fonction serveur | Commande vouée à l'échec | Le bouton attend la réponse de la fonction publiée |
| La CI répétait le repli vers `1c6dabe`, un frontend qui n'est plus servi | Preuve de repli sans valeur | Référence `80a2740`, avec parcours connectés |

## 5. Migrations nécessaires

Profil de garde `candidate_consolidation_v2_6` : les 71 versions de production, puis dans cet ordre :

| Version | SHA-256 | Effet |
| --- | --- | --- |
| `20261221120000` | `6411aa2ecc7b…` | `duplicate_quote` accepte un projet cible. L'ancienne signature à trois arguments est conservée. |
| `20261221130000` | `95459d40fda4…` | Table et RPC de la bibliothèque |
| `20261221140000` | `2e41c7695d20…` | Entrée du radar attribuable, fermée |
| `20261221150000` | `681f0db3affe…` | RPC d'import PDF, entrée attribuable et fermée |
| `20261222100000` | `67ce071b5fb4…` | Coûts internes réservés aux personnes autorisées |
| `20261222110000` | `00c3ba11371a…` | Couverture des coûts des budgets de chantier |

Empreintes du contenu Git, en LF. Les valeurs publiées auparavant dans ce tableau venaient d'une copie Windows en CRLF : elles ne doivent plus servir de référence.

- **`20261221150000` diffère de celle de la PR #54** (`f0752156ea1e…`), à cause de la dernière correction du § 4. Il faut livrer celle-ci.
- Les six migrations sont additives pour les données. `20261222100000` **retire** en revanche des droits de lecture aux simples membres, selon la décision du propriétaire. Les empreintes des devis, abonnements, offres et plafonds existants sont inchangées après application.
- **Aucun droit n'est ouvert** par ces migrations.
- **L'isolat n'est pas à 71** : le handoff y relève 72 versions, dont une migration du scanner et une migration enregistrée sous un autre horodatage. Il faut relire son registre avant toute application. Ce profil ne lui convient pas tel quel. Voir la [procédure privée](QUALIFICATION_PRIVEE_V26.md).

## 6. Résultats des tests

Résultats locaux du 22 décembre, après la préqualification. Ceux de la CI sont dans la [PR #55](https://github.com/crashboom34/devisia/pull/55).

| Contrôle | Résultat |
| --- | --- |
| Tests unitaires et PGlite | 834 réussis sur 834, 102 fichiers, avec les délais de la CI |
| Répétition SQL complète, PostgreSQL 17 | 207 contrôles réussis : isolation, rôles, anonyme, confidentialité, couverture des coûts, falsification de totaux, révision périmée, devis accepté, envois simultanés |
| Registre de l'isolat simulé en local | Les six migrations passent après la migration du scanner |
| Arrondis navigateur et PostgreSQL | 288 680 lignes comparées avant la préqualification, aucun écart |
| Parcours complet et confidentialité | Réussis à 360, 390, 768 et 1 440 px |
| Repli étendu de l'interface | Candidat, `80a2740`, candidat : devis, projets, bibliothèque, import, document accepté, chantiers, membre |
| Parcours par fonction | Commande IA (dont fonction indisponible), duplication, bibliothèque et import PDF réussis |
| Diagnostic des anciens devis | 8 cas synthétiques classés comme prévu |
| Typecheck et lint | Aucune erreur ; 4 anciens avertissements |
| Fonctions Edge (Deno) | 97 tests réussis |
| Garde des migrations | 33 tests réussis |

Contrôles non exécutés :
- Isolat distant, vrai modèle d'IA, dictée et téléphone physique.
- Diagnostic sur les devis réels.

Les navigateurs parlent à un vrai PostgreSQL par un pont de test, qui remplace l'authentification et l'API de Supabase. Seul l'isolat prouvera le comportement avec les vrais services.

## 7. Limites

Comportements déjà présents avant la consolidation, non modifiés :
- **PDF client** : la TVA et son détail sont affichés avant la remise, qui s'applique sur le TTC. Voir le [diagnostic](../metier/TVA-REMISES-DIAGNOSTIC-V26.md).
- **PDF client** : quantité affichée « 27.5 », et numéro de devis très long.
- **Base** : `sync_quote_cost_items_from_estimate` enregistre 0 pour un composant de coût absent. La couverture enregistrée avec le budget empêche désormais de lire ce zéro comme un coût connu.
- **Anciens devis** : certains ont des coûts partiels comptés comme complets. Un [diagnostic en lecture seule](../metier/COUTS-ET-QUANTITES-V26.md) les repère, il n'a pas été lancé sur les données réelles.

Limites des nouvelles fonctions :
- Les PDF scannés ne sont pas lus. Une remise lue sur le PDF est signalée, pas reprise.
- Les décisions du radar restent sur l'appareil.
- La commande IA n'a pas de quota mensuel dédié. Voir la [proposition](../ai/QUOTAS-COMMANDES-IA.md).
- Un coût fixe augmente avec la quantité de sa ligne. L'isoler sur une ligne au forfait.
- À 768 px, « Enregistrer », « Annuler » et « Accepter et créer le chantier » font 36 px de haut. Sur téléphone, seules la croix de fermeture et les cases à cocher restent sous 44 px.

## 8. Risques résiduels

1. **TVA affichée avant remise** sur le PDF client. Le total à payer est juste, la TVA imprimée ne l'est pas.
2. **Coût IA réel inconnu.** Aucune mesure avec un vrai modèle, et aucun quota dédié.
3. **Confidentialité non appliquée à distance.** Elle ne protège l'isolat et la production qu'après la migration `20261222100000`.
4. **Simples membres.** Ils perdent la vue des coûts à la migration. À annoncer aux entreprises avant toute mise en production.
5. **Anciens budgets.** Leur marge s'affichera « Non calculable » faute de couverture connue.
6. **`main` en retard** sur la production. La base de travail reste `80a2740`.

## 9. Qualification privée et repli

Voir la [procédure](QUALIFICATION_PRIVEE_V26.md) : empreintes, registre attendu, ordre, droits de l'entreprise pilote et retours arrière.

En production, l'interface de repli est le Worker `ebe5f5bf-8b48-4f68-8455-38e4217f95ad`, selon le handoff.

## 10. Prochains lots

Voir les [dépendances et l'ordre proposé](../product/DEPENDANCES-PROCHAINS-LOTS.md).

## 11. Avis

| Périmètre | Avis | Motif |
| --- | --- | --- |
| GitHub, PR en brouillon | GO | Branche publiée sans donnée sensible ni déploiement. La fusion reste interdite sans accord. |
| Qualification privée | GO technique, accord requis | Commencer par la lecture seule de l'isolat |
| Production | NO GO | Ni isolat, ni IA réelle, ni téléphone physique |
| Ouverture commerciale | NO GO | TVA après remise, coût et quotas IA à trancher |

Un avis technique favorable n'autorise aucun déploiement.
