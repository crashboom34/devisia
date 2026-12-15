# Plans & Métrés · architecture du candidat V1.3

Les résultats V1.3.1, le comptage visuel et les règles de préchiffrage figurent dans le [contrat de la version suivante](PLANS-METRES-V131.md).

## Parcours métier

L’artisan sélectionne une version et une page, lit les cotes proposées, calibre la page et désigne les ouvrages. Une cote écrite doit conserver son texte et son unité. Une longueur ou une aire calculée conserve ses points et sa calibration. Un comptage conserve les points marqués. Un changement de version de plan demande une nouvelle vérification. La validation humaine et la provenance sont deux attributs distincts. La précision d’un résultat dépend de la cote de référence, de la qualité du document et du geste de pointage.

Les documents de référence dans le dépôt sont synthétiques. Le projet de démonstration manipule ses documents dans le navigateur. Les API du chantier utilisent le jeton de l’utilisateur, les politiques PostgreSQL et un bucket privé. Le worker documentaire qualifie les octets avant l’accès au contenu. Conserver les instantanés de devis acceptés et les sources commerciales d’origine. Un brouillon issu de métrés doit faire l’objet d’un chiffrage et d’une relecture.

## Stockage privé et maintien en conditions opérationnelles

Les URL d’aperçu expirent après 10 minutes. Le jeton d’import Supabase expire après 2 heures et autorise la création à un chemin serveur unique. La fonction de signature vérifie le projet, l’utilisateur et l’état de quarantaine. Le serveur contrôle les octets avant de permettre la lecture. Un PDF est analysé structurellement et les images sont décodées avec plafonds. Aucun moteur antivirus externe n’a été qualifié. La migration exige les colonnes de limites MIME et de taille de Storage et un modèle de droits compatible avec son accès réservé au service. Elle s’arrête si les prérequis sont absents. Préserver les règles des autres buckets lors d’une éventuelle qualification d’un nouvel environnement.

Un rejet ou la suppression d’un document sans métré masque sa version et ouvre un reçu de purge. Si Storage est indisponible, la purge reste à reprendre. Dès qu’un métré référence le document, la suppression est refusée pour préserver sa source. Un effacement contrôlé de ces sources utilisées reste à définir avant une ouverture client. Un jeton déjà émis peut rester utilisable jusqu’à son expiration. Un import jamais finalisé peut donc laisser un objet privé. Avant toute ouverture cliente, prévoir une réconciliation périodique des chemins orphelins après cette fenêtre et qualifier la purge auprès du vrai service Storage.

## Lecture documentaire

Pour le PDF vectoriel, PDF.js affiche la page et extrait les éléments textuels disponibles. La lecture locale traite uniquement des nombres accompagnés d’une unité reconnue. Elle conserve l’indice de l’extrait, rapproche les valeurs portant le même libellé et signale les divergences au lecteur. Une absence de texte sur un scan ouvre la mesure manuelle. L’indexation vectorielle généralisée avec matrices de transformation, masques, symboles réutilisés et échelles multiples relève de la priorité 2. Le protocole de recette utilise un témoin géométrique connu indépendamment de la lecture des cotes.

Le lecteur multimodal et le moteur financier ont des rôles distincts. La fonction Edge du MVP transmet seulement les extraits explicitement sélectionnés par l’utilisateur (32 au plus, 160 caractères chacun). Le modèle ne peut retourner que des indices valides, des catégories et des questions issues de listes fermées. Les prix, dimensions fiables, objets à écrire en base et commandes n’existent pas dans son schéma de sortie. Le client fournit les extraits à classer. Une référence à une page ne certifie pas l’authenticité d’un extrait modifié par le client. Le contrôle visuel par le professionnel reste indispensable.

Le serveur conserve les rattachements à la version et à la page. Pour un résultat de lecture, la clé inclut projet, version, acteur, page et empreinte des extraits, du modèle et de la version des consignes. Un rejeu identique réutilise la même réservation et le résultat disponible. Un échec après départ fournisseur nécessite le rapprochement du centre IA. La première soumission d’une sélection consomme un créneau documentaire du projet, même si le budget refuse ensuite son traitement. Un rejeu identique conserve ce créneau.

## FinOps et modèle commercial

