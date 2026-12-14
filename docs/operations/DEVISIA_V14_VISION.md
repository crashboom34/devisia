# Devisia Vision · V1.4 sur environnement isolé

## Deux modes vérifiables

Le [prototype autonome](../../prototype/vision) reste disponible sans compte. La [PR #38](https://github.com/crashboom34/devisia/pull/38) ajoute une étude dans le dossier chantier. Elle reprend la séparation des quotas de V1.3.8 et utilise le profil local à 72 versions. Aucune migration Vision n’est envoyée aux services hébergés. Le rendu distant reste fermé. Production et isolat Cloudflare continuent à utiliser leur version propre.

### Essai depuis le chantier

1. Dans la recette locale, ouvrir le chantier « Maison des pins », puis Plans et Devisia Vision. Sélectionner la version validée du plan de séjour et de la façade sud. Les deux pièces proviennent du [générateur synthétique](../../scripts/vision/synthetic-sheets.mjs). L’interface vérifie leurs SHA-256 avant d’utiliser la géométrie commune.
2. Contrôler les cotes, les ouvertures et la page source. Choisir la vue extérieure, le revêtement, la teinte et les menuiseries. Passer à l’intérieur pour régler le mobilier. Une modification des finitions conserve les cotes.
3. Enregistrer une variante, puis comparer une autre finition au moyen du séparateur. Les touches de direction déplacent le curseur. Seules les variantes fondées sur la même vue, les mêmes versions et les mêmes pages sont proposées.
4. Recharger le dossier et reprendre la variante dans l’historique de l’entreprise. Déplier les sources pour retrouver le nom, la validation, la page, la version, l’empreinte et le barème utilisé. Une reprise après une perte de réponse réutilise la même opération et confronte aussi les paramètres enregistrés.
5. Le super-administrateur peut consulter les plafonds et le cumul fictif du mois dans les centres commercial et IA. Cette lecture ne contient aucun identifiant de chantier ou d’entreprise. Les plafonds affichés pour le chantier et le cumul de tous les chantiers ont des périmètres différents.

### Conditions serveur

La [migration locale](../../supabase/migrations/20261214120000_vision_persistence.sql) ne change aucun avantage ni tarif. La liste blanche des documents est vide par défaut. Seule la [fixture](../../supabase/tests/vision-persistence-fixture.sql) inscrit les deux empreintes et ouvre une simulation limitée à une entreprise fictive. Les drapeaux du navigateur ne confèrent jamais de droit.

| Usage | Contrôle obligatoire |
| --- | --- |
| Étude vectorielle locale, y compris les deux vues | Session, membre de l’entreprise du chantier, Plans activé, droits `plans_metres` et `plan_vision`, simulation disponible, IA Vision arrêtée et fournisseur interdit |
| Lecture, comparaison, enregistrement et reprise | Pièces du même dossier, versions validées et présentes, pages admissibles, empreintes autorisées et provenance cohérente. La lecture directe suit les mêmes restrictions que les RPC. |
| Rendu distant à partir des plans | Hors périmètre. `architectural_render` et ses prérequis restent fermés. Une perspective locale ne donne aucun droit de transmettre un plan. |
| Supervision globale | `get_vision_simulation_admin` en lecture seule réservée au super-administrateur. Une lecture indisponible ne confère aucun accès. |

La simulation dispose de **12 variantes et 400 000 micro-USD fictifs par chantier et par mois UTC**. Ces valeurs d’exercice ne sont pas des plafonds d’abonnement. La base fixe le coût, verrouille l’admission concurrente et garantit l’unicité d’une opération par auteur et entreprise. Un retrait de droit ou de document masque l’historique concerné, sans rembourser artificiellement le compteur ni supprimer les lignes. Le champ de coût réel reste nul au sens SQL. Les devis, réservations, usages et budgets IA restent indépendants.

Le [contrat de rendu](../../lib/vision/workspace.ts) reçoit uniquement une vue, des dimensions de démonstration et des finitions. Il n’accepte aucun transport réseau, secret, plan brut ou instruction libre. Une future intégration aurait besoin d’un adaptateur serveur distinct, avec vérification des droits sur chaque source, consentement par opération, réservation budgétaire, reprise idempotente et rapprochement de la facture réelle. Aucun fournisseur n’est activé dans cette branche.

### Reproduire et revenir en arrière

- [La CI](../../.github/workflows/qualification.yml) prépare des bases PostgreSQL 17 dédiées sur la boucle locale. Exécuter d’abord `commercial-rehearse.py --workspace --with-browser`, puis [vision-rehearse.py](../../supabase/tests/vision-rehearse.py) sur la copie à 71. La seconde commande refuse une cible inattendue et crée des bases distinctes pour le schéma, la concurrence et le navigateur.
- Le serveur Next en mode développement et Supabase doivent tous deux rester en HTTP de boucle locale. L’environnement d’essai exige `NEXT_PUBLIC_VISION_SIMULATION_ENABLED=true`, `NEXT_PUBLIC_PLANS_METRES_ENABLED=true` et `NEXT_PUBLIC_PLAN_VISION_ENABLED=false`. Aucun droit réel ni donnée professionnelle n’est requis.
- [Le parcours Playwright](../../tests/vision-project.e2e.mjs) remplace l’authentification, les données générales du chantier et le transport PostgREST par des fixtures. Les requêtes Vision sont exécutées sur PostgreSQL sous le rôle authentifié avec les règles RLS. Cela ne qualifie ni une authentification hébergée ni le traitement de plans réels.
- Pour fermer l’essai, arrêter le serveur de développement et la base locale puis désactiver le drapeau de simulation. Une fermeture commerciale est également testée côté serveur. Les migrations locales restent hors de V1.3.8. Aucune restauration sur la production n’est nécessaire.

## Prototype autonome initial

## Ce que l’on peut essayer

Le prototype du 13 décembre partait du candidat V1.3.8 `a60a02d7f32a6b47039642ce3d242a18ae0f91ef`. Ce fichier HTML fonctionne depuis le disque. Sa consultation seule ne requiert ni migration, ni clé, ni compte. Les deux encarts de préparation dans l’administration sont réservés au Super Administrateur.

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

Le [registre des opérations](../../lib/vision/rules.ts) est partagé par les deux panneaux administratifs. Les capacités sont réutilisées pour éviter une deuxième définition des droits. Les cartes décrivent les futures opérations distantes. La simulation vectorielle locale relève du contrat de dossier décrit plus haut.

| Opération prévue | Contrôle associé | Condition pour une version ultérieure |
| --- | --- | --- |
| Dossier, palette, comparaison et historique | `plan_vision` | Rôle, entreprise, chantier et pièces autorisés. Toute lecture distante de document nécessite aussi les contrôles du format et du module. |
| Rendu fournisseur extérieur ou intérieur | `architectural_render` | Conserver le prérequis `plans_architectural`, le droit sur les sources, le quota de génération et le contrôle IA. |
| Lecture ou contre-lecture distante | `plans_document_ai`, `plan_visual_image`, `plan_visual_pdf`, `plan_cross_review` selon le cas | Aucun de ces traitements ne figure dans le prototype. |

Les sept clés réelles sont fermées, indisponibles et non modifiables dans le registre contrôlé. Le [test PostgreSQL](../../supabase/tests/vision-closed.sql) s’exécute en transaction annulée sur base locale. Il vérifie les sept refus sur le serveur, 21 tentatives de matrice d’offre et sept droits individuels temporaires, ainsi que l’absence d’accès depuis le chantier. Les demandes de contrôle sur Plans doivent réussir, sinon la répétition échoue.

Le [simulateur](../../prototype/vision/simulator.ts) ne représente qu’une entreprise fictive. Il exerce l’affectation aux trois offres, un avantage ciblé dans une période semi-ouverte, le retrait, le refus explicite et la suspension prioritaire. Les variantes conservées ne sont pas effacées à l’expiration. Le scénario Business local n’accorde aucun droit réel. Aucun contrôle local ne vaut autorisation serveur. Les paramètres envoyés par un futur navigateur ne feront jamais foi.

Pour le fichier HTML autonome seulement, le plafond d’exercice est de 400 000 micro-USD et le quota de douze variantes pour cette session seulement. Chaque demande admissible ajoute une seule entrée. Une erreur de géométrie, de droit ou de plafond laisse le cumul et les variantes précédentes intacts. Le plafond réel, les réservations, les tarifs Stripe et le routage des devis restent intacts.

## Étude de coût vérifiée le 14 décembre 2026

Les références sont des coûts unitaires documentés en dollars américains. Leur accès par le compte Devisia n’a pas été essayé. Il n’y a eu ni appel de découverte fournisseur ni génération facturée. Le coût supplémentaire de cette démonstration est de **0 €**.

| Référence publique | Entrée texte et image par million de jetons | Sortie image par million | Hypothèse de sortie | Exemple complet |
| --- | --- | --- | --- | --- |
| [GPT-Image-2.6 Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst) | 5 et 8 USD | 30 USD | 824 jetons | 0,039508 USD |
| [GPT-Image-2.6 Flare](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare) | 5 et 8 USD | 30 USD | 824 jetons | 0,039508 USD |
| [Google Nano Banana 2.1, tarif standard](https://ai.google.dev/gemini-api/docs/pricing) | 1,50 USD pour les deux | 30 USD | 1 120 jetons pour l’exemple 1K | 0,036654 USD |

Pour une requête indépendante, on suppose 500 jetons de texte et 1 536 jetons visuels en entrée. Le [calculateur OpenAI](https://developers.openai.com/api/docs/guides/image-generation) donne pour l’exemple 824 jetons de sortie à 0,02472 USD hors entrées. Le calcul complet en micro-USD vaut `500 × 5 + 1536 × 8 + 824 × 30 = 39508`. Sunburst est à évaluer pour la composition détaillée, Flare pour les itérations interactives. Leur qualité relative n’a pas été mesurée.

Pour Google, l’exemple vaut `(500 + 1536) × 1,5 + 1120 × 30 = 36654` micro-USD. Le [barème Google](https://ai.google.dev/gemini-api/docs/pricing) donne 0,0336 USD en 1K et 0,0504 USD en 2K pour la sortie image seule. Il facture aussi le texte et le raisonnement de sortie à 7,50 USD par million de jetons. Aucun raisonnement additionnel, remise de cache, traitement par lots, aperçu partiel, échec réessayé, taxe ou conversion de devise n’est supposé ici. Les résolutions et critères de qualité diffèrent. Le calcul Google exclut les jetons de texte de sortie et de raisonnement facturables en supplément, affichés à 7,50 USD par million au barème standard. Aucun coût réel par rendu n’a été mesuré. Les tarifs ne permettent pas de conclure sur la fidélité géométrique.

Avant tout essai réel, revalider la disponibilité, les conditions de conservation et la grille tarifaire. Fixer pour chaque opération les entrées, la qualité, les sorties et le maximum de reprises. Calculer une borne haute incluant tous les postes, la réserver côté serveur avec une clé d’idempotence, rapprocher l’usage mesuré de la facture et conserver toute réservation ambiguë. Refuser en cas de donnée tarifaire manquante ou de plafond insuffisant. Ces exemples ne fixent aucun prix commercial.

## Qualification et repli

- `npm test -- tests/vision.test.ts` couvre l’intégrité, les droits simulés, le budget et la cohérence des vues.
- `npm run vision:test` construit un exemplaire unique et vérifie le parcours Chromium hors ligne. En local, indiquer si nécessaire `PLAYWRIGHT_CHROMIUM_PATH` et `PLAYWRIGHT_PATH` selon l’environnement de test existant. On peut passer un HTML déjà construit et un dossier neuf de captures après `--`.
- Les tests des deux centres vérifient les panneaux, le refus hors rôle et les tarifs de quatre requêtes. La répétition commerciale exécute également les contrôles SQL. Vérifier la CI du SHA courant avant de parler de candidature qualifiée.
- Le HTML autonome intègre React, React DOM, Scheduler et les icônes Lucide avec leurs licences. Le script est protégé par une empreinte et la politique de sécurité interdit toute connexion réseau, soumission, objet ou travailleur. Aucun compte, SDK, clé, téléversement, cookie ou stockage persistant. Tester l’absence de requête et de violation, y compris au rechargement.
- Pour revenir en arrière, fermer le fichier de démonstration et conserver le candidat V1.3.8 sur l’isolat. Le module de chantier intégré et ses tables ne résident que dans la recette locale. Le prototype HTML reste indépendant de cette base.

Une ouverture ultérieure exigerait un objectif séparé, des pièces autorisées avec consentement explicite et traçable, des documents déjà contrôlés, une revue de confidentialité, des sorties marquées comme projections, un contrôle interentreprises, une recette sur géométries connues et une décision de livraison. L’accord de dépenser et celui d’envoyer un document professionnel sont distincts.
