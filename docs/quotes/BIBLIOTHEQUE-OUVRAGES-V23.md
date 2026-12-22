# Bibliothèque personnelle d'ouvrages — V2.3

Priorité 3 de la feuille de route (AGENTS.md) : constituer une bibliothèque d'ouvrages propre à chaque entreprise et la réutiliser dans les devis. Aucun appel à un modèle d'IA. Calculs déterministes, coûts prévisionnels seulement : rien n'est lu ni écrit dans les coûts réels.

## Modèle

Un ouvrage appartient à une entreprise. Il décrit une unité vendue.

| Champ | Règle |
| --- | --- |
| Nom | 1 à 160 caractères. Unique parmi les ouvrages actifs de l'entreprise, sans tenir compte de la casse. |
| Description | 2 000 caractères au plus. |
| Unité | 1 à 20 caractères. |
| Prix de vente HT par unité | Positif ou nul. |
| TVA | 0, 2,1, 5,5, 10 ou 20 %. |
| Coût matériaux par unité | Facultatif. **Vide signifie inconnu, jamais zéro.** |
| Temps de pose par unité (minutes) | Facultatif. Zéro est une valeur connue. |
| Coût horaire (€/h) | Facultatif. |
| Source et date du prix | Facultatives. La date ne peut pas être future. |
| Version | Incrémentée à chaque enregistrement. Une modification doit présenter la version lue, sinon elle est refusée (`40001`). |

Les ouvrages archivés sortent de la liste. Un nouvel ouvrage peut alors reprendre leur nom. Une entreprise peut avoir au plus 1 000 ouvrages actifs (`54000`).

## Calculs

- **Main-d'œuvre par unité** = minutes ÷ 60 × coût horaire, arrondie au centime.
- **Coût par unité** = matériaux + main-d'œuvre, calculé seulement si les trois composants sont connus.
- **Taux de marque** = marge ÷ prix de vente.
- **Taux de marge** = marge ÷ coût.
- **Coûts incomplets** : aucun coût, aucune marge, aucun taux n'est affiché. L'ouvrage porte la mention « Coûts incomplets ».

## Usage dans un devis

Dans un devis brouillon en mode modification, réservé aux administrateurs dont l'entreprise a accès à la bibliothèque, chaque catégorie propose deux actions.

- **« Ajouter un ouvrage dans {catégorie} »**
  - Fonctionnement : recherche sans accents, choix de l'ouvrage et de la quantité, aperçu du montant HT.
  - La ligne insérée est une **copie** : modifier ou archiver l'ouvrage ensuite ne change aucun devis.
  - Si l'ouvrage est complet, la ligne reçoit `materials_cost` et `labor_cost`, soit quantité × coût unitaire. Le déclencheur existant en tire les coûts prévus du devis.
  - Si l'ouvrage est incomplet, la ligne est insérée sans coût interne. Elle apparaît ensuite comme un coût manquant, sans fausse marge.
  - Le devis n'est enregistré qu'avec le bouton « Enregistrer » habituel, après relecture.
- **« Enregistrer une ligne comme ouvrage »**
  - On choisit une ligne de la catégorie, et le formulaire est prérempli : nom, description, unité, prix, TVA, matériaux ramenés à l'unité.
  - La main-d'œuvre de la ligne est rappelée à titre indicatif. Elle doit être décrite en temps et en coût horaire.
  - Le devis n'est pas modifié.

La page `/dashboard/bibliotheque` liste, recherche, crée, modifie et archive les ouvrages. Elle est utilisable sur mobile.

## Sécurité et isolation

- **Table** `private.quote_assemblies` : RLS activée, tous les privilèges retirés. Aucun accès direct depuis l'API.
- **RPC** `list_quote_assemblies`, `save_quote_assembly` et `archive_quote_assembly` :
  - en `security definer` avec `search_path` vide ;
  - exécutables par `authenticated` seulement ;
  - chacune appelle `private.require_quote_library`, qui exige une session, le rôle administrateur de l'entreprise (`is_org_admin`) et le droit commercial `library_assemblies`. Sinon : `42501`.
- **Concurrence** : un verrou consultatif par entreprise sérialise les créations, ce qui garantit le plafond.
- **Coûts internes** : ils ne sortent que vers les administrateurs. L'export client ne lit que les montants de vente des lignes.

## Accès commercial

La migration rend `library_assemblies` disponible et modifiable dans le catalogue, mais en mode `closed`. **Aucune entreprise n'y a accès après la migration.** L'ouverture passe par les RPC commerciales auditées existantes, sur décision du propriétaire.

## Compatibilité et livraison

- **Migration** : `20261221130000_library_assemblies.sql`, additive. Le profil `candidate_library_assemblies_v2_3` compte 72 versions : les 71 de production, plus celle-ci. Elle est indépendante de la V2.2, qui porte le même numéro d'ordre de profil. Si les lots V2.2 à V2.6 partent ensemble, le profil est `candidate_consolidation_v2_6` ([rapport](../operations/CONSOLIDATION_V21_V26.md)).
- **Sans la migration** : l'interface ne montre rien. Le droit est absent, donc les boutons sont masqués et la page annonce « Bibliothèque non disponible ».
- **Accords requis** : application de la migration sur l'isolat puis en production, et ouverture commerciale par entreprise.

## Vérifications

- **Base PGlite** (`tests/quote-assemblies-db.test.ts`), 6 cas :
  - catalogue ouvert mais fermé ;
  - refus sans droit ;
  - cycle complet avec version et nom en double ;
  - validations ;
  - isolation entre entreprises, membre non administrateur, rôle anonyme et accès direct à la table ;
  - plafond de 1 000.
- **Unitaires** (`tests/quote-assemblies.test.ts`), 33 cas :
  - lecture stricte des réponses ;
  - calculs de coût et de marge ;
  - insertion complète ou incomplète ;
  - préremplissage depuis une ligne ;
  - appels RPC et messages d'erreur.
- **Garde des migrations** (`tests/backup/test_migration_guard.py`) : profil à 72 versions.
- **Navigateur** (`tests/quote-assemblies.e2e.mjs`, API simulée) :
  - insertion dans un devis et enregistrement avec coûts internes et totaux ;
  - ligne enregistrée comme ouvrage ;
  - page mobile à 390 px avec doublon refusé, modification versionnée et archivage ;
  - masquage sans droit.

## Hors périmètre V2.3

- Ouvrages composés de plusieurs fournitures.
- Frais annexes.
- Mise à jour d'un prix par lot.
- Partage entre entreprises.
- Suggestion d'ouvrages par l'IA.
- Lien vers le coût horaire de l'équipe.
- Accès à la page depuis la navigation principale : il sera ajouté à l'ouverture commerciale.
