# Qualification privée V2.6 : procédure

Datée du 22 décembre 2026. **Aucune étape de cette page n'a été exécutée.** Chacune demande l'accord explicite du propriétaire. Cible unique : l'isolat `vibvekzkhadsiabfvhkp`. La production `fwuwzoxanrmsobwfnbxe` n'est jamais concernée.

## 1. Migrations candidates

À prendre dans le SHA final de la PR #55, dans cet ordre, sans en sauter :

| Version | SHA-256 | Effet |
| --- | --- | --- |
| `20261221120000` | `6411aa2ecc7b6dad7e494239ffe5ef5b60768191dc7ca0600e6e9a21eab959e6` | Duplication vers un projet |
| `20261221130000` | `95459d40fda4216f4c4e19d876bea94b82599c4a96d943f00294d2a3a2bdb5c5` | Bibliothèque d'ouvrages |
| `20261221140000` | `2e41c7695d201e4a7458a4446c54af78c05ec37f4e1c252a9f1a6cfbf9195dac` | Entrée du radar |
| `20261221150000` | `681f0db3affe2604f944a36dce6bf94b6a275d1e240ad1a56d6c8379ec916fa9` | Import PDF, **version consolidée** |
| `20261222100000` | `67ce071b5fb4c6b422522d130025974a2827cfb08fc48beb4fabf86160e70a33` | Confidentialité des coûts |
| `20261222110000` | `00c3ba11371a7c2bd232cd3f24fc1af3f1e8763bee4ca14b1e843a6986007135` | Couverture des coûts d'un budget |

- **Import PDF :** la PR #54 contient une autre version sous le même numéro (`f0752156ea1e…`). Ne jamais l'appliquer. Si elle est déjà enregistrée sur l'isolat, arrêter : il faut une migration corrective, pas un remplacement.
- **Empreintes :** elles portent sur le contenu Git, en fins de ligne LF. Une copie de travail Windows est en CRLF et donne d'autres valeurs. Contrôler et extraire les fichiers avec `git show <SHA>:supabase/migrations/<fichier> | sha256sum`, puis appliquer ce contenu-là.

### Dépendances

| Migration | Dépend de |
| --- | --- |
| `…120000` | `duplicate_quote`, révision des devis |
| `…130000` | Catalogue commercial, droits des administrateurs |
| `…140000` | Catalogue commercial |
| `…150000` | Catalogue commercial, limites de projets et de devis |
| `…222100000` | **`…120000`** : elle modifie la fonction de duplication à quatre arguments. Elle s'arrête d'elle-même si une définition diffère de celle attendue. |
| `…222110000` | `accept_estimate_and_create_job`, synthèse financière, **`…222100000`** |

## 2. Registre de l'isolat

| Moment | Production | Isolat |
| --- | ---: | ---: |
| Avant | 71 | **72** |
| Après les six migrations | 77 | **78** |

L'isolat a deux particularités, à conserver :

1. `20261212171405` au lieu de `20261212165529` : même script de duplication des documents, autre horodatage.
2. Une migration du scanner, absente de la production. D'après le dépôt, il s'agit de `20261215100000_plan_scan_incident_visibility`. **À confirmer** par lecture du registre.

**Compatibilité vérifiée en local** : sur PostgreSQL 17, les six migrations ont été appliquées après cette migration du scanner. Les 68 contrôles SQL de la consolidation passent. L'écart d'horodatage est sans effet, car le script est le même.

**Conséquences :**
- Ne pas utiliser `supabase db push` : l'outil tenterait d'appliquer `20261212165529`. Appliquer les six fichiers un par un, chacun dans une transaction, avec son enregistrement au registre.
- Le profil `candidate_consolidation_v2_6` (77) décrit la production, pas l'isolat. Créer le profil de l'isolat à partir du registre réellement lu.
- Tout autre écart arrête la procédure.

## 3. Fonctions serveur

| Fonction | À publier | Pourquoi |
| --- | --- | --- |
| `edit-estimate-command` | Oui | L'isolat porte la version `5597fc5`, antérieure à la réponse de disponibilité. Avec elle, le bouton IA reste masqué. |
| `generate-estimate` | Oui | Un coût inconnu n'est plus enregistré comme zéro |
| Autres fonctions | Non | Sans changement utile dans ce lot |

L'isolat n'a pas de clé de fournisseur IA d'après le dernier relevé. `edit-estimate-command` y répondra donc « indisponible », et l'interface masquera le bouton. C'est le comportement voulu. Ajouter une clé demande un accord distinct, avec un budget.

### Mécanisme de disponibilité

