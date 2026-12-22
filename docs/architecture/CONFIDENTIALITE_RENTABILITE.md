# Confidentialité des données de rentabilité

Daté du 22 décembre 2026. Décision du propriétaire : les coûts internes, déboursés et marges sont confidentiels. Migration : `20261222100000_internal_cost_confidentiality.sql`. Elle est testée en local et **n'est appliquée à aucune base distante**.

## Règle

| Personne | Accès aux coûts, budgets et marges |
| --- | --- |
| Dirigeant (`owner`) et administrateur (`admin`) de l'entreprise | Oui, toujours |
| Collaborateur (`member`) | Non par défaut |
| Collaborateur nommément autorisé | Oui, en lecture seule |
| Autre entreprise, visiteur anonyme | Non |

- Le droit est donné ou retiré par un dirigeant ou un administrateur, dans **Paramètres › Sécurité**.
- Il vaut pour une seule entreprise. Chaque accord et chaque retrait garde son auteur et sa date.
- Un collaborateur retiré de l'entreprise perd son droit. S'il revient, le droit n'est pas rétabli.
- Le droit s'ajoute aux droits commerciaux, il ne les remplace pas : sans `cost_engine_basic`, le panneau de marge reste fermé.
- Voir n'est pas modifier. Seuls les dirigeants et administrateurs modifient un devis ou enregistrent un coût.

## Ce qui est protégé

La règle est portée par une seule fonction de base, `private.can_view_internal_costs(organization_id)`. L'interface ne fait que refléter sa réponse.

| Surface | Protection |
| --- | --- |
| Lignes de devis | `get_project_estimates_for_client` renvoie à un non-autorisé des lignes reconstruites à partir d'une liste de champs commerciaux. Un champ interne ajouté plus tard reste masqué par défaut. |
| Table `estimates` | Les colonnes qui contiennent des coûts (`categories`, `line_items`, `estimate_data`) ne sont plus lisibles directement, pour aucun utilisateur connecté. |
| Coûts détaillés, budgets, coûts de chantier, avenants, bilans | Politiques RLS réservées aux personnes autorisées |
| Chantiers | La table porte le budget : elle est réservée. Les autres membres reçoivent la liste sans budget par `list_organization_jobs`. |
| Pointages | Le coût horaire figé n'est plus lisible directement |
| Synthèse financière d'un chantier | Même règle, contrôlée dans la fonction |
| Recherche et duplication | Ne lisent plus que des données sans coût, ou exigent un administrateur |
| Fonctions serveur d'IA | `generate-estimate` retire les coûts de sa réponse. `regenerate-estimate` et `finalize-estimate` n'en renvoient pas. `edit-estimate-command` exige un administrateur. |
| PDF client | Aucun coût ni marge, contrôlé sur le fichier produit |

## Preuves

- `supabase/tests/confidentiality-v26.sql` : dirigeant, administrateur, membre, membre autorisé puis retiré, autre entreprise, anonyme. Le test échoue sans la migration.
- `tests/consolidation-v26.e2e.mjs` : dans un navigateur, toutes les réponses réseau reçues par un collaborateur sont enregistrées puis fouillées, avant, pendant et après l'accord du droit.
- `tests/rollback-journeys.e2e.mjs` : production avant migration, candidat, production, candidat. Dirigeant, membre simple, membre habilité puis retiré, autre entreprise.

## Limites

- **Colonnes futures.** Une colonne ajoutée à `estimates` ou `time_entries` doit recevoir un `grant select` explicite, sinon l'interface ne peut pas la lire. C'est voulu : l'oubli ferme au lieu d'ouvrir.
- **Repli de l'interface.** L'interface servie aujourd'hui (`80a2740`) lit le budget dans la même requête que la liste des chantiers. Sur la base migrée, un simple collaborateur y verrait une liste vide. Le repli se fait donc avec cette interface **adaptée sur une seule page**. Voir [le repli de l'interface](../operations/REPLI_INTERFACE_V26.md). Sans l'adaptation, l'écran est dégradé, mais aucun coût n'est envoyé.
- **Droits de production inchangés.** Les bases distantes gardent leurs règles actuelles jusqu'à l'application autorisée de la migration.
- **Prix de vente visibles.** Le prix vendu reste visible des membres, comme le devis lui-même. Restreindre aussi la vente serait une autre décision.
- **Bibliothèque.** Ses fiches portent des coûts : elle reste réservée aux dirigeants et administrateurs, sans exception nominative.
