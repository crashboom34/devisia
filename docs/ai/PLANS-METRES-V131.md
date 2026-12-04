# Plans et métrés V1.3.1

## Contrat de lecture

Le dossier connecté demande les droits de son entreprise avant d'ouvrir l'analyse automatique et l'OCR. La démo utilise un document synthétique ou un fichier lu sur le poste. Une page, une version et une zone ancrent chaque proposition. La validation d'une quantité appartient à l'artisan.

| Source | Usage | Vérification |
|---|---|---|
| Texte et tracés PDF | Repérer les libellés, cotes, unités et contours utilisables | Conserver la zone, la page et la version. Vérifier la concordance des cotes et isoler les échelles différentes. |
| OCR local | Lire les annotations d'une page raster | Examiner le libellé et son unité sur le document. Une cote illisible ou contradictoire exige une correction. |
| Lecture OpenAI d'une page | Proposer des observations et des questions, avec rectangles approximatifs | Le serveur utilise un fichier validé, rattaché à l'organisation et contrôlé par empreinte. Les observations visuelles sont des hypothèses. |
| Géométrie | Calculer longueur, aire et volume à partir d'une source mesurable | Pour un contour étalonné, rejouer la mesure côté serveur. Un volume pris sur contour exige aussi une hauteur explicite. |
| Chiffrage | Transférer les lignes validées vers un nouveau brouillon inactif | Le prix de vente, la TVA et les coûts suivent les contrôles du moteur de devis. Le brouillon conserve le lien vers chaque métré. |

La suppression d’un document libre entraîne la purge des objets. Un document auquel un métré est rattaché reste protégé pour conserver la preuve du devis. Les imports abandonnés et fichiers rejetés passent par le mécanisme de purge distinct.

La réconciliation Storage reste fermée et bornée. Après la fenêtre de sécurité de 2 h 15, une version rejetée ou supprimée redevient réclamable si un objet existe encore au chemin exact dans le bucket `project-plans`, même si son reçu avait été marqué `purged`. Le claim repasse ce reçu à `pending`, incrémente sa tentative et reste idempotent ; seul le service Storage supprime l’objet. Le quota d’organisation conserve une seule réserve par chemin, à la plus grande valeur entre la taille déclarée et `metadata.size`. Si un objet est catalogué sans taille exploitable, la réserve vaut au moins `max_file_bytes`, soit 20 MiB par défaut. La capacité n’est libérée qu’après un reçu `purged` et l’absence de l’objet exact. Les recherches utilisent l’index Storage existant sur `(bucket_id, name)` et ne balaient pas globalement le catalogue.

## Budget et données du fournisseur

La fonction `analyze-plan-visual` fonctionne uniquement sur la cible isolée autorisée. Un droit distinct gouverne le PDF et l'image. Le modèle primaire doit convenir à l'abonnement et supporter vision et sortie structurée. Les limites initiales sont une page, 2 000 000 octets, 12 000 tokens d'entrée et 800 de sortie (raisonnement inclus). Ce profil accepte PDF, JPEG et PNG. Les limites contractuelles de Devizia sont plus basses que les limites fournisseur. Un document multipage exige une préparation de pages validées avant envoi.

Les fiches des trois modèles documentent 1 050 000 tokens de contexte et jusqu'à 128 000 tokens de sortie. Sol précise un maximum de 922 000 tokens d'entrée. L'API fichiers limite chaque fichier à moins de 50 Mo et leur somme à 50 Mo. Le guide image autorise PNG et JPEG. Le lecteur Devizia utilise le détail élevé sur les images et le mode automatique sur les PDF. Le comptage préalable porte sur cette même représentation. [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) · [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) · [Formats image](https://developers.openai.com/api/docs/guides/images-vision)

