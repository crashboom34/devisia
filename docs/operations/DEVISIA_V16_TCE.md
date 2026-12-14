# V1.6 · Étude de déboursé par lot

Branche `codex/v16-chiffrage-tce` depuis [#39](https://github.com/crashboom34/devisia/pull/39), commit `18cd1955223f7fe8e935df8c8efc5269cc010701` et [CI 49356568017](https://github.com/crashboom34/devisia/actions/runs/49356568017). Développement local synthétique uniquement. Aucun prix ci-dessous ne provient d’un fournisseur ou d’un client.

## Ce que l’entreprise contrôle

Sur **Maison des pins → Chiffrage → Chiffrage TCE**, choisir le lot, examiner le relevé, vérifier les colis, renseigner la date des prix puis contrôler les écarts. La vue « Révisions » restitue les paramètres d’achat et de pose. La commande « Figer cette étude » sauvegarde une révision interne, sans modifier le devis du client. L’artisan conserve son chiffrage manuel habituel si l’outil est suspendu.

On chiffre le déboursé direct HT des quatre ouvrages d’essai, hors frais généraux, vente, TVA et marge. L’écart compare les quantités à poser avec les postes du devis. Les pertes, colis et temps de pose n’y sont jamais ajoutés. Le prix de vente reste distinct du coût interne. Le rendu de l’étude ne crée ni export client, ni commande, ni dépense réelle.

## Calcul de référence du 14 décembre 2026

Les deux PDF admis sont ceux de [l’étude BIM](DEVISIA_V15_BIM.md). Les identités sont contrôlées avant le calcul des surfaces. La cote confirme l’échelle dans sa tolérance de 10 mm. Un contrôle de profondeur à 6,405 m ne dilate pas le plan de 6,40 m. Cette tolérance ne garantit pas une précision de surface sur un chantier réel.

- Film. Le contour de 10,80 × 6,40 m donne 69,12 m². Les 5 % de recouvrement portent le besoin à 72,576 m².
- Doublage. Les 30,24 m² du mur sud sont diminués de deux baies et d’une porte, soit 8,568 + 2,5228 + 4,806 = 15,8968 m². Reste 14,3432 m². Les découpes justifient 8 % de pertes.
- Peinture. Le périmètre de 34,40 m multiplié par 2,80 m donne 96,32 m². Déduire une seule fois les mêmes ouvertures laisse 80,4232 m². Les raccords ajoutent 5 % à la matière. La couverture du pot et la cadence incluent les deux couches.
- Électricité. Le relevé manuel indique 21 points avec son motif. Le carton contient dix unités. Trois cartons fournissent 30 unités, dont neuf ne sont pas posées.

| Ouvrage | Besoin avec pertes | Conditionnement et coût HT | Achat | Rendement | Heures | Main-d’œuvre | Déboursé HT |
|---|---:|---|---:|---:|---:|---:|---:|
| GO-01 | 72,576 m² | 3 × 25 m² à 38,40 € | 115,20 € | 24 m²/h | 2,88 | 120,96 € | 236,16 € |
| DB-01 | 15,490656 m² | 6 × 3 m² à 24,90 € | 149,40 € | 2 m²/h | 7,1716 | 301,21 € | 450,61 € |
| PE-01 | 84,44436 m² | 4 × 25 m² à 62,50 € | 250,00 € | 5 m²/h | 16,08464 | 643,39 € | 893,39 € |
| EL-01 | 21 u | 3 × 10 u à 48,00 € | 144,00 € | 4 u/h | 5,25 | 241,50 € | 385,50 € |
| **Total** | | | **658,60 €** | | **31,38624** | **1 307,06 €** | **1 965,66 €** |

Les taux horaires sont de 42 €, 42 €, 40 € et 46 €. Le moteur Plans calcule le plafond sur le besoin avant arrondi de présentation. Les heures de pose correspondent à la quantité installée divisée par le rendement, au millionième d’heure. Le calcul du coût multiplie ensuite cette durée par le taux horaire en centimes et arrondit une seule fois par ligne au centime le plus proche. Les totaux additionnent des entiers sûrs.

Sur le devis accepté DEV-TCE-001, le film et les points électriques concordent. Les 16 m² de doublage laissent un écart de −1,6568 m². Le poste peinture manque. Une quantité corrigée à la main exige son motif. Les corrections restent propres à l’étude et n’altèrent ni les PDF ni les objets BIM.

## Accès et conservation

- `tce_costing` est une capacité distincte, fermée sur les trois offres à l’installation. Le centre commercial pilote ses interfaces habituelles. L’accès nécessite aussi la reconstruction BIM, les métrés et la 3D. Deux commutateurs privés permettent de fermer la lecture ou l’enregistrement.
- Les RPC remontent les seules études autorisées de l’entreprise et du chantier. Les responsables doivent avoir le rôle propriétaire ou administrateur de l’entreprise. Les autres membres et le super-administrateur sans ce rôle restent exclus des coûts.
- Le serveur lie le dossier au devis accepté. Il fige les références des pièces et des postes, les codes, la règle de calcul, les conditions datées et le motif de chaque écart manuel. Les montants calculés ne sont jamais acceptés du client. Les tables privées sont protégées par RLS et leurs accès directs sont révoqués.
- Un changement de version invalide une demande en attente d’enregistrement. Une interruption de réponse se traite avec la même clé. Le client relit l’historique avant de confirmer l’opération. Les 24 révisions les plus récentes sont visibles, sans effacement de l’historique ni nouveau quota commercial.
- Aucun appel IA. Aucune clé serveur sur le poste client. La base et le serveur Web doivent tous deux rester sur la boucle locale en développement. La production ne peut pas ouvrir l’étude par un simple changement de drapeau public.

## Recette et limites

Sur PostgreSQL 17 jetable en boucle locale, partir du gabarit BIM intact et exécuter `python3 supabase/tests/tce-rehearse.py --port 55457 --suffix ci --evidence-dir "$RUNNER_TEMP/tce-database"`. Le répertoire de preuve doit être neuf, absolu et hors dépôt, sous un répertoire temporaire existant. Le profil dédié à 74 versions contient une migration additive. Aucun envoi vers les bases de qualification ou de production. Les variables de développement et la séquence de démarrage figurent dans [qualification.yml](../../.github/workflows/qualification.yml).

Le parcours `tests/tce-project.e2e.mjs` utilise Chromium à 1 440 et 390 px, les deux PDF synthétiques, des sessions de test et un transport local qui appelle les fonctions PostgreSQL sous le rôle authentifié. Il contrôle les valeurs, le refus des saisies incomplètes, la perte de réponse, le rechargement, la séparation du devis et la fermeture sur révocation. Les tests de calcul exercent les options, postes dupliqués, unités incompatibles, références obsolètes et le modèle d’export client existant.

La recette intégrée est limitée à un devis synthétique accepté dont les références de poste sont explicites, quatre ouvrages et deux sources admises. Une pièce ambiguë peut fermer la lecture. Il n’y a ni reconnaissance automatique de nouveaux postes ni moteur de prescription réglementaire. Les durées locales incluent le serveur de développement. Le CPU d’un Worker en service et les performances d’un dossier professionnel restent non mesurés.

## Livraison et repli

Conserver la branche et sa PR indépendantes. Avant toute ouverture future, faire autoriser le périmètre, vérifier la sauvegarde, les rôles réels, la portée des entreprises, les postes et les prix sur un jeu représentatif et mesurer la charge de la plateforme. Une étude supplémentaire nécessiterait de référencer explicitement ses pièces et son devis.

Pour se replier, fermer les écritures, contrôler les opérations en cours, suspendre la capacité et désactiver le module local. Conserver les lignes figées et les documents. Le candidat V1.5 et le chiffrage manuel restent utilisables. Ne jamais réécrire les versions acceptées ni restaurer une base de production pour ce repli.
