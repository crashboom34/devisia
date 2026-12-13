# Devisia Vision · prototype V1.4

## Ce que l’on peut essayer

La branche `codex/v14-vision` part du candidat V1.3.8 `a60a02d7f32a6b47039642ce3d242a18ae0f91ef`. Elle ne crée aucune route publique de génération, migration, clé ou dépendance. Le livrable principal est un fichier HTML autonome qui fonctionne depuis le disque. Les deux encarts de préparation dans l’administration sont réservés au Super Administrateur.

Depuis un dépôt muni des versions du fichier de verrouillage, avec Node 22.23.5, exécuter `npm run vision:build`. Le fichier est créé sous `out/`. Un chemin HTML explicite peut être passé après `--`. Un fichier existant est refusé pour préserver l’exemplaire précédent. Ouvrir le fichier généré dans un navigateur moderne.

1. Lire **Dossier**, puis les trois pièces de la maison fictive. Le plan est coté, l’élévation donne la hauteur des baies et la vue témoin est une illustration qui tient lieu de photo pour la démonstration.
2. Revenir à **Atelier**, choisir une inspiration ou composer enduit, teinte et menuiseries. Cliquer sur **Créer une variante**.
3. Passer en **Intérieur**, modifier le décor du séjour et enregistrer une deuxième variante. Les deux vues partagent la palette et les ouvertures.
4. Activer **Comparer** et choisir la référence de gauche. La glissière accepte le clavier. Les deux côtés conservent le même point de vue. L’historique permet de reprendre les choix de chaque proposition, de voir ses sources et de la comparer à l’aperçu.
5. Ouvrir **Budget fictif** pour modifier la référence de coût. Cette sélection n’agit pas sur le dessin. L’historique est propre à l’onglet et disparaît au rechargement. Aucun document métier, prix réel ou compte n’est accepté par ce fichier.

## Sources et limites géométriques

Le dossier [RIVE-03](../../prototype/vision/dossier.ts) est écrit pour ce test. Il ne contient aucun relevé client. Les dimensions sont pré-renseignées en mètres. L’analyse vérifie la présence des références, le gabarit et chaque ouverture. Une baie qui chevauche une autre, sort du mur, dépasse le plafond ou porte une référence déjà utilisée bloque l’enregistrement.

| Pièce | Information retenue | Limite |
| --- | --- | --- |
| P01 · C | Contour de 10,80 × 6,40 m, côté sud et axes des ouvertures | L’emprise de 69,12 m² inclut le contour extérieur. Aucune surface habitable n’est déduite. |
| F02 · B | Hauteur libre de 2,80 m, acrotère à 3,28 m, baies B01 et B02, porte P01 | La somme des ouvertures vaut 15,8968 m², affichée à 15,90 m². Aucune quantité commandable n’en découle. |
| V03 · A | Témoin synthétique commun aux variantes | Le jardin, la pergola, le mobilier, l’éclairage et la texture sont indicatifs. |

[Le calcul de projection](../../prototype/vision/projection.ts) utilise les quatre coins de chaque baie depuis deux positions d’observation. Le côté droit de la façade devient le côté gauche vu du séjour. Aucune variante ne réécrit les dimensions. Une référence, une révision ou un gabarit différent empêche la comparaison. Chaque enregistrement associe les pièces, la géométrie, les finitions, le cadrage d’origine, l’instant et la référence de calcul.

Il s’agit de perspectives vectorielles illustratives. L’analyse de documents réels, la photographie, l’extraction automatique d’échelle, la reconstruction BIM et le réalisme d’un fournisseur ne sont pas qualifiés. Un plan de chantier, une commande ou une garantie de conformité exigent une vérification humaine indépendante.

## Contrôle commercial et technique

Le [registre des opérations](../../lib/vision/rules.ts) est partagé par les deux panneaux administratifs. Les capacités sont réutilisées pour éviter une deuxième définition des droits. Les six actions présentent le même état fermé dans les centres commercial et IA.

| Opération prévue | Contrôle associé | Condition pour une version ultérieure |
| --- | --- | --- |
| Dossier, palette, comparaison et historique | `plan_vision` | Rôle, entreprise, chantier et pièces autorisés. Toute lecture distante de document nécessite aussi les contrôles du format et du module. |
| Projection extérieure ou intérieure | `architectural_render` | Conserver le prérequis `plans_architectural`, le droit sur les sources, le quota de génération et le contrôle IA. |
| Lecture ou contre-lecture distante | `plans_document_ai`, `plan_visual_image`, `plan_visual_pdf`, `plan_cross_review` selon le cas | Aucun de ces traitements ne figure dans le prototype. |

Les sept clés réelles sont fermées, indisponibles et non modifiables dans le registre contrôlé. Le [test PostgreSQL](../../supabase/tests/vision-closed.sql) s’exécute en transaction annulée sur base locale. Il vérifie les sept refus sur le serveur, 21 tentatives de matrice d’offre et sept droits individuels temporaires, ainsi que l’absence d’accès depuis le chantier. Les demandes de contrôle sur Plans doivent réussir, sinon la répétition échoue.

