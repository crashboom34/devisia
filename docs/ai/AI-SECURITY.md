# Sécurité et données

## Frontières de confiance

Le navigateur porte le jeton Supabase de l’utilisateur. Les fonctions Edge valident ce jeton avant les opérations privilégiées et rattachent le projet à une organisation. Les décisions de routage, la réservation et la journalisation s’effectuent côté serveur. Les clés des fournisseurs sont lues dans le runtime. Les points de terminaison fournisseur sont définis par les adaptateurs. Les réponses d’administration utilisent des informations de configuration, des codes d’erreur et des identifiants de modèle.

Le rôle global `super_admin` pilote les règles partagées. L’administrateur d’une entreprise reste soumis aux droits de son entreprise. Les transactions de réservation et de règlement sont réservées au rôle de service. Les changements de configuration ont un journal d’audit. Les colonnes historiques pouvant contenir des secrets sont exclues des projections du navigateur. Les identifiants, temps et coûts d’usage demeurent des données d’exploitation à accès restreint.

## Contenu métier

Les textes de chantier, les réponses de l’utilisateur et les données de modèle sont traités comme des entrées non fiables. Les consignes serveur limitent la tâche. Les schémas et validateurs contrôlent le résultat avant son utilisation. Le modèle reçoit le contexte utile au dossier. Un texte libre peut encore contenir des coordonnées ou d’autres informations personnelles saisies par l’auteur. Pour la qualification, utiliser des dossiers synthétiques. Le modèle ne dispose ni d’un outil SQL ni d’un outil de paiement.

Les données extraites, normes présumées, prix indicatifs et hypothèses demeurent sujets à vérification. La relecture de l’auteur, les limites de quantité et les calculs applicatifs restent nécessaires même si la structure d’une réponse est valide.

## Conservation OpenAI

L’adaptateur envoie `store: false` pour les Responses synchrones. Ce choix limite le stockage d’état applicatif. OpenAI décrit séparément les journaux de surveillance des abus et une conservation usuelle pouvant aller jusqu’à trente jours, avec exceptions. Les contrôles renforcés exigent l’éligibilité et une approbation au niveau organisation ou projet. Vérifier les réglages effectifs dans **Settings → Organization → Data controls**, le contrat de traitement, les sous-traitants, les lieux de traitement et la politique interne avant les premiers dossiers réels. Aucune preuve de Zero Data Retention, de résidence régionale ou de conformité RGPD intégrale du projet n’a été fournie. [Documentation officielle des contrôles de données](https://developers.openai.com/api/docs/guides/your-data)

OpenRouter dispose de ses propres conditions et de fournisseurs sous-jacents. Une affectation à OpenRouter engage ce chemin de traitement. Les journaux, fichiers de recette et exports CSV doivent suivre la durée de conservation et les habilitations décidées par l’exploitant.

## Vérifications du 2 décembre 2026

La restriction commerciale porte sur l’UUID de l’entrée fournisseur, avec une seconde vérification lors de la réservation SQL. Les règles et préférences reçues du navigateur restent soumises aux habilitations serveur. Les refus d’admission et erreurs de modèle, budget ou quota sont rendus sous forme de codes. Le diagnostic d’échec d’écriture du journal de génération utilise une indication fixe.

La production a encore deux adaptateurs OpenRouter directs et un ancien proxy actif dont le paquet exact est indisponible. Un changement du frontend ou du drapeau d’urgence du nouveau système laisse ces chemins accessibles. La mise en service reste bloquée jusqu’à la fermeture vérifiée des entrées natives et à la disponibilité d’un repli compatible. [Inventaire et décisions par fonction](AI-REPLI-EDGE.md)

Le nom `OPENAI_API_KEY` est présent dans Vercel Preview et Production. Le connecteur a été interrogé sans déchiffrement. Le coffre cible pour les fonctions est Supabase Edge Secrets. Le reçu privé d’identité du 1er décembre ne démontre ni les crédits restants ni la configuration de conservation du projet. Les sorties structurées protègent le format. Les champs de texte et les valeurs métier exigent toujours validation et relecture. Aucune donnée restaurée n’a servi à une requête fournisseur.

Le lockfile du candidat passe les audits npm et Deno. Sur le lockfile historique du déploiement Vercel `a63e1b84`, `npm audit --omit=dev` relève une alerte critique sur `cross-spawn` pour la création de processus batch sous Windows. L’audit signale une dépendance affectée. L’exploitabilité dans le frontend Vercel servi reste non mesurée. Utiliser le retour à l’artefact historique uniquement pendant l’incident et limiter sa durée. [Avis de sécurité](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)

## Contrôles de livraison

Vérifier le refus d’une identité interentreprises, le refus d’une modification par un administrateur ordinaire, l’absence des colonnes sensibles dans la réponse du catalogue, le rejet d’un modèle hors plan, les quotas concurrents et les erreurs réseau ambiguës. Les preuves exécutées et les limites sont consignées dans [le rapport](AI-TEST-REPORT.md).
