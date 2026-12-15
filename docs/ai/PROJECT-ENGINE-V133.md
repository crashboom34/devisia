# Devizia V1.3.3 · Du plan au devis

## Parcours

Ouvrir la démonstration protégée et charger le dossier témoin. Analyser les quatre pages. Deux coupes proposent des hauteurs différentes pour le séjour au même niveau. Une fois la coupe de référence retenue, l’écran présente le produit de la surface du plan et de la hauteur de la coupe. Le professionnel contrôle les deux sources, enregistre la hauteur et valide séparément le volume.

La planche de niveau porte une surface totale de travaux de 32 m². Ouvrir la cote dans **Cotes et annotations**, puis la valider. Dans **Affinage du dossier témoin**, la surface apparaît avec sa source et la question d’accès reste ouverte. Le démonstrateur utilise la même fonction de rapprochement que le handler Affiner, avec des questions synthétiques et un registre dans la session. Le parcours connecté lit le registre PostgreSQL avec le jeton du membre et conserve la provenance propre à chaque réponse.

La correction d’une hauteur validée crée une révision. Les volumes liés à la version précédente deviennent obsolètes et gardent leur historique. Le professionnel recalcule et valide le nouveau volume. Une proposition de devis devenue obsolète est refusée par PostgreSQL. Un devis déjà créé conserve son instantané.

Les travaux validés alimentent la base de préchiffrage, la liste d’approvisionnement et un brouillon distinct. Un exemple avec 20 m² de travaux, 10 % de pertes et des colis couvrant 5 m² donne 22 m² de besoin et cinq colis pour 25 m² à commander. À 40 € HT par colis saisis pour la recette, l’achat vaut 200 € HT. Un coût de matériau observé sur ce chantier peut être repris explicitement à unité compatible. Le coût interne reste daté et attribué à sa source. Un catalogue sans unité ou sans prix observable ne fournit pas de correspondance automatique. Le rendement et les heures suivent la base déterministe existante. Les prix de vente et les autres postes du déboursé passent par le parcours de chiffrage.

La vue volumique s’appuie sur les surfaces et volumes géométriques validés sur le dossier témoin, dont les planches partagent le même repère. Rotation, zoom, vue de dessus, filtre de niveau et lien vers la mesure permettent de contrôler le résultat. Les plans ordinaires demandent une preuve du repère métrique commun et des altitudes avant d’alimenter cette vue.

## Données, accès et décisions

La migration candidate ajoute un journal de faits à la suite des migrations Plans & Métrés. Elle réutilise le projet, l’organisation et les versions documentaires existants. Chaque révision conserve le type, l’unité, la portée, la méthode, les hypothèses, la page et la zone source. Les membres lisent les données de leur entreprise. Les responsables inscrivent ou corrigent les informations. Les tables du registre sont fermées et les RPC vérifient l’entreprise et le droit Plans & Métrés. Une écriture borne sa taille et déduplique la même opération. Les corrections verrouillent le projet, préservent l’historique et refusent la révision devenue concurrente.

Le moteur d’affinage utilise quatre correspondances exactes de portée projet. Surface totale des travaux, nombre de niveaux, nombre de fenêtres, hauteur sous plafond générale. Deux valeurs incompatibles suspendent la reprise de cette information. La surface habitable et les hauteurs par pièce restent distinctes. Les réponses manuelles ont priorité. Si un fait issu du registre devient obsolète, une lecture réussie rouvre la question correspondante. Une panne de lecture préserve l’état précédent. Les identifiants et noms des documents restent hors du prompt fournisseur.

Le calcul local archive uniquement les extractions du dossier témoin vérifié par SHA-256 dans IndexedDB, avec purge après sept jours et commande d’effacement. Le cache ne contient ni PDF ni URL signée. Le navigateur doit recharger le même PDF pour reprendre sur une autre session. Les pièces réelles de la qualification privée restent dans la session courante. Une extension aux chantiers connectés demande une décision sur le stockage intersession, le poste partagé, les accès révoqués et l’effacement.

## Qualification sur plans professionnels

