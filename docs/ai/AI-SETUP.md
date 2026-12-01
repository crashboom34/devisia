# Mise en service et recette

Le centre se trouve dans **Administration → Intelligence artificielle**, à `/admin/ai`. Utiliser un compte ayant le rôle global `super_admin` dans `admin_users`. Le projet OpenAI et le projet Supabase sont deux ressources distinctes.

## Crédits et permissions

Dans le compte ChatGPT Pro éligible, activer l’avantage API et vérifier l’organisation liée dans **Credit grants** sur la plateforme OpenAI. Le projet Devizia doit appartenir à cette organisation. Une clé de projet doit pouvoir lister les modèles et créer des Responses. Utiliser une clé restreinte à ce projet. Une découverte réussie établit la permission de lecture du catalogue. Une génération synthétique plafonnée permet de vérifier la permission de créer une réponse. Le montant accordé, son expiration et les éventuels crédits achetés se vérifient dans le compte du propriétaire. [Avantage API des abonnements éligibles](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions)

## Poste local

1. Installer les dépendances du dépôt avec Node 22.13 ou supérieur dans la série 22 et `npm ci`. Pour une recette connectée, utiliser une pile Supabase locale ou un projet dédié de qualification avec les migrations applicatives applicables. Vérifier la cible avant tout SQL.
2. Dans `.env.local` à la racine, renseigner l’URL et la clé publique **de qualification** sous les deux noms `NEXT_PUBLIC_SUPABASE_*` définis dans `.env.example`.
3. Ouvrir `supabase/functions/.env` dans l’éditeur local. Ajouter `OPENAI_API_KEY=` suivi de la valeur existante. Ajouter si nécessaire `OPENAI_PROJECT_ID` et `OPENAI_ORG_ID`. Conserver les autres entrées du fichier. Vérifier avec `git check-ignore supabase/functions/.env .env.local`. Le fichier local contient un secret en clair et doit rester accessible au seul opérateur.
4. Sur la base isolée au niveau de `main`, appliquer successivement `20261201120000_ai_control_center.sql` puis `20261201120100_ai_estimate_review.sql` depuis `supabase/migrations/`. Garder la phase financière 2 hors de cette opération. Lancer `supabase functions serve --env-file supabase/functions/.env`. Le runtime injecte les variables Supabase requises par les fonctions. Pour lancer le frontend sous Windows, utiliser `npx next dev -H 127.0.0.1 -p 3000`.
5. Ouvrir `http://localhost:3000/admin/ai`. Dans Connexions API, tester OpenAI puis actualiser le catalogue. Le test OpenRouter est indépendant et utilise sa clé existante. Choisir un modèle découvert, vérifier le prix et les capacités, puis l’activer et l’autoriser pour le plan de test. Utiliser uniquement des dossiers fictifs pour la recette. [Secrets des fonctions Supabase](https://supabase.com/docs/guides/functions/secrets)

## Environnement de production

Lors de la mise en service autorisée, le propriétaire ouvre le projet Supabase de production identifié dans le handoff, puis **Edge Functions → Secrets → Add new secret**. Ajouter ou mettre à jour uniquement `OPENAI_API_KEY` et, si nécessaires, les deux identifiants de projet et d’organisation. La valeur se saisit dans le champ secret Supabase. L’interface Next.js hébergée sur Vercel utilise les deux variables publiques Supabase habituelles. La clé OpenAI appartient au runtime Edge.

L’ordre de livraison est l’application ciblée des deux migrations ci-dessus, puis les fonctions `admin-ai-control`, `generate-estimate`, `regenerate-estimate` et `refine-project` avec leurs modules partagés, puis le frontend correspondant. Préparer d’abord la réversibilité sur une copie. Pour annuler des appels à venir, activer l’arrêt d’urgence et conserver le registre, les réservations et les preuves comptables. Un retour à un ancien binaire qui appelle directement OpenRouter requiert un contrôle distinct de la dépense. [Gestion des secrets Supabase](https://supabase.com/docs/guides/functions/secrets)

## Recette fonctionnelle

- Connecter un super administrateur puis un membre ordinaire. Vérifier l’accès au panneau avec le premier et le refus avec le second.
- Confirmer l’entreprise, l’abonnement et la route ciblée. Changer de modèle et ouvrir un nouveau devis brouillon. Vérifier la trace modèle et la consommation dans le panneau.
- Pour toute recette payante de cette phase, utiliser un budget isolé de **1 USD cumulé**, déduction faite des appels déjà effectués. Le budget applicatif initial de 30 USD concerne le service.
- Fixer un petit plafond, envoyer deux demandes simultanées et vérifier que les réservations et les rejets concordent. Tester l’arrêt d’urgence, puis le lever sur l’environnement de recette.
- Contrôler les lignes, hypothèses, quantités, prix et TVA du brouillon avant sa validation. Régénérer également un devis envoyé. Vérifier que la proposition est un brouillon inactif et que le devis commercial demeure actif. Vérifier que le changement de modèle respecte l’historique des devis et les droits des autres entreprises.
