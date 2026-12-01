# Routage des demandes

Une préférence de l’écran est attachée au couple utilisateur–entreprise. L’identifiant transmis par le client est une préférence ; le serveur recharge le plan actif de l’entreprise, vérifie l’appartenance au projet et applique les capacités, les droits et les plafonds. Le serveur lit les tables à chaque demande. Pour un appel sans préférence, la règle de la fonctionnalité prime sur le mode global. Les droits, les capacités et les plafonds s’appliquent dans les deux cas. Les modifications de configuration prennent effet sur les nouveaux appels.

| Mode | Comportement |
| --- | --- |
| Manuel | Requiert la permission de choix explicite, un modèle actif et une affectation autorisée pour le plan. |
| Automatique | Sélectionne la règle du plan correspondant à la fonctionnalité et au niveau de complexité. En l’absence de règle, le modèle attribué au plan doit lui aussi être autorisé. |
| Économique | Privilégie le candidat compatible le moins cher parmi les choix autorisés. |
| Performance | Privilégie la préférence premium puis les observations disponibles sur les candidats, notamment erreurs et latence. La latence mesure le temps de réponse ; elle ne mesure pas l’exactitude métier. |

Les libellés rapides, équilibrés et expertise donnent une préférence au routeur. Le plan limite le raisonnement. Les réglages de la fonctionnalité encadrent la sortie et le coût de la demande. Un candidat désactivé, incompatible ou hors enveloppe doit céder la place à un candidat autorisé ou provoquer un refus. Le mode manuel garde le choix demandé.

## Appels métier

- `refine-project` classe le chantier (clé de fonctionnalité `classification`) et prépare les questions du dossier. Les règles BTP existantes fournissent une aide déterministe si l’IA de questions est indisponible.
- `generate-estimate` choisit la route de génération, construit le contexte et contrôle la réponse avant la persistance du brouillon ou de l’estimation préliminaire.
- `regenerate-estimate` reprend le parcours de génération. Le devis source doit appartenir au projet et les états commerciaux sont vérifiés en base.
- Les limites et les règles pour CCTP, métrés, plans ou assistant sont configurables. Chaque futur consommateur transmettra une fonctionnalité explicite et son schéma de sortie à la même passerelle.

Le registre `prompt_templates` de la PR 19 fournit la dernière version active des consignes pour classification, génération et questions. Les exigences de structure et de validation BTP restent dans les fonctions partagées. Une version ou une consigne invalide interrompt la voie IA concernée.

## Rejeu et secours

Le client conserve l’identifiant d’une opération pendant un envoi ou un nouvel essai. Les tentatives fournisseur sont enregistrées séparément. Le refus d’authentification, les crédits épuisés, une issue réseau ambiguë ou un rapprochement impossible interrompent le chemin correspondant. Un secours configuré doit franchir à son tour les contrôles d’abonnement, de fournisseur, de budget et de capacité.

Pour valider un changement sans redéploiement, exécuter deux demandes distinctes du même dossier synthétique. Entre les deux, modifier et enregistrer le modèle ou la règle de ce plan. Comparer les traces de la fonctionnalité et vérifier que le devis antérieur conserve ses postes et montants.