1. Désigner les fichiers, leurs versions et les pages pertinentes. Ouvrir la Preview privée dans un navigateur contrôlé, avec le corpus témoin comme vérification initiale. Charger ensuite uniquement les fichiers désignés. Commencer par le traitement local.
2. Préparer un relevé indépendant avec la planche, le niveau, la pièce, le lot, la zone, la méthode et la valeur de référence. Fixer la tolérance avant ouverture des résultats. Valeurs proposées pour la recette synthétique et le premier étalonnage professionnel. Écart absolu au plus grand de 0,02 m et 1 % pour une longueur, 0,05 m² et 1 % pour une surface, 0,10 m³ et 2 % pour un volume. Comptages exacts. L’artisan fixe les tolérances contractuelles selon les documents et ouvrages.
3. Rapprocher les valeurs sur la même unité et le même ouvrage. Distinguer détection correcte, ouvrage manquant, faux positif et abstention. Mesurer l’erreur absolue, l’erreur relative sur les références non nulles, les corrections et le temps jusqu’au brouillon. Comparer à un métré manuel chronométré du même périmètre. Relever les erreurs du brouillon et les prix encore à renseigner.
4. Autoriser séparément toute transmission d’une planche. La démo fonctionne localement. Un essai connecté ultérieur borne et comptabilise chaque relecture selon le contrat existant.

## FinOps et tâches longues

La V1.3.3 utilise le calcul local et des scénarios synthétiques pour la recette. Aucun appel fournisseur supplémentaire. L’usage documentaire précédemment rapproché est de 0,035810 USD. La réservation historique ambiguë de 0,343525 USD reste comptabilisée séparément. Le reliquat live sera rapproché avant un prochain appel autorisé. Le routage Luna, Terra et Sol, le catalogue Astra, l’arrêt d’urgence et les plafonds commerciaux suivent les règles en vigueur.

Le dossier séquence les pages dans le navigateur. Les services hébergés traitent des transactions bornées. Une future file de relecture payante doit lier consentement, modèle, empreinte, coût maximal et état à chaque page. Avant la mise en file, une transaction PostgreSQL réserve le maximum cumulé sur le dossier et vérifie aussi les plafonds de l’organisation, de l’offre et du mois. Ajouter un reçu par page, un identifiant unique de rejeu et une confirmation fournisseur avant libération d’une réserve ambiguë. La relecture payante en lots reste fermée. [Limites Supabase](https://supabase.com/docs/guides/functions/limits)

## Antivirus hébergé et effacement

Le worker ClamAV V1.3.2 reste la base de qualification. Les reçus précédents établissent le refus authentifié, la validation saine, le refus par défaut et la purge du témoin. Le PDF de quatre pages a pris 36,879 s avec chargement des signatures dans l’environnement isolé. Le plafond moteur est de 45 s, une analyse à la fois, avec 1 280 Mio pour le conteneur éphémère. Le P95, le débit réel et la marge mémoire au rechargement demandent une campagne sur des fichiers représentatifs.

Pour un essai d’hébergement, séparer l’admission de métadonnées et le traitement. Garder le PDF en quarantaine privée. Le service de scan prend uniquement un travail autorisé, lit le document par un accès limité à une version et remet un reçu lié à son empreinte. Prévoir un canal privé authentifié, des jetons courts, un conteneur sans réseau pour le scan, un service de signatures distinct et des journaux limités aux états, durées et tailles. Une indisponibilité conserve la quarantaine. Surveiller la fraîcheur des bases, les délais de file, la mémoire, les fichiers abandonnés et l’atomicité de la purge. Exécuter le contrôle de charge avec tests sains, témoin inoffensif, délais, doublons et arrêt d’un travailleur. Aucun compte d’infrastructure n’est créé.

Chiffrage indicatif de calcul seul hors TVA d’après le barème Hetzner publié. CX23 à 5,49 €/mois hors IPv4 pour 4 Go, CX33 à 8,49 €/mois pour une marge de capacité supplémentaire. Ajouter supervision, liaison privée, stockage et exploitation selon l’architecture retenue. La documentation ClamAV recommande une marge mémoire pour le rechargement des signatures. [Barème](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/) · [Mémoire ClamAV](https://docs.clamav.net/manual/Installing/Docker.html) · [Signatures](https://docs.clamav.net/manual/Usage/SignatureManagement.html)

Une demande d’effacement doit inventorier les faits, mesures, propositions, devis et sauvegardes qui citent la source. Une fois le périmètre et les obligations de conservation établis, prévoir la révocation des accès, la purge du PDF et du cache, et une preuve de décision minimale attachée aux versions de devis qui la nécessitent. Les documents déjà référencés conservent la protection de la V1.3.2. L’effacement différencié n’est pas opérationnel.

## Devizia Vision

Le relevé historique du catalogue du projet montrait notamment les modèles GPT Image 1 mini, 1.5 et 2. La disponibilité reste à revérifier dans le projet avant un essai. Préparer un registre de génération d’images distinct du routage commercial. Enregistrer demande, référence autorisée, vue, matériaux, ordre de variantes et provenance du résultat. Les rendus servent à la visualisation conceptuelle. Le moteur de quantités utilise uniquement les données géométriques et documentaires validées. Aucun rendu IA généré pendant cette mission.