Le centre IA existant vérifie l’appartenance à l’entreprise, l’abonnement, le modèle, la tarification, l’arrêt d’urgence, les réservations et les plafonds. Le calcul historique majore la taille UTF-8 du texte et du schéma de 1 024 tokens puis multiplie son estimation monétaire par 2,5. Cette borne s’applique aux extraits textuels. Le base64 d’un document ne constitue pas un compteur de tokens visuels. Les nouvelles fonctionnalités fournisseur sont fermées par défaut. La règle des extraits exige une route unique et un plafond explicite. Le quota initial est de 12 sélections par chantier et par mois, ajustable entre 1 et 100 par abonnement dans le Centre IA. Chaque soumission traite une seule page et entraîne au plus une réservation. Les plafonds historiques cumulatifs, par entreprise et global de 30 USD s’appliquent en plus.

Simulation comptable en USD pour **2 500 tokens d’entrée déjà majorés en nombre de tokens et 800 tokens de sortie**, sans cache, hors taxe ou conversion. Les montants ne sont pas des consommations observées.

| Abonnement | Modèle de référence | Entrée / sortie pour 1 M | Coût nominal simulé | Réservation à ×2,5 |
|---|---|---|---:|---:|
| Starter | GPT-6 Luna | 0,10 / 0,50 | 0,000650 | 0,001625 |
| Business | GPT-6.1 Terra | 1 / 5 | 0,006500 | 0,016250 |
| Pro | GPT-6.2 Sol | 2 / 10 | 0,013000 | 0,032500 |

