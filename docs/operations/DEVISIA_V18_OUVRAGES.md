# V1.8 · Bibliothèque d’ouvrages de l’entreprise

Étude locale sur données synthétiques, issue de la [V1.7](https://github.com/crashboom34/devisia/pull/41). Aucun outil de ce lot n’est activé dans la production ou sur le Worker de qualification. Le développement utilise les bibliothèques du dépôt, sans service supplémentaire.

## Essayer le parcours

Dans **Maison des pins → Chiffrage → Bibliothèque d’ouvrages**, consulter le modèle commun « Interrupteur encastré posé ». La vue éclatée illustre les deux assemblages. Le détail affiche une fixation par emploi. Une copie privée sert à réviser le coût du mécanisme, le temps de pose, le coût horaire et le prix de vente. La personne habilitée doit préciser la date et la source, puis confirmer.

1. Copier la fiche commune une seule fois dans l’entreprise. Son relevé du 15 janvier date de plus de 180 jours au 14 décembre 2026, date fixe de la simulation. Il reste consultable. L’application au brouillon demande une révision plus récente.
2. Saisir un mécanisme à 4,56 €, 12 minutes de pose à 46 €/h, une vente à 24,50 € et un relevé du 4 décembre. La révision v2 ne modifie aucun devis.
3. Prévisualiser les 21 unités. Relire le détail du coût, les écarts et la ligne de vente. Valider l’application au seul brouillon privé DEV-OUV-002. L’aperçu client comporte la désignation, la quantité, l’unité, le prix HT et les montants de vente. Il ne contient aucun coût ni aucune justification interne.
4. Réviser à 14 minutes et 25,20 € de vente avec un relevé du 8 décembre. Appliquer la v3 et consulter l’historique. Rouvrir la v2 puis confirmer son application pour revenir à cette version. Les trois décisions et les trois versions restent lisibles. DEV-TCE-001 v1 demeure accepté et intact.

## Vérification indépendante

Le prix de vente est saisi explicitement. Les composants et la pose sont calculés avant tout changement. Le chiffrage des achats par boîtes reste dans le [lot TCE](DEVISIA_V16_TCE.md). La bibliothèque suppose que le stock couvre la quantité effectivement posée. Ne pas additionner ces deux bases de coût.

| Paramètres d’exercice | Fiche commune | v2 privée | v3 privée |
|---|---:|---:|---:|
| Mécanisme par point | 4,80 € | 4,56 € | 4,56 € |
| Deux fixations par point | 0,24 € | 0,24 € | 0,24 € |
| Petit outillage par point | 0,26 € | 0,26 € | 0,26 € |
| Temps pour 21 points | 315 min | 252 min | 294 min |
| Main-d’œuvre du lot | 241,50 € | 193,20 € | 225,40 € |
| Coût total HT | 352,80 € | 299,46 € | 331,66 € |
| Vente HT | 525,00 € | 514,50 € | 529,20 € |
| Vente TTC avec 20 % de TVA | 630,00 € | 617,40 € | 635,04 € |

Le moteur calcule les proportions avec des fractions. Les arrondis au centime se font sur le total de chaque famille, au demi-centime supérieur. Par exemple, la pose à 14 minutes coûte 10,7333… € par point. La multiplier après arrondi à 10,73 € produirait 225,33 € pour le lot, soit 7 centimes de moins. On utilise 294 minutes à 46 €/h pour obtenir 225,40 €. La [projection client](../../lib/library/preview.ts) réutilise le moteur de vente du dépôt.

## Contrats de lecture et d’écriture

- La [migration](../../supabase/migrations/20261214160000_work_library.sql) déclare `work_library` fermée et configurable. Un responsable propriétaire ou administrateur doit être habilité dans l’organisation du chantier. Cette capacité est indépendante de TCE, de Vision et des pièces fournisseurs. Les réglages de lecture et d’écriture sont aussi fermés à l’installation. Aucun droit supplémentaire sur les plans ou sur les documents.
- Les tables privées sont soumises aux politiques de sécurité par ligne et retirées des accès directs. Les deux seules RPC utilisateur sont `get_work_library` et `record_work_library`. La première relit le chantier et la référence acceptée. La seconde reçoit une action précise, une révision, une empreinte et un identifiant unique. L’identité de l’auteur vient de la session. Le serveur fixe la cible, la règle de calcul et les prix appliqués.
- La copie et les révisions d’un modèle appartiennent à l’entreprise. Le brouillon et les décisions d’application appartiennent au chantier. La référence du modèle commun, les six paramètres, l’auteur, la date et les empreintes des sources permettent de relire une décision. Les applications gèlent aussi la version et le coût complet. Un retour à une version antérieure ajoute une décision.
- La lecture d’un historique incomplet, contradictoire ou rattaché à un autre périmètre est refusée par le client. Après perte de réponse, le bouton de vérification représente la même demande. La relecture confirme les faits persistés. En cas de retrait de droit, l’écran est retiré à la revalidation et les opérations restent protégées par le serveur. Les paramètres privés ne sont pas stockés dans le navigateur.
- Le [moteur de composition](../../lib/library/calcul.ts) traite un graphe contrôlé. Il refuse les cycles, doublons directs, composants absents, unités incompatibles, nombres non finis et rendements non positifs. Les limites techniques d’exercice sont 256 nœuds distincts, 32 enfants par assemblage, 16 niveaux de profondeur, 4 096 visites et 10 000 unités par calcul. Le détail partagé est compté à chaque emploi. Ces limites n’affectent aucun abonnement.

## Qualification et repli

Depuis un environnement de test vierge, suivre le [workflow CI](../../.github/workflows/qualification.yml). Après les jeux commerciaux, Vision, BIM, TCE et Fournisseurs, exécuter `supabase/tests/library-rehearse.py` sur PostgreSQL 17 local avec le suffixe de démonstration du lot précédent. Le programme contrôle le registre de référence à 76 versions et construit des bases distinctes pour le profil fermé, la démonstration et la concurrence. La base synthétique reproduit le schéma métier nécessaire. Elle n’est pas une restauration à 76 migrations de la production.

Les tests [de calcul](../../tests/library-calcul.test.ts), [du journal et des prix](../../tests/library-workspace.test.ts) et [du client](../../tests/library-api.test.ts) précèdent la [recette Chromium](../../tests/library-project.e2e.mjs). L’interface exige Next en développement, les deux adresses sur boucle locale et `NEXT_PUBLIC_LIBRARY_STUDY_ENABLED=true`. La recette remplace la connexion et le transport. Elle exécute les RPC réelles avec le rôle authentifié et les identités synthétiques. Ne pas fournir de clé réelle. Tester le rejeu, la révocation en cours de saisie et le retour à l’ancien prix sur téléphone et ordinateur.

Pour se replier, suspendre les écritures, contrôler la consultation, puis fermer la capacité et revenir au frontend V1.7. Conserver les lignes, les empreintes et le journal. Aucune suppression, réécriture du devis accepté ou restauration par-dessus une base. Avant une ouverture ultérieure, il faudra qualifier des modèles et entreprises supplémentaires, la pagination des historiques, les règles de fraîcheur réelles, les exports commerciaux, les performances sur Worker et les interactions avec l’éditeur de devis. L’essai couvre une seule nomenclature commune, un brouillon privé par dossier, des prix manuels et un aperçu de vente. Aucun import de catalogue libre, commande, inventaire réel, synchronisation ou facturation.
