# Architecture du centre IA

## Configuration commerciale du 2 décembre 2026

Le routeur résout le plan de l’entreprise puis filtre le registre par les UUID autorisés. La migration `20261202120000` associe ces UUID aux entrées du fournisseur OpenAI. Starter utilise Luna, Business Terra, Pro Sol. Le secours initial est vide pour les trois offres. Un Super Administrateur peut autoriser explicitement Sol sur Business puis l’affecter à une règle compatible. Une modification côté client ne crée aucun droit. Les analyses de plans et le futur assistant demeurent des emplacements de configuration. [Routage et limites](AI-ROUTING.md)

Le routeur exige les sorties structurées pour la classification, l’affinage et la génération, y compris si une règle personnalisée omet cette capacité. PostgreSQL revérifie le droit au modèle lors de la réservation. Quota de devis et budget doivent être admis avant l’envoi. Chaque tentative payante, y compris un secours autorisé, nécessite sa propre admission. L’affinage s’arrête si le modèle requis est indisponible. [Repli Edge](AI-REPLI-EDGE.md)

## Point de départ vérifié

Le dossier initial sur C: était un dépôt sans commit avec deux entrées non suivies. La branche de travail provient de `crashboom34/devisia@a63e1b84`. La PR 19, fusionnée le 29 septembre 2026 à `503f3d6e`, est un ancêtre de cette référence. Les PR 26 et 27 ont livré puis stabilisé les contrats financiers et la duplication de devis. La PR 30 porte sur la reprise des sauvegardes. Le handoff de production du 29 novembre décrit la phase 1. La phase SQL 2 reste indépendante. [PR 19](https://github.com/crashboom34/devisia/pull/19) · [PR 27](https://github.com/crashboom34/devisia/pull/27) · [PR 30](https://github.com/crashboom34/devisia/pull/30)

| Fonction | Point de départ sur main | Intégration |
| --- | --- | --- |
| Frontend | Next.js App Router, React, Tailwind, composants UI locaux | Panneau super administrateur et sélecteur sur le dossier |
| Accès | Supabase Auth, rôles globaux et appartenance à une organisation | Authentification avant lecture du dossier et contrôles au moment de la réservation |
| Routage | `ai_models`, `subscription_tiers.ai_model_id`, `plan_ai_policies`, routeur Edge | Réutilisation du catalogue et des règles, avec adaptateurs OpenAI et OpenRouter |
| Génération | Appels OpenRouter dans `generate-estimate` et `refine-project` | Passage par `executeAiRequest` ; `regenerate-estimate` délègue à la génération |
| Contrats BTP | Dix spécialités documentaires dans `btp-refinement.ts`, classement et affinage guidé, validation et calculs de devis | Les spécialités continuent d’alimenter les questions et l’estimation préliminaire |
| Abonnements | Starter, Business, Pro en base, vues tarifaires, droits par fonctionnalité, références Stripe dans la page de tarifs | Gérer les droits IA sur le plan actif de l’entreprise |
| Suivi | `api_usage_logs` historique | Registre des tentatives et des réservations pour les nouvelles dépenses |

Les identifiants historiques dépendent des lignes actives de la base. Les migrations recensent des entrées OpenRouter de plusieurs éditeurs. Le code de référence imposait le fournisseur `openrouter` à la résolution de modèle. Aucune lecture des paramètres d’un client réel n’a servi à cet audit.

## Parcours d’une demande

1. Le client transmet le projet, une préférence et un identifiant de demande.
2. La fonction Edge vérifie la session, le projet et l’organisation, puis résout la fonctionnalité, le plan et les candidats.
3. Pour une génération ou régénération, PostgreSQL réserve aussi une place du quota mensuel de devis de l’utilisateur. Le verrou utilise le mois UTC et compte devis enregistrés et réservations actives. La passerelle réserve ensuite les tokens et le budget avant d’appeler le fournisseur.
4. L’adaptateur OpenAI envoie une requête Responses ponctuelle. L’adaptateur OpenRouter conserve son contrat de chat. Les modules métier transmettent un schéma et des données, sans choisir d’identifiant commercial.
5. Le validateur normalise la proposition BTP. Le moteur de calcul détermine les montants à partir des postes et la procédure de persistance conserve les protections historiques. La persistance du devis et la consommation de sa place sont atomiques. Une tentative interrompue libère sa place, ou celle-ci expire après 15 minutes. Une réservation monétaire ambiguë reste retenue jusqu’au rapprochement. Le registre associe tokens et durée à chaque tentative.
6. L’artisan relit le brouillon. La validation métier et la gestion du chantier suivent le parcours existant.

Les routes document/extraction, matériaux, CCTP, risques et assistant sont des capacités configurables pour les consommateurs métier correspondants. Les opérations purement arithmétiques, la duplication de devis et les agrégats de rentabilité restent déterministes. Une entrée du registre ne crée pas à elle seule une nouvelle application d’analyse de plans.

## Exploitation

Le catalogue et les affectations résident dans PostgreSQL. Un changement de modèle compatible se fait depuis le panneau. Ajouter un nouveau protocole fournisseur, un format multimodal ou un outil réseau exige un adaptateur et une validation spécifiques. Les secrets demeurent dans les fonctions Edge. Voir [mise en service](AI-SETUP.md), [routage](AI-ROUTING.md) et [rapport de tests](AI-TEST-REPORT.md).
