# Repli de l'interface sur la base V2.6

Daté du 22 décembre 2026. Testé en local. **Rien n'est déployé.**

## Le problème

L'interface servie aujourd'hui (`80a2740`) demande la liste des chantiers et leur budget dans une seule requête. Depuis la migration `20261222100000`, le budget est confidentiel : la base refuse les lignes entières à un simple collaborateur. Il verrait « Aucun chantier ».

Cela concerne deux moments :

1. un retour à l'ancienne interface après publication du candidat ;
2. **le délai entre l'application des migrations et la publication du candidat**, puisque la base passe avant l'interface.

## La correction

Une seule page de l'ancienne interface change : `app/dashboard/jobs/page.tsx`. Le correctif est `scripts/release/rollback/80a2740-jobs-list.patch`.

| Personne | Ancienne interface adaptée, base migrée |
| --- | --- |
| Dirigeant, administrateur | Liste et marges, comme aujourd'hui |
| Collaborateur habilité | Liste et marges |
| Collaborateur simple | Liste, client, prix vendu. Ni budget ni marge. |
| Autre entreprise, non connecté | Rien |

La page demande d'abord la liste sans budget. Si la base n'est pas encore migrée, cette fonction n'existe pas, et la page reprend l'ancienne requête. Elle fonctionne donc **avant et après** la migration.

## Pourquoi ne pas corriger dans la base

PostgreSQL protège des lignes ou des colonnes, pas une colonne selon la ligne. Les solutions étudiées :

| Solution | Résultat |
| --- | --- |
| Rouvrir les lignes de `jobs` aux membres | Refusée : le budget redevient lisible |
| Interdire la colonne du budget | Refusée : l'ancienne interface tombe en erreur, dirigeants compris |
| Champ calculé du même nom | Impossible : il exige le droit de lire toutes les colonnes |
| Déplacer le budget dans une table privée | Possible, mais il faut déplacer un montant financier réel et modifier quatre fonctions comptables. Risque disproportionné pour un écran. |

## Emploi

1. **Avant les migrations**, préparer et construire l'interface adaptée :

   ```sh
   git worktree add --detach <dossier> 80a2740
   git -C <dossier> apply <dépôt>/scripts/release/rollback/80a2740-jobs-list.patch
   ```

2. La publier avant les migrations, avec accord. C'est elle, et non la version actuelle, qui sert de point de retour.
3. Appliquer les migrations, puis publier le candidat.
4. En cas de retour : republier l'interface adaptée. **Ne pas défaire la base.**

Sur l'isolat, le Worker de qualification suit la même règle.

**Si quelqu'un rétablit par erreur la version `80a2740` d'origine :** les simples membres voient une liste vide, les dirigeants travaillent normalement et aucun coût ne sort. Publier l'interface adaptée suffit.

## Preuve

`tests/rollback-journeys.e2e.mjs`, avec `ROLLBACK_WORKSPACE_DB`, joue quatre étapes dans un navigateur sur PostgreSQL 17 : interface servie avant migration, candidat, interface précédente, candidat. Il contrôle projets, devis, documents acceptés, bibliothèque, import, chantiers et rentabilité, ainsi que toutes les réponses réseau reçues par un simple membre. Un devis accepté avant la migration garde la même empreinte à la fin.

Chaque étape repart d'un cache de développement Next vide. Un cache laissé par un serveur arrêté brutalement peut faire tomber le suivant avec `require is not defined`. Ce défaut touche le seul serveur de développement du test, pas une interface construite.

## Limite

Le détail d'un chantier reste réservé aux personnes habilitées, comme aujourd'hui. Un simple membre qui l'ouvre lit un message de refus.
