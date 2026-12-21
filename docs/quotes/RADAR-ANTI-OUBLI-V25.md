# Radar anti-oubli — V2.5, contrôles déterministes

Priorité 5 de la feuille de route (AGENTS.md). Référence : cahier maître, partie I § 5. Cette version livre la **partie déterministe** : sans IA, sans migration, sans écriture dans le devis.

## Existant

Le cahier demande de réutiliser `btp-quote-auditor` « si confirmé dans le code ». Vérification faite, ce n'est qu'un rôle d'expert du moteur d'affinage de projet (`supabase/functions/_shared/btp-refinement.ts`), pas un auditeur de devis appelable. Les recommandations IA viendront donc dans un second temps, en réutilisant le cadre de la commande IA (PR #49) une fois son essai réel mesuré.

## Fonctionnement

- **Lancement** : à la demande, par le bouton « Contrôler avant envoi » dans les vues Chiffrage et Rentabilité, y compris pendant la modification. Jamais en vue client.
- **Contenu de chaque point** :
  - le motif ;
  - la gravité : haute, moyenne ou information ;
  - le lot concerné ;
  - l'action manuelle proposée ;
  - deux boutons, « Traité » et « Non applicable », réversibles par « Rouvrir ».
- **Aucune correction automatique.** La mention « ne garantit pas la conformité réglementaire » est affichée en permanence.
- **Cache** : le résultat est gardé par devis et par révision (`localStorage`), avec l'empreinte de tout ce que le radar lit : lignes, coûts connus, exclusions, conditions, délai.
  - Si le contenu change, le panneau signale que le contrôle est périmé.
  - En le relançant, on garde les décisions sur les points qui existent encore.
  - Les décisions restent sur l'appareil. Les partager entre utilisateurs demandera une table dédiée, avec migration et accord.

## Règles (`lib/quote-radar.ts`)

| Règle | Gravité | Déclencheur |
| --- | --- | --- |
| Ligne sans intitulé | Haute | Poste vide. |
| Quantité nulle | Haute | Quantité ≤ 0 ou invalide. |
| Prestation à 0 € | Haute | Intitulé et quantité présents, prix nul. |
| Même prestation à deux prix | Haute | Même intitulé et même unité, sans tenir compte des accents ni de la casse, avec des prix différents. |
| Prestation en double | Moyenne | Même intitulé et même unité, au même prix. |
| Lot sans ligne | Moyenne | Catégorie vide. |
| Exclusions non précisées | Moyenne | « Options non comprises » vide. |
| Évacuation des gravats | Moyenne | Dépose, démolition ou curage, sans évacuation, benne ni déchetterie. |
| Préparation avant peinture | Info | Peinture sans rebouchage, enduit, ponçage ni impression. |
| Préparation du sol | Info | Carrelage de sol, parquet ou sol souple, sans ragréage, primaire ni chape. |
| Raccordements sanitaires | Info | Receveur, baignoire, lavabo, WC…, sans raccordement, robinetterie ni évacuation. |
| Protection et nettoyage | Info | Au moins 3 lignes, et aucune mention de protection ni de nettoyage, dans les lignes comme dans les conditions. |
| Délai d'exécution absent | Info | Champ vide. |
| TVA réduite : justificatif | Info | Ligne à 10 % ou 5,5 %, et aucune mention d'attestation. Ce n'est pas un avis fiscal. |
| Quantité fractionnaire à l'unité | Info | Unité « u » avec une quantité non entière. |
| Coût interne inconnu | Info | Ligne facturée sans coût prévu (voir la marge V2.4). |

Les règles métier comparent des mots, sans tenir compte des accents ni de la casse. Elles signalent un **oubli possible**, jamais une erreur certaine.

## Vérifications

- **Unitaires** (`tests/quote-radar.test.ts`), 17 cas :
  - devis propre sans alerte ;
  - chaque règle déclenchée, puis levée par son complément ;
  - doublons, selon le prix et l'unité ;
  - tri par gravité et identifiants uniques ;
  - empreinte stable, modifiée par le contenu lu, insensible au reste.
- **Navigateur** (`tests/quote-assemblies.e2e.mjs`, téléphone 390 px) :
  - lancement et 4 points attendus ;
  - « Non applicable » ;
  - persistance après rechargement ;
  - contrôle signalé périmé après un changement de quantité ;
  - aucun enregistrement du devis.

## Hors périmètre V2.5

- Recommandations IA séparées des détections déterministes.
- Décisions partagées entre utilisateurs et historisées.
- Règles par métier paramétrables.
- Blocage de l'envoi tant que des points de gravité haute sont ouverts. Ce blocage relève d'une décision produit.
