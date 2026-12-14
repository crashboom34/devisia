# Référence Git et continuité de la V1.3.7

## Contrôle direct du 14 décembre 2026

Le projet Vercel `devisia` est connecté au dépôt GitHub `crashboom34/devisia`. Le champ **Root Directory** est vide, donc la racine du dépôt est utilisée. La branche de production est `main`, l’attribution des domaines est active et **Ignored Build Step** indique **Automatic**. Aucun Deploy Hook configuré dans le projet. L’alias de production Vercel reste associé à `0a57103aaf78b16b63663fd80a89a0fcff998a96`. Aucun réglage modifié. **Gel indépendant non constaté.**

Pour geler la construction automatique avec accord du propriétaire, relever les valeurs précédentes puis sélectionner **Build and Deployment → Ignored Build Step → Don’t build anything**, enregistrer et relire le réglage après rechargement. Comparer les sources autorisées, les éventuelles surcharges `ignoreCommand`, les autres projets reliés et les déploiements en cours. Un build ignoré peut créer une entrée annulée. Si aucune tentative ne doit être créée, demander séparément la déconnexion Git de ce seul projet. Le retour à la configuration antérieure nécessite une décision explicite et un nouveau contrôle de la branche suivie. [Comportement du build ignoré](https://vercel.com/kb/guide/how-do-i-use-the-ignored-build-step-field-on-vercel) · [Règles Git par branche](https://vercel.com/docs/project-configuration/git-configuration).

Les simulations du 14 décembre retrouvent les deux arbres documentés ci-dessous. Le dépôt n’expose aucun webhook dans la liste GitHub et un seul workflow est actif, **Qualification Devizia**. Les installations d’applications GitHub sont distinctes des webhooks du dépôt. La branche principale est toujours sans protection GitHub. Les PR demeurent en brouillon. Les étapes 1 à 6 ci-dessous restent requises avant toute intégration.

État constaté le 13 décembre 2026. La production reste inchangée. Les vérifications Git sont locales ou en lecture seule. La protection de branche main n’était pas activée lors du contrôle.

| Référence | Commit | Arbre |
| --- | --- | --- |
| main, ancienne version | `0a57103aaf78b16b63663fd80a89a0fcff998a96` | à relire avant décision |
| [#34](https://github.com/crashboom34/devisia/pull/34), vers main | `f677b9f2b347f7a35dc8b9a17927d86e8348eb53` | `89a1acaed02bbe8091ab4940978cb11f224103db` |
| [#36](https://github.com/crashboom34/devisia/pull/36), vers la branche de #34 | `085bbd74a85c986c6ee833dc80c4c8614694d46d` | `2b8fecbff742412d532c9767c3766647da7da647` |

La [CI 49123970566](https://github.com/crashboom34/devisia/actions/runs/49123970566) est celle de #36. Le reçu de bascule et la lecture du trafic Cloudflare rattachent la V1.3.7 au Worker de production `40620e40-f405-4272-b5e4-f333e7e53789`. Le projet Vercel pointe encore sur une ancienne version. L’isolat servait la même V1.3.7 via `b4fe9769-969c-417b-bab0-cc6c4a65cac5` avant la qualification.

## Préparation des intégrations réservées au propriétaire

1. Relever à nouveau les deux PR, leurs bases et têtes, les approbations, les workflows, les protections, les déploiements, les hooks de l’application GitHub, les déclencheurs Workers Builds et les projets Pages. Comparer à ces trois commits. Arrêter en cas de divergence.
2. Exécuter `git merge-tree --write-tree <base> <tête>` sur chaque paire. Les simulations main → #34 et #34 → #36 ont rendu exactement les arbres cibles, sans conflit. Cette opération ne modifie aucune branche.
3. Vérifier le fichier `vercel.json` de **l’arbre résultant** de chaque intégration, la racine effective du projet Vercel et toutes les règles applicables. L’actuel main ne protège pas à lui seul une écriture. Les deux arbres simulés contiennent `git.deploymentEnabled.main = false`. Les branches des deux nouveaux candidats ont aussi une règle explicite dans leurs arbres. Une règle correspondante à true, un déploiement manuel ou un autre projet lié invalide cette preuve. Voir la [configuration Git de Vercel](https://vercel.com/docs/project-configuration/git-configuration).
4. Pour une garantie préalable indépendante du contenu de main, faire constater le verrouillage de la publication automatique du projet par le propriétaire dans Vercel. Si ce verrou ou la racine effective restent invérifiables, ne pas fusionner. Aucune intégration n’a été modifiée. Les contrôles Cloudflare n’ont trouvé aucun déclencheur Builds sur les deux Workers, ni projet Pages lié. Le workflow de qualification ne déploie pas.
5. Avec une autorisation explicite par fusion, intégrer #34 en conservant l’ascendance, sans suppression de sa branche. Vérifier l’arbre obtenu, l’absence de publication et le trafic. Retargeter #36 vers main après accord, recalculer la simulation et refaire la CI sur la nouvelle base. Même séquence pour #36. Ne jamais fusionner #36 dans sa branche intermédiaire pour contourner cette vérification. La V1.3.8 conserve sa décision de livraison séparée.
6. Si un déploiement inattendu apparaît, arrêter la séquence. Conserver les identifiants et solliciter le propriétaire avant toute action sur la production. Une mise à jour de la référence Git ne justifie aucune migration, republication ou reprise de la facturation.

## Sauvegarde et inventaire

Le paquet du 13 décembre à 17 h 04 précède la transaction de bascule. L’archive, ses six membres et la copie indépendante sur un deuxième disque physique ont été vérifiés par empreinte. Les charges sensibles sont chiffrées. Le conteneur ZIP contient aussi un reçu et une clé publique lisibles. Le test de restauration antérieur porte sur le profil à 61 versions. Les reçus de la transaction documentent le passage à 64. Aucun nouveau déchiffrement ni transfert n’a été effectué. Une copie sur un autre disque du même ordinateur ne prouve pas une récupération après perte du poste.

Le profil production à 64 versions reste intact. Le numéro de duplication de la qualification est distinct. Ne jamais le réparer dans ce chantier. Les reçus chiffrés, détails du compte et chemins de récupération restent hors du dépôt.

## Contrôle IA

Le rapprochement doit garder la réservation ancienne dans l’encours en l’absence de preuve concluante de non-envoi ou de consommation observée. Le défaut d’appel à `is_super_admin(uuid)` sur le schéma à signature sans argument a été identifié. Une correction additive et des essais synthétiques sont prévus dans le candidat. Aucune libération réelle, aucun changement de plafond et aucun appel fournisseur n’accompagnent cet inventaire.