Le [simulateur](../../prototype/vision/simulator.ts) ne représente qu’une entreprise fictive. Il exerce l’affectation aux trois offres, un avantage ciblé dans une période semi-ouverte, le retrait, le refus explicite et la suspension prioritaire. Les variantes conservées ne sont pas effacées à l’expiration. Le scénario Business local n’accorde aucun droit réel. Aucun contrôle local ne vaut autorisation serveur. Les paramètres envoyés par un futur navigateur ne feront jamais foi.

Le plafond d’exercice est de 400 000 micro-USD et le quota de douze variantes pour cette session seulement. Chaque demande admissible ajoute une seule entrée. Une erreur de géométrie, de droit ou de plafond laisse le cumul et les variantes précédentes intacts. Le plafond réel, les réservations, les tarifs Stripe et le routage des devis restent intacts.

## Étude de coût au 13 décembre 2026

Les références sont des coûts unitaires documentés en dollars américains. Leur accès par le compte Devisia n’a pas été essayé. Il n’y a eu ni appel de découverte fournisseur ni génération facturée. Le coût supplémentaire de cette démonstration est de **0 €**.

| Référence publique | Entrée texte et image par million de jetons | Sortie image par million | Hypothèse de sortie | Exemple complet |
| --- | --- | --- | --- | --- |
| [GPT-Image-2.6 Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst) | 5 et 8 USD | 30 USD | 824 jetons | 0,039508 USD |
| [GPT-Image-2.6 Flare](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare) | 5 et 8 USD | 30 USD | 824 jetons | 0,039508 USD |
| [Google Nano Banana 2.1, tarif standard](https://ai.google.dev/gemini-api/docs/pricing) | 1,50 USD pour les deux | 30 USD | 1 120 jetons pour l’exemple 1K | 0,036654 USD |

Pour une requête indépendante, on suppose 500 jetons de texte et 1 536 jetons visuels en entrée. Le [calculateur OpenAI](https://developers.openai.com/api/docs/guides/image-generation) donne pour l’exemple 824 jetons de sortie à 0,02472 USD hors entrées. Le calcul complet en micro-USD vaut `500 × 5 + 1536 × 8 + 824 × 30 = 39508`. Sunburst est à évaluer pour la composition détaillée, Flare pour les itérations interactives. Leur qualité relative n’a pas été mesurée.

Pour Google, l’exemple vaut `(500 + 1536) × 1,5 + 1120 × 30 = 36654` micro-USD. Le [barème Google](https://ai.google.dev/gemini-api/docs/pricing) donne 0,0336 USD en 1K et 0,0504 USD en 2K pour la sortie image seule. Il facture aussi le texte et le raisonnement de sortie à 7,50 USD par million de jetons. Aucun raisonnement additionnel, remise de cache, traitement par lots, aperçu partiel, échec réessayé, taxe ou conversion de devise n’est supposé ici. Les résolutions et critères de qualité diffèrent. On ne peut pas en déduire un fournisseur gagnant.

Avant tout essai réel, revalider la disponibilité, les conditions de conservation et la grille tarifaire. Fixer pour chaque opération les entrées, la qualité, les sorties et le maximum de reprises. Calculer une borne haute incluant tous les postes, la réserver côté serveur avec une clé d’idempotence, rapprocher l’usage mesuré de la facture et conserver toute réservation ambiguë. Refuser en cas de donnée tarifaire manquante ou de plafond insuffisant. Ces exemples ne fixent aucun prix commercial.

## Qualification et repli

- `npm test -- tests/vision.test.ts` couvre l’intégrité, les droits simulés, le budget et la cohérence des vues.
- `npm run vision:test` construit un exemplaire unique et vérifie le parcours Chromium hors ligne. En local, indiquer si nécessaire `PLAYWRIGHT_CHROMIUM_PATH` et `PLAYWRIGHT_PATH` selon l’environnement de test existant. On peut passer un HTML déjà construit et un dossier neuf de captures après `--`.
- Les tests des deux centres vérifient les panneaux, le refus hors rôle et les tarifs de quatre requêtes. La répétition commerciale exécute également les contrôles SQL. Vérifier la CI du SHA courant avant de parler de candidature qualifiée.
- Le HTML autonome intègre React, React DOM, Scheduler et les icônes Lucide avec leurs licences. Le script est protégé par une empreinte et la politique de sécurité interdit toute connexion réseau, soumission, objet ou travailleur. Aucun compte, SDK, clé, téléversement, cookie ou stockage persistant. Tester l’absence de requête et de violation, y compris au rechargement.
- Pour revenir en arrière, fermer le fichier de démonstration et conserver le candidat V1.3.8 sur l’isolat. Aucun objet serveur Vision n’a été créé. Il n’y a ni migration inverse ni droit à retirer pour cette branche.

Une ouverture ultérieure exigerait un objectif séparé, des pièces autorisées avec consentement explicite et traçable, des documents déjà contrôlés, une revue de confidentialité, des sorties marquées comme projections, un contrôle interentreprises, une recette sur géométries connues et une décision de livraison. L’accord de dépenser et celui d’envoyer un document professionnel sont distincts.