La passerelle réclame d'abord le quota projet et une réservation budgétaire bloquante. Elle compte ensuite l'entrée complète avec l'API Responses, y compris les instructions, le schéma et le contenu du document. Si le comptage échoue ou dépasse le plafond, la génération s'arrête. La réponse validée et son usage sont enregistrés dans une seule transaction. Si l'accusé de réception de cette transaction se perd, seul l'enregistrement en base est rejoué. Une panne persistante de base après la réponse fournisseur laisse la réservation à rapprocher. Le fournisseur reçoit `store:false` et une nouvelle lecture payante ne se déclenche pas automatiquement. La sortie structurée impose au plus 12 observations et 4 questions. Le service vérifie type, longueur, bornes et ordre des coordonnées. La restitution conserve la distinction entre texte lu et quantité validée. Une empreinte incluant version de traitement, modèle, format et SHA du fichier identifie les relectures d'une même page par un même acteur. [Comptage des tokens](https://developers.openai.com/api/docs/guides/token-counting) · [Entrées PDF](https://developers.openai.com/api/docs/guides/file-inputs) · [Contrôles des données](https://developers.openai.com/api/docs/guides/your-data)

| Abonnement | Modèle standard | Entrée / écriture cache 30 min / sortie, USD par million | Réservation max pour le profil |
|---|---|---|---|
| Starter | GPT-6 Luna | 0,10 / 0,125 / 0,50 | 0,001900 USD |
| Business | GPT-6.1 Terra | 1 / 1,25 / 5 | 0,019000 USD |
| Pro | GPT-6.2 Sol | 2 / 2,50 / 10 | 0,038000 USD |

