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

## Contrôles de livraison

Vérifier le refus d’une identité interentreprises, le refus d’une modification par un administrateur ordinaire, l’absence des colonnes sensibles dans la réponse du catalogue, le rejet d’un modèle hors plan, les quotas concurrents et les erreurs réseau ambiguës. Les preuves exécutées et les limites sont consignées dans [le rapport](AI-TEST-REPORT.md).