Business peut utiliser Sol uniquement via une règle et un droit existants autorisés par le Super Administrateur. Astra reste au catalogue d’administration. Les fiches officielles indiquent entrée texte et image, sortie texte et Structured Outputs pour les trois modèles. La lecture non facturable du catalogue Devizia a retourné les trois identifiants. [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) · [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) · [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

| Opération | Unité de réservation prévue | Condition de mise en service |
|---|---|---|
| Recadrage visuel d’un plan | Texte, régions sélectionnées, résolution et tokens de sortie | Valider le compteur pour **l’ID exact** du modèle, la résolution et le niveau de détail. Vérifier la concordance avec une mesure facturée autorisée. |
| PDF multimodal | Texte extrait + coût visuel par page sélectionnée + sortie bornée | Extraire côté serveur les seules pages autorisées, borner le coût total avant tout départ et les envoyer une seule fois. |
| GPT Image | Texte d’entrée, références visuelles, dimensions, qualité, nombre de rendus | Accord commercial distinct, droits sur les images, modèle et prix vérifiés, plafond en USD, pré-réservation et rapprochement de l’usage image. |
| IFC / géométrie locale | Temps CPU, mémoire, taille du maillage et stockage | Limites d’exécution et de rétention avant ouverture du service de conversion. |

La table de multiplicateurs visuels consultée ne fournit pas de borne tarifaire pour les trois identifiants Devizia. Le MVP refuse ces entrées dans son endpoint IA. Il ne crée ni fichier fournisseur, ni vector store, ni coût de stockage OpenAI. Il utilise Responses avec `store:false` et sans outil. Les conditions de rétention applicables au compte doivent être revérifiées avant tout transfert de nouveaux types de documents. [Vision et coûts](https://developers.openai.com/api/docs/guides/images-vision) · [Entrées fichiers](https://developers.openai.com/api/docs/guides/file-inputs) · [Contrôles des données](https://developers.openai.com/api/docs/guides/your-data)

## Suite métier

| Étape | Source et calcul | Condition de validation |
|---|---|---|
| Dalle, sol, plafond, revêtement | Contour calibré → aire brute. Épaisseur documentée pour passer au volume. | Ne déduire les trémies qu’après identification de chacune. |
| Cloisons, doublages, façades et peinture | Longueur × hauteur documentée × nombre de faces concernées, moins ouvertures confirmées. | Conserver brut, déductions, net et hypothèse de faces avec leurs sources. |
| Fournitures | Surface nette × facteur de perte validé, arrondi au conditionnement disponible. | Conserver quantité posée, quantité commandée et référence de prix séparées. |
| Réseaux, équipements, menuiseries | Tracés et comptages indépendants par niveau et ouvrage. | Demander confirmation sur symboles ambigus, accessoires et doublons. |
| Terrassement, fondations, béton, toiture | Géométrie du document d’exécution et de la coupe utile. | Profondeur, épaisseur, pente ou prescription manquante bloquent le calcul correspondant. |

BTP-Estimator-FR existe ici dans les consignes et référentiels du moteur BTP. Une proposition doit garder ses hypothèses, ses exclusions et les prix réellement disponibles. Le périmètre suivant prévoit la correspondance explicite avec les bibliothèques d’ouvrages, le coût de main-d’œuvre et les conditionnements. L’estimation de structure, le ferraillage et le dimensionnement technique requièrent les études correspondantes.

## Priorités 2 et 3

1. **Analyse croisée et CCTP.** Indexer localement les pages avec identité documentaire et version, regrouper les preuves par lot, niveau et zone. Signaler les contradictions même si le modèle préfère une valeur. Une nouvelle version doit présenter les ajouts, changements et suppressions au professionnel. Qualifier les échelles multiples sur une même page, l’OCR local et le rapprochement des vecteurs sur un corpus annoté indépendant.
2. **Illustrations conceptuelles.** Conserver la liste des références et leur version, la sélection des matériaux, le modèle et les coûts. Porter la mention « Illustration conceptuelle » sur le rendu, sa fiche et l’export. Ne jamais injecter les images produites dans la chaîne des métrés. Le catalogue du projet liste des modèles GPT Image, dont GPT Image 2.6. Aucun essai de génération, d’édition, de variante ou d’achat de crédits. [Guide officiel de génération d’images](https://developers.openai.com/api/docs/guides/image-generation)
3. **Maquette issue d’un IFC.** Le témoin IFC4 contient une dalle extrudée et un niveau. Le script hors ligne ouvre le modèle avec IfcOpenShell, lit le GUID, le niveau et la géométrie triangulée. Le témoin est converti en GLB (mètres, axe vertical converti vers Y), métadonnées par GUID et niveau, association des quantités à la source IFC. Le démonstrateur Three.js et GLTFLoader exerce rotation, zoom, sélection et masquage sur une dalle synthétique. Contrôler les URI externes, textures, limites GPU, complexité de maillage, temps CPU, mémoire et licences avant tout import client. Chaque maillage doit libérer les ressources navigateur à la fermeture. [IfcOpenShell](https://docs.ifcopenshell.org/ifcopenshell/geometry_iterator.html) · [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)
4. **Reconstruction depuis la 2D et autres formats.** Une volumétrie exploratoire requiert contour, altitude, hauteur, unités et origine validés pour chaque niveau. Conserver la provenance de chaque hypothèse et afficher le degré de validation sur chaque ouvrage. L’import DXF/DWG attend des tests de profils, de versions, de conversions d’unités et une vérification des licences de distribution. Le téléversement en ligne de ces formats reste fermé.

Pour DXF, ezdxf propose la lecture des entités. Le convertisseur ODA est une piste distincte pour DWG. Sa disponibilité en téléchargement ne suffit pas à autoriser sa redistribution dans le SaaS. [Documentation ezdxf](https://ezdxf.readthedocs.io/en/stable/introduction.html) · [ODA File Converter](https://www.opendesign.com/guestfiles/oda_file_converter)


### Démonstrateur IFC hors ligne

Le témoin produit un GLB de 12 triangles et huit sommets. Le visualiseur autonome utilise Three.js, GLTFLoader, OrbitControls et WebGL. Sur ce seul témoin, Chromium a vérifié la rotation, le zoom, le masquage du rez-de-chaussée, la sélection de la dalle et l’affichage des trois dimensions, sans requête réseau. Il ne contient aucun import de fichier client. Le visualiseur est distribué sous forme de fichier HTML autonome avec la notice MIT de Three.js. Le paquet IfcOpenShell utilisé par le convertisseur local déclare LGPL-3.0-or-later. La distribution envisagée pour un service BIM devra identifier aussi les dépendances natives effectivement embarquées.

Pour reproduire dans un espace d’outils isolé, installer IfcOpenShell 0.9.0.post1 puis exécuter `python scripts/plans/qualify_ifc.py --glb dalle-reference.glb`. Installer Three.js 0.187.0 et esbuild 0.25.12 dans un dossier distinct et exécuter `node scripts/plans/preview-ifc.mjs DOSSIER_OUTILS dalle-reference.glb maquette-ifc.html`. Le corpus PDF/PNG/JPEG se régénère avec ReportLab 5.1.3 et Pillow 13.0.0 via `python scripts/plans/generate_corpus.py`. Le contrôle `python scripts/plans/qualify_corpus.py` utilise pypdf 7.2.0.
