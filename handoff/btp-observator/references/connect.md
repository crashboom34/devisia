# Devisia Connect 2.1 • prototype local

## Ce qui fonctionne

Deux entrées distinctes alimentent une boîte de validation privée SQLite. La première relève automatiquement les exports déjà téléchargés dans un dossier choisi. La seconde interroge un flux HTTPS explicitement autorisé, à intervalle configuré, sans navigateur. Aucun appel vers Devisia, aucune connexion à un extranet, aucun achat. L'extension ne demande ni identifiants, ni cookies, ni accès aux onglets existants. Elle ne déclenche pas le téléchargement sur les sites fournisseurs.

## Essai synthétique sous Windows

1. Extraire le dossier btp-observator entier. Dans Chrome ouvrir chrome://extensions ou dans Edge edge://extensions. Activer le mode développeur puis charger le dossier extension non empaqueté. Cliquer sur l'icône Devisia Connect.
2. Créer deux dossiers privés distincts hors du dépôt, par exemple D:\DevisiaConnect\A\Exports et D:\DevisiaConnect\A\Reception. Un couple par agence et entreprise. Sélectionner les deux dans cet ordre. Choisir le préfixe TarifAgence- et démarrer. Déposer references/TarifAgence-demo.csv dans Exports. Un fichier stable sur deux passages doit être copié dans Reception avec un nom dc- suivi de son empreinte SHA-256 et de son extension.
3. Copier references/connect-local.json hors dépôt dans D:\DevisiaConnect\A\config.json. Remplacer inbox par D:/DevisiaConnect/A/Reception. Réserver le dossier à l'utilisateur Windows. Depuis le répertoire du skill, exécuter :

       python scripts/connect.py D:/DevisiaConnect/A/config.json D:/DevisiaConnect/A/demo.sqlite --watch

4. Le premier passage doit signaler un nouveau lot. Arrêter par Ctrl+C. Relancer sans --watch pour un seul passage. Un deuxième import du même contenu doit signaler zéro nouveau lot. Contrôler dans la table batches les deux lignes, les prix nets 1,32 et 7,80 et leur statut review_required. Aucun mappage automatique vers un ouvrage.
5. Modifier le prix du CSV synthétique puis le redéposer. Attendre deux passages. Un second lot doit apparaître, sans écrasement du premier. Arrêter le relevé depuis l'onglet. La fermeture de l'onglet met aussi fin à la surveillance. Le navigateur peut ralentir ou suspendre les contrôles en arrière-plan. Les poignées de dossier ne persistent pas après fermeture.

Le traitement se fait toutes les 30 secondes environ. Seuls les fichiers CSV, JSON et XLSX non vides de 5 Mo maximum au premier niveau, dont le préfixe correspond exactement, sont relevés. Les anciens fichiers du même préfixe sont également traités. Ne choisir ni un dossier général de téléchargements ni un dossier partagé. Le préfixe ne prouve pas l'origine du fichier. Les documents restent locaux, à protéger et purger selon la politique de l'entreprise. Aucun effacement automatique. Le lot est dédoublonné par entreprise, agence et contenu binaire. Les doublons sémantiques entre fichiers différents restent à réconcilier côté application. L'extension ignore un fichier déjà copié si taille et date de modification n'ont pas changé. Redémarrer la surveillance pour le relire.

## Flux autorisé sans navigateur

Exemple de configuration fictive, ne pas utiliser en production :

    [{
      "org":"DEMO","agency":"A","format":"csv",
      "host":"supplier.invalid","url":"https://supplier.invalid/exports/net.csv",
      "token_env":"DEMO_SUPPLIER_TOKEN","every_hours":24,
      "currency":"EUR","basis":"NET_HT","eco":"unknown",
      "columns":{"sku":"Code","unit":"Unité","net":"Net HT","date":"Effet"}
    }]

Utiliser uniquement une configuration opérateur de confiance, avec contrôle des sorties réseau et hôte fournisseur public validé. Aucun secret en URL. Le jeton Bearer facultatif provient d'une variable d'environnement. Aucun transfert de session navigateur. GET HTTPS direct sans redirection. Une seule source par agence. Fréquence minimale une heure entre succès. Après erreur HTTPS, --watch temporise en mémoire de 60 secondes à une heure et tient compte de Retry-After exprimé en secondes. Préférer un déclenchement externe espacé pour les essais de flux. Ne pas activer de flux réel sans temporisation des erreurs et contrôle contractuel. Pour fonctionner PC éteint il faudra exécuter le connecteur sur une infrastructure autorisée toujours active.

## Contrat et limites

- Une base privée par entreprise. L'agent local est destiné à un opérateur de confiance. SQLite n'est ni chiffré par ce prototype ni un dispositif d'habilitation multi-utilisateurs.
- CSV UTF-8 séparé par point-virgule (separator configurable), JSON liste ou records, XLSX une feuille sans formule. Code article texte, unité texte, prix net HT en euros strictement positif, date ISO optionnelle. Sans date, conserver null. Configurer eco selon la source (included, excluded, unknown). Les prix bruts, remises, échelles et devises ne sont pas déduits. Ne pas injecter de documents non fiables dans ce prototype local.
- Le format de démonstration est inventé. Créer les profils Chausson, Richardson et autres après examen des véritables en-têtes et validation du périmètre. Aucun accord ni accès fournisseur fourni.
- Pour chaque lot, vérifier l'entreprise, l'agence, les unités, les doublons, les prix anormaux, la période de validité et les contributions avant réconciliation. Aucun prix ne doit devenir exploitable sur la seule foi du fichier. Déduire l'organisation de la session côté serveur. Les six modules 2.0 restent disponibles séparément. Ne pas confondre les observations Connect avec les offres complètes de scripts/sync.py.
- Dans Devisia, raccorder les imports à la branche locale des moteurs, en reprenant les contrôles d'habilitation et la validation prix → article → ouvrage → nouveau devis. Ne pas installer les scripts Python dans le Worker.

## Tests

Depuis la racine du skill, Python 3.10+ avec openpyxl et pypdf pour la suite complète, Node 22+ avec python dans le PATH :

    python -m unittest discover -s scripts
    node --test tests/relay.test.mjs

Les tests Node simulent les dossiers et exécutent l'agent réel sur un fichier temporaire. Ils ne remplacent pas une recette manuelle des sélecteurs Chrome et Edge.