Avant d'afficher « Modifier avec l'IA », l'interface interroge la fonction en `GET`, sans appel au modèle ni coût. Le bouton n'apparaît que si la fonction répond, avec le contrat attendu `quote-command-v1`, qu'une clé est configurée et que l'arrêt d'urgence est inactif. Fonction absente, ancienne, en erreur ou muette pendant quatre secondes : le bouton reste masqué. L'édition manuelle fonctionne toujours. Le serveur garde ses propres contrôles.

## 4. Ordre impératif

| Étape | Action | Continuer si |
| --- | --- | --- |
| 0 | CI verte sur le SHA final. Accord écrit pour les étapes 1 à 6. | SHA et accord notés |
| 1 | Lire l'isolat sans rien écrire : registre, droits, fonctions, versions publiées, noms des secrets | 72 versions, deux écarts connus |
| 2 | Sauvegarder la base et noter la version du Worker | Restauration vérifiée sur une base locale |
| 3 | Appliquer les six migrations, une par une | Registre à 78, trois fonctions fermées, empreintes des devis inchangées |
| 4 | Publier `edit-estimate-command`, puis `generate-estimate` | Appel sans session refusé, `GET` autorisé conforme |
| 5 | Publier l'interface sur le Worker de qualification | Pages servies, bouton IA cohérent avec le `GET` |
| 6 | Ouvrir les fonctions à une entreprise de test | Aucune autre entreprise n'a changé |
| 7 | Jouer la recette | Critères ci-dessous |

**Base, puis fonctions, puis interface.** Dans l'ordre inverse, l'interface appellerait des fonctions absentes.

## 5. Droits de l'entreprise pilote

- `library_assemblies`, `quote_gap_review` et `quote_pdf_import` sont **fermées** après les migrations.
- L'ouverture demande **deux actions auditées** : passer la fonction en mode `beta`, puis accorder l'exception à l'entreprise. Une exception seule ne suffit pas en mode `closed`.
- `quote_review` et `cost_engine_basic` dépendent de l'offre. Vérifier l'offre de l'entreprise de test sans la modifier.
- Après `20261222100000`, tout simple membre perd la vue des coûts. L'accorder à un compte de test pour jouer le cas « autorisé ».

## 6. Recette

1. Importer un PDF synthétique, corriger, compléter depuis la bibliothèque, contrôler marge et radar, dupliquer, exporter le PDF, accepter.
2. Se connecter en membre simple : aucun coût, ni à l'écran, ni dans les réponses réseau. Répéter après accord, puis après retrait.
3. Se connecter depuis une seconde entreprise : aucun accès.
4. Ouvrir d'anciens devis et chantiers : montants identiques. Budgets anciens : « Non calculable » si leur couverture est inconnue.
5. Contrôler sur un téléphone physique, dictée comprise.
6. Commandes IA réelles : **lot séparé**, avec clé, budget et accord.

**Réussite :** aucun enregistrement sans confirmation, totaux identiques entre écran, base et PDF, aucun coût interne envoyé à une personne non autorisée ni imprimé, aucun accès croisé.

## 7. Retours arrière

Du plus léger au plus lourd :

| Situation | Action | Effet |
| --- | --- | --- |
| Une entreprise | Retirer l'exception | Fonction fermée pour elle, données conservées |
| Une fonction | Mode `closed` | Fermeture pour tous |
| Commande IA | Arrêt d'urgence IA | Bouton masqué au prochain chargement. **Attention : arrête aussi les autres fonctions IA.** |
| Interface | Rétablir le Worker précédent | Voir ci-dessous |
| Fonctions serveur | Republier la version précédente | L'ancienne `edit-estimate-command` masque le bouton |
| Base | **Ne pas défaire.** Migration corrective si besoin. | Aucune perte de devis |

**Interface précédente sur la nouvelle base.** `tests/rollback-journeys.e2e.mjs` joue, dans un navigateur et sur PostgreSQL, le candidat, puis l'interface servie en production (`80a2740`), puis de nouveau le candidat, sur les mêmes données :

| Parcours | Interface précédente |
| --- | --- |
| Projets et devis brouillons | Lecture, modification et enregistrement. Les coûts saisis sont conservés. |
| Devis importés | Restent des devis normaux, lisibles et modifiables |
| Devis acceptés | Lisibles, figés, empreinte identique |
| Bibliothèque et import | Écrans absents, données conservées, retrouvées au retour |
| Chantiers | Inchangés pour les dirigeants et administrateurs. **Liste vide pour les simples membres.** |
| Coûts internes | Toujours protégés : la règle est dans la base |

## 8. Accords nécessaires

1. Lecture de l'isolat (étape 1).
2. Sauvegarde, puis application des six migrations.
3. Publication des deux fonctions serveur.
4. Publication du Worker de qualification.
5. Ouverture à une entreprise de test nommée.
6. Plus tard : clé IA de test, nombre d'appels et budget maximal.
