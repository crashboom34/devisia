# BTP Estimator FR et estimation tous corps d'état

Daté du 22 décembre 2026. Diagnostic et stratégie seulement : aucun correctif n'est appliqué.

## Le correctif 1.3.0

`Devisia-BTP-TCE-1.3.0.patch` **n'a pas été trouvé** sur le poste. Ont été parcourus : les dossiers Devisia, Téléchargements, Documents, Bureau, OneDrive et les dossiers de skills. Son contenu, sa base de départ et sa compatibilité sont donc inconnus. Il n'est pas présumé intégré.

**À fournir par le propriétaire :** le fichier, ou son emplacement.

## Ce que Devisia utilise aujourd'hui

| Élément | Réalité |
| --- | --- |
| « BTP-Estimator-FR » | Un **rôle écrit dans les consignes** données au modèle (`_shared/ai-prompts.ts`). Ce n'est ni un moteur de calcul ni une base de prix. |
| Spécialités | Dix modules de questions par corps d'état (`_shared/btp-refinement.ts`) |
| Ratios de prix | Fourchettes 2024-2025 et coefficients régionaux **écrits en dur** dans la consigne. Sans source, ni date par prix, ni lien avec l'entreprise. |
| Calculs | Faits par Devisia, jamais par le modèle : totaux, TVA et marge sont recalculés |

Observation des prix existante :

| Support | Contenu |
| --- | --- |
| `quote_cost_items` | Date, fournisseur et source du prix par poste |
| `job_cost_catalog` | Coûts de chantier de l'entreprise |
| Bibliothèque (#51) | Coût matière, temps, coût horaire, source et date |
| Listes d'achat des plans | Prix d'achat liés à un relevé |

**Constat :** ces données existent, mais la génération d'un devis ne les lit pas.

## Contrôle de compatibilité, dès réception du fichier

1. Calculer son empreinte, le lire entièrement, y chercher secrets, données clients et commandes.
2. Identifier sa base de départ. Un correctif de skill et un correctif du dépôt Devisia ne se traitent pas de la même façon.
3. Tester `git apply --check` dans un worktree jetable issu de cette branche.
4. Comparer avec les fichiers modifiés ici : consignes, validation des lignes, coûts inconnus, migrations.
5. Refuser toute règle qui remplacerait un coût inconnu par zéro ou par un ratio non signalé.
6. Vérifier la licence et la provenance des prix fournis.

## Stratégie d'intégration

Principe : **le modèle propose des ouvrages et des quantités, l'entreprise fournit ses prix, Devisia calcule.**

Ordre des sources pour chaque prix, de la plus fiable à la moins fiable :

1. Bibliothèque validée de l'entreprise.
2. Dernier prix d'achat réel de l'entreprise, avec sa date et sa remise.
3. Rendements et coûts constatés sur ses chantiers, après validation.
4. Ratio indicatif, toujours marqué « à vérifier ».
5. Inconnu. Jamais zéro.

| Donnée de l'entreprise | État |
| --- | --- |
| Bibliothèque d'ouvrages | Prête dans cette branche |
| Coûts horaires, rendements, matériel | En partie : bibliothèque et coûts de chantier |
| Prix d'achat, fournisseurs, remises négociées | À construire, avec les factures fournisseurs |
| Frais généraux et marges cibles | À construire |
| Historique des chantiers | À construire, avec pointage et rentabilité réelle |

**Isolation :**
- Chaque donnée porte son entreprise et passe par la RLS. Aucune moyenne entre entreprises.
- Les coûts suivent la règle de [confidentialité](../architecture/CONFIDENTIALITE_RENTABILITE.md).
- Le modèle ne reçoit que les ouvrages utiles, sans nom de fournisseur ni remise négociée.
- Chaque ligne proposée garde l'origine et la date de son prix.

## Étapes proposées

1. Recevoir et qualifier le correctif.
2. Retirer les ratios en dur de la consigne. Les placer dans une table versionnée et datée.
3. Faire proposer les ouvrages de la bibliothèque pendant la génération.
4. Ajouter les prix d'achat, puis les rendements constatés.

Chaque étape demande un jeu de devis synthétiques de référence par corps d'état. Les étapes 2 et 3 modifient la génération : leur mesure exige des appels IA payants, donc un accord.