Plafonds calculés en supposant que toute l'entrée passe au tarif d'écriture du cache de 30 minutes. Le traitement utilise le tarif standard, sans outil, avec cache explicite sans point d'écriture, et aucune nouvelle tentative automatique. Business peut sélectionner Sol via une règle déjà autorisée. Astra reste au catalogue administrateur. Les essais et coûts mesurés sont consignés dans le reçu de campagne. Les entrées sont transmises en ligne, sans création d'objet Files. Le paramètre `store:false` limite le stockage des réponses. Les journaux de surveillance du fournisseur obéissent aux contrôles de rétention du projet. [Prix](https://developers.openai.com/api/docs/pricing) · [Cache](https://developers.openai.com/api/docs/guides/prompt-caching)

## Qualification réelle du 4 décembre 2026

Cinq documents synthétiques ont traversé la même passerelle, le comptage Responses, la génération structurée et le rapprochement budgétaire. Le test opérateur a utilisé les droits existants de deux comptes de recette identifiés. Le rapprochement en lecture seule retrouve cinq réservations distinctes et cinq événements finaux. Le compte Business synthétique nécessaire à un essai Terra avec attribution réelle manque. L'accès au catalogue Terra est vérifié. Chaque échantillon porte sur une page et une sortie. Les coûts ci-dessous sont calculés sur l'usage renvoyé par le fournisseur au tarif standard, arrondi au millionième de dollar par appel.

| Document | Modèle | Entrée comptée et reçue | Sortie | Secondes | Coût USD |
|---|---|---:|---:|---:|---:|
| atelier-scan.png | gpt-6-luna | 543 | 326 | 4.90 | 0,000218 |
| maison-plain-pied.pdf | gpt-6.2-sol | 510 | 524 | 11.92 | 0,006260 |
| atelier-scan.jpg | gpt-6.2-sol | 607 | 356 | 10.53 | 0,004774 |
| plan-scanne.pdf | gpt-6.2-sol | 6224 | 485 | 15.16 | 0,017298 |
| cotes-contradictoires.pdf | gpt-6-luna | 365 | 509 | 6.79 | 0,000291 |

Les deux images de l'atelier (600 × 400 pixels) ont livré les cotes 6,00 m et 4,00 m. Le PDF scanné a livré 6,00 m et 5,00 m. Le PDF du plain-pied a livré les dimensions des quatre pièces et les mentions d'ouvertures. Sur la planche contradictoire, Luna a relevé 5,00 m et 5,40 m sur le même mur. Ces lectures montrent ce que ces pièces permettent de lire à leur définition native. Aucun seuil universel de résolution ou de précision n'a été mesuré.

Les cinq appels ont réservé au total 0,117800 USD et généré 0,028841 USD d'usage rapproché sous l'enveloppe de 2 USD. Le comptage préalable et les entrées déclarées correspondent sur les cinq essais. Le plafond mensuel est de 30 USD. Le coût d'hébergement, le poste de l'artisan, l'OCR local et le stockage Supabase demandent des mesures distinctes du coût OpenAI. La facture de l'organisation n'a pas été consultée.

| Hypothèse par chantier | Coût variable OpenAI projeté |
|---|---:|
| 10 pages comparables au plain-pied PDF sur Pro, au coût observé de 0,006260 USD/page | 0,062600 USD |
| 8 pages comparables au plain-pied et 2 pages comparables au scan sur Pro | 0,084676 USD |
| 10 images de même profil que le PNG testé sur Starter, à 0,000218 USD/page | 0,002180 USD |

Ces scénarios utilisent une lecture par page et une absence de cache facturé. Le contrôle par projet s'applique en plus de la réservation mensuelle et du plafond par appel. La marge commerciale nécessiterait aussi des volumes d'usage observés, le temps humain et les coûts d'infrastructure.

## Préparation des achats et de la main-d'œuvre

La quantité validée alimente la ligne de devis dans son unité d'origine. Le préchiffrage conserve séparément les paramètres de l'artisan. Si les pertes sont renseignées, la quantité d'achat vaut la quantité validée multipliée par (1 + pertes / 100). Si un conditionnement est renseigné, arrondir au nombre entier de paquets supérieur. Les heures de travail correspondent à la quantité validée divisée par le rendement exprimé en unités par heure. En l'absence de rendement ou de pertes, conserver une valeur inconnue pour le résultat concerné. Ces données internes ne fixent aucun prix fournisseur ni prix de vente. Lors du transfert, la base recalcule les résultats et les associe à l'identifiant de la mesure. L'instantané stocke un brouillon distinct et conserve les versions documentaires et hypothèses.

## Étude des illustrations conceptuelles

Le futur formulaire doit recueillir la vue (intérieur d'une pièce ou extérieur d'une façade), l'orientation, les matériaux par surface, les couleurs, le style et les documents de référence versionnés. Un formulaire d'intérieur demande quelle pièce et quelles parois montrer. Pour l'extérieur, il identifie la façade et l'angle de vue. L'artisan pourra choisir un plan validé, une façade et, s'il dispose des droits, des photos. Les préférences décoratives peuvent rester inconnues.

Chaque demande conserverait l'organisation, le projet, les IDs et versions des références, les préférences, le modèle image/version, le format, la qualité, le parent d'une variante, l'état et le coût. L'historique regrouperait demandes, échecs et variantes. Une suppression devrait retirer l'image privée, ses miniatures et toute copie fournisseur créée, avec reçu de purge. L'interface et l'export porteraient la mention « Illustration conceptuelle ». Seule la chaîne de métrés validés alimente le devis.

Le catalogue image doit rester distinct du routage Luna/Terra/Sol. Une ouverture nécessitera une limite de rendus mensuelle par abonnement, un plafond par image, un budget image indépendant sous le plafond global, une réservation idempotente et un rapprochement des coûts réellement rapportés. La capacité `architectural_render` reste fermée. [Génération d'images](https://developers.openai.com/api/docs/guides/image-generation)

## Étude BIM et méthode de reconstruction

Le démonstrateur IFC4 existant relie une dalle à son étage et à son GUID. La voie d'extension consiste à parcourir les éléments géométriques avec IfcOpenShell, en conservant pour chacun le type IFC, le niveau, la transformation relative et l'unité d'origine. Un identifiant de sélection stable combine version du fichier et GUID. Plusieurs niveaux peuvent partager une scène glTF par groupes activables. Les murs, portes et fenêtres doivent avoir leurs propres identifiants sélectionnables. Une quantité déclarée dans un jeu de quantités IFC et une quantité recalculée sur le maillage conservent chacune leur méthode et leur unité. Toute différence significative ouvre une vérification professionnelle. [Itérateur géométrique IfcOpenShell](https://docs.ifcopenshell.org/ifcopenshell/geometry_iterator.html)

Pour une reconstruction 2D simple, partir de contours validés, de l'origine commune, de l'altitude d'étage, d'une hauteur et, pour les murs, d'une épaisseur explicite. Convertir les points du repère de la page dans le repère métrique du niveau. Extruder le polygone de dalle et les axes de murs. Découper une baie uniquement si son support, sa position, sa largeur, son allège et sa hauteur sont documentés. Les paramètres manquants empêchent la génération de l'élément concerné. Stocker pour chaque solide l'identifiant du métré et la version de tous ses paramètres. Une modification de cote ou de niveau signale les solides à recalculer puis à revalider. Le témoin à une dalle reste le périmètre démontré du visualiseur Three.js. L'import IFC multi-ouvrages demeure une étude.
