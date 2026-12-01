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

L’affectation proposée est Luna pour Starter, Terra pour Business et Sol pour Pro, avec Astra comme option premium autorisée. En reprise d’une installation, vérifier les affectations OpenRouter existantes avant d’activer ces choix sur le trafic client.
