# Registre des modèles

Les fiches publiques ci-dessous ont été vérifiées le 1er décembre 2026. Pour chaque projet, la découverte via `GET /v1/models` et l’activation administrative sont deux opérations distinctes. Les résultats d’un compte Codex ou d’un autre projet ne prouvent aucun accès Devizia. [API de liste des modèles](https://developers.openai.com/api/reference/resources/models/methods/list)

| Identifiant OpenAI | Entrée | Entrée en cache | Sortie | Effort minimal possible | Fiche |
| --- | ---: | ---: | ---: | --- | --- |
| gpt-6-luna | 0,10 | 0,01 | 0,50 | none | [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) |
| gpt-6.1-terra | 1 | 0,05 | 5 | none | [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) |
| gpt-6.2-sol | 2 | 0,10 | 10 | low | [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) |
| gpt-6.2-astra | 8 | 0,40 | 40 | low | [Astra](https://developers.openai.com/api/docs/models/gpt-6.2-astra) |

Montants en USD par million de tokens, texte et contexte court en traitement Standard. Les quatre fiches donnent 1 050 000 tokens de contexte et jusqu’à 128 000 en sortie. Leur compatibilité déclarée inclut le texte, l’image en entrée, les outils et les sorties structurées. Les requêtes réelles de devis sont textuelles. Le niveau d’effort est limité conjointement par le plan, la route et les capacités du modèle. La grille de prix distingue aussi écriture en cache, contextes longs, région et niveau de service. [Tarifs et variantes](https://developers.openai.com/api/docs/pricing)

La migration SQL porte la version initiale des métadonnées. Une découverte ultérieure peut introduire un identifiant sans fournisseur de prix vérifié. Avant de le router, relever l’identifiant exact, la date et la source du tarif, les limites, le statut de publication et les capacités sur sa fiche. Tester le schéma avec un cas fictif. L’accès au catalogue peut évoluer indépendamment des conditions commerciales.

Les affectations initiales de la migration et les décisions commerciales après mesure sont distinctes. Les résultats V1.1 conduisent à recommander Luna pour les tâches simples de Starter, Business et Pro, et Sol pour les dossiers ambigus de Business ou Pro après activation de leurs droits. Terra et Astra restent des options de test. Vérifier les règles et les affectations existantes avant toute activation client. [Recommandations par offre et fonction](AI-FINOPS.md)

## Accès vérifié sur la clé de qualification

Le 1er décembre 2026, `GET https://api.openai.com/v1/models` a renvoyé HTTP 200 et 103 identifiants. Les quatre identifiants du tableau ci-dessus figuraient exactement dans cette liste. Chacun a aussi produit sept Responses structurées sur texte synthétique avec le SDK épinglé, le niveau de service Standard et `store: false`. Luna a également répondu à l’appel minimal. Pour les autres modèles du catalogue, seule la lecture de leur identifiant a été vérifiée.

Les fiches officielles et la [grille de prix](https://developers.openai.com/api/docs/pricing) concordaient avec les quatre prix Standard courts du registre lors de cette qualification. Les limites de contexte, l’image et les outils sont documentés par le fournisseur. Les essais ont uniquement exercé le texte et les sorties structurées.

Deux lectures de liste et une lecture de la fiche Luna ont réussi. L’identifiant du projet renvoyé en en-tête lors de la seconde liste a été conservé dans le reçu opérateur privé `project-list-identity-private.json`. Le fichier local contenait la seule clé, sans identifiant de projet ou d’organisation indépendant à comparer. L’identité commerciale du projet Devizia et son crédit restent à rapprocher dans la console du propriétaire. La liste intégrale reçue est conservée dans le reçu opérateur privé. Les quatre identifiants qualifiés et les mesures figurent dans [le relevé](AI-MESURES-V1-1.json).
