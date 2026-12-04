# Plans et métrés V1.3.2

## Parcours de qualification

Dans **Plans et métrés**, importez les PDF utiles puis lancez **Analyser le dossier**. Le navigateur lit la dernière version de chaque document sélectionné, une page à la fois. Il écarte les fichiers de même SHA-256 et conserve les pages terminées en mémoire tant que l’onglet reste ouvert. Une analyse se limite à 80 pages et 100 Mio, avec 40 pages et 20 Mio par PDF. Les pages scannées sont repérées. Ouvrez-les et lancez la lecture de la page pour utiliser l’OCR local.

Le dossier présente les pages par niveau et type, les propositions par lot et les sources des contradictions. Les cotes libellées de manière identique sont comparées sur un niveau identifié. Deux fichiers portant la même référence de plan demandent un choix. Le professionnel ouvre les pages en conflit puis retient les sources à utiliser. Les métrés déjà validés gardent leur historique.

Un contour polygonal fermé et simple, associé de manière unique à un libellé de pièce, peut produire une surface, un périmètre et, avec une hauteur écrite, un volume. Les mesures reposent sur les sommets transformés dans le repère de la page. L’échelle reste à confirmer. Les courbes, chemins composites et réservations ambiguës requièrent un relevé manuel. Les annotations d’ouvrages et de matériaux restent des observations sourcées.

Après contrôle, ajoutez puis validez les métrés. Le parcours de préchiffrage reprend la quantité d’ouvrage, les pertes, le conditionnement et le rendement saisis. Il alimente un brouillon distinct. Les prix, coûts de main-d’œuvre et postes de matériel ou de sous-traitance restent à renseigner dans le moteur existant. Les mentions d’ouvrages techniques restent partielles.

## Qualification sur plans du propriétaire

1. Désigner les fichiers à utiliser et les versions qui font foi. Ouvrir uniquement ces fichiers dans un chantier de qualification privé. Commencer par le calcul local.
2. Constituer un relevé indépendant par planche et ouvrage. Relever les unités, les zones, l’échelle de référence et les corrections nécessaires. Pour une page illisible ou ambiguë, consigner le motif d’abstention.
3. Comparer quantités, erreurs absolues et relatives, ouvrages détectés, faux positifs, omissions, corrections et durée jusqu’au brouillon. Définir les tolérances par unité avant l’essai. Conserver les dénominateurs et le coût relevé par analyse.
4. Pour une relecture OpenAI, autoriser séparément l’envoi de la page désignée. L’analyse Vision accepte un document validé d’une page de 2 Mo maximum. Les zones de la réponse aident à retrouver le texte ou l’hypothèse à vérifier. Le métreur décide de toute quantité ajoutée au devis.

Le corpus synthétique est reproductible via `scripts/plans/generate_takeoff_corpus.py`. Un dossier de quatre pages ajoute des pièces en L et en U, un mur oblique, une coupe contradictoire et des pièges topologiques. Les oracles numériques indépendants résident dans `tests/fixtures/plans-takeoff-reference.json`. La recette géométrique se lance avec `node scripts/plans/qualify_takeoff_corpus.mjs chemin/quantites.json`.

## Budget et limites d’exécution

La lecture locale du dossier ne déclenche aucun achat d’inférence. Les relectures OpenAI utilisent la passerelle actuelle, la réservation atomique et le contrôle exact des tokens. Le schéma distingue texte visible, hypothèse visuelle et point incertain. Le changement de schéma utilise une nouvelle empreinte de cache. Le registre conserve une réservation ambiguë jusqu’à preuve de l’issue chez le fournisseur.

| Offre | Réserve maximale pour une page ou un document admissible | Projection sur 10 pages indépendantes | Projection différentielle sur 2 pages |
|---|---:|---:|---:|
| Starter · Luna | 0,001900 USD | 0,019 USD | 0,0038 USD |
| Business · Terra | 0,019000 USD | 0,190 USD | 0,038 USD |
| Pro · Sol | 0,038000 USD | 0,380 USD | 0,076 USD |

Ces projections supposent autant de lectures individuelles autorisées, chacune à 12 000 tokens d’entrée au tarif d’écriture en cache de 30 minutes et 800 tokens de sortie. L’estimation d’un dossier est la somme des pages à relire. Le coût facturable d’un rejeu servi par le cache applicatif est nul. Le plafond de 30 USD et les autorisations commerciales restent gérés par le registre existant. Une enveloppe atomique propre au dossier est nécessaire avant une file de relecture payante par lot. Les runtimes hébergés sont réservés aux opérations courtes du parcours. [Limites Supabase](https://supabase.com/docs/guides/functions/limits) · [Limites Vercel](https://vercel.com/docs/functions/limitations) · [Tarifs OpenAI](https://developers.openai.com/api/docs/pricing)

## Quarantaine, scan et conservation

La fonction de validation remet les nouveaux imports à un worker ClamAV avant leur inspection structurelle. Une infection provoque un rejet et déclenche la purge déjà prévue. Un service indisponible ou un délai dépassé conserve le fichier en quarantaine. Le worker HTTP de qualification n’écoute que sur la boucle locale et demande un jeton distinct. Il transmet à ClamAV un fichier temporaire privé en mémoire. Le conteneur utilise une image épinglée, un montage des signatures en lecture seule, un réseau désactivé et des limites de taille, de récursion, de processus, de mémoire et de durée. Une seule analyse est admise simultanément.

Sur la VM isolée, ClamAV 1.5.5 a rendu un verdict sain sur le PDF de quatre pages en 36,879 s avec les bases officielles, et a reconnu en 4,574 s un fichier inoffensif portant une signature locale créée pour l’essai. Un appel sans jeton valide a obtenu HTTP 403. Le premier essai, borné à 22 s côté conteneur, a rendu un verdict de délai dépassé pendant le traitement du PDF sain. Le candidat fixe désormais ce plafond à 45 s, avec une limite de 60 s côté appelant. La capacité en charge et le raccordement à un environnement hébergé restent à qualifier.

La mise à jour des signatures se prépare dans un espace distinct, sans document. Vérifier la provenance et les versions, effectuer un témoin sain et une détection positive inoffensive, puis redémarrer le worker avec le nouveau jeu vérifié. Le runbook de production devra prévoir une liaison privée authentifiée et un travailleur déployé à côté de la quarantaine.

Conserver la version référencée tant que le devis s'appuie sur son métré. Un document libre peut passer par la suppression et la réconciliation existantes. Pour une demande d’effacement d’une pièce liée, relever les références, les règles de conservation applicables et le minimum nécessaire à garder. Le parcours d’effacement sélectif des objets liés, des traces et des sauvegardes demande encore une implémentation et une qualification dédiées.

## Périmètre restant

Les rapprochements de planches signalent les divergences et compilent les provenances. La propagation interdocuments d’une hauteur vers un métré, le rapprochement avec un CCTP et le filtrage des questions d’affinage à partir de faits validés demandent un contrat de données supplémentaire. La reprise du dossier survit à une interruption dans l’onglet. La reprise après fermeture et le cache intersession demandent un stockage privé compatible avec l’effacement.

Le démonstrateur IFC existant reste disponible. La reconstruction volumétrique devra prendre les contours validés, l’altitude explicite du niveau et la hauteur cotée. Les réservations, épaisseurs et menuiseries seront représentées lorsque leur source et leur topologie sont établies. La maquette géométrique, le plan contractuel, le rendu conceptuel et le quantitatif validé restent des livrables distincts.
