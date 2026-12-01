# FinOps IA — hypothèses, simulations et règles de décision

> État au 1er décembre 2026. Les simulations ne sont ni un relevé de production ni une prévision comptable. Seule la section « benchmark observé » contient des mesures issues de la qualification autorisée ; aucun secret, appel de production ou donnée Stripe n'est utilisé ici.

## Décision courte

- L'enveloppe initiale reste **30 USD par mois**, avec alertes à 15, 22,50, 27 et 30 USD.
- Un portefeuille de **100 entreprises en scénario central** consommerait environ **23,01 USD/mois**. Il tient dans l'enveloppe et dans une réserve de sécurité de 20 %.
- Le scénario prudent resterait sous 30 USD jusqu'à 1 000 entreprises simulées. Le scénario stress atteint **23,13 USD dès 10 entreprises**.
- Starter et Business restent économiquement confortables dans les hypothèses étudiées. Pro stress devient conditionnel même avec Sol limité ; Astra généralisé reste hors scénario de base.
- Le premier benchmark court donne **Sol 3/3 stricts**, contre 2/3 pour les autres, mais l'unique écart « sac/sacs » n'est pas une erreur métier et ne justifie pas une préférence systématique. Le complément soutient Luna par défaut et Sol seulement pour les ambiguïtés où sa précision apporte une valeur visible.

## 1. Sources de vérité et limites

### Prix commerciaux présents dans le dépôt

La façade tarifaire utilise [`PLAN_PRICES`](../../lib/tier-model.ts) et [`app/pricing/page.tsx`](../../app/pricing/page.tsx).

| Plan | Mensuel affiché | Annuel affiché | Équivalent mensuel annuel | Limite commerciale visible |
|---|---:|---:|---:|---|
| Starter | 9,99 € | 99 € | 8,25 € | 10 dossiers/mois |
| Business | 19,99 € | 199 € | 16,58 € | 30 dossiers/mois |
| Pro | 29,99 € | 299 € | 24,92 € | dossiers « sans limite annoncée » ; fair-use interne 400 |

À confirmer avant une décision comptable :

- les prix affichés ne précisent pas ici s'ils sont HT ou TTC ;
- les identifiants Stripe de la page sont des libellés applicatifs, pas une preuve de prix actif ;
- aucune vente, remise, TVA, impayé, remboursement ou commission réelle n'a été lue ;
- l'illimité Pro ne doit pas signifier IA premium sans plafond.

### Tarifs modèles vérifiés

Tarifs Standard officiels OpenAI par million de tokens, vérifiés le 1er décembre 2026 sur la [page de tarification OpenAI](https://developers.openai.com/api/docs/pricing) et les pages modèles. Ils correspondent aux valeurs ajoutées par [`20261201120000_ai_control_center.sql`](../../supabase/migrations/20261201120000_ai_control_center.sql).

| Modèle | Entrée | Entrée en cache | Sortie | Usage simulé |
|---|---:|---:|---:|---|
| [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) | 0,10 USD | 0,01 USD | 0,50 USD | Tâches simples de tous les plans |
| [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) | 1,00 USD | 0,05 USD | 5,00 USD | Aucun avantage systématique observé |
| [GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) | 2,00 USD | 0,10 USD | 10,00 USD | Dossiers ambigus et relecture détaillée |
| [GPT-6.2 Astra](https://developers.openai.com/api/docs/models/gpt-6.2-astra) | 8,00 USD | 0,40 USD | 40,00 USD | Évaluation ciblée seulement |

La simulation n'applique ni cache, ni Batch/Flex, ni traitement régional, ni Fast/Ultrafast. Elle suppose les tarifs directs officiels et **0 % de majoration intermédiaire**. Toute utilisation via un autre fournisseur doit être comparée à sa grille et à sa facture.

Les modèles du nouveau registre sont initialement inactifs et de disponibilité inconnue. Leur présence dans une migration ne prouve pas qu'ils sont actuellement appelables.

## 2. Benchmark observé initial

Série reçue après qualification réelle : 3 cas courts par modèle, 12/12 réponses HTTP et schémas valides. Le contrôle strict donne Sol 3/3 et Luna, Terra, Astra 2/3. Leur seul écart est le pluriel « sacs » au lieu de « sac » ; aucune erreur métier n'a été relevée. Les prix ci-dessous sont recalculés à partir des tokens observés et des tarifs officiels.

| Modèle | Strict | Entrée / sortie observées | Coût total observé | Latence moyenne | Lecture prudente |
|---|---:|---:|---:|---:|---|
| Luna | 2/3 | 512 / 194 | 0,0001482 USD | 2 244 ms | Très économique ; écart grammatical mineur |
| Terra | 2/3 | 512 / 175 | 0,001387 USD | 2 086 ms | 9,4× Luna sans gain strict sur cette série |
| Sol | 3/3 | 569 / 106 | 0,002198 USD | 1 702 ms | Seul 3/3 stricts ; écart concurrent non métier, donc preuve insuffisante pour un choix systématique |
| Astra | 2/3 | 569 / 136 | 0,009992 USD | 3 016 ms | 4,5× Sol sans gain strict observé |

Le complément synthétique couvre classification, affinage, brouillon et contrôle. Les quatre modèles ont correctement conservé les quantités 12/9 m², classé le lot, posé deux questions et relevé doublon, fourniture et TVA.

| Modèle | Coût observé des 4 tâches | Résultat distinctif |
|---|---:|---|
| Luna | 0,0002504 USD | Réponses correctes ; mention précise du sol fini |
| Terra | 0,002124 USD | Correct, sans référence altimétrique dans les questions |
| Sol | 0,004814 USD | Plus précis sur écoulement, pente et étanchéité |
| Astra | 0,019176 USD | Plus précis que Terra, sans supériorité systématique sur Sol |

Source brute : [`AI-MESURES-V1-1.json`](./AI-MESURES-V1-1.json), corpus exclusivement synthétique. Le complément prouve l'intérêt économique de Luna sur les tâches simples et un intérêt qualitatif ciblé de Sol sur l'ambiguïté. Il ne mesure pas un vrai devis long, l'acceptation utilisateur ou un contrôle autonome branché dans le produit. Astra reste reporté hors essai ciblé.

## 3. Formules utilisées

L'unité comptable applicative est le microdollar : 1 USD = 1 000 000 microdollars.

```text
coût_appel_USD =
  tokens_entrée_non_cachés × prix_entrée / 1 000 000
  + tokens_entrée_cachés × prix_cache / 1 000 000
  + tokens_sortie × prix_sortie / 1 000 000

revenu_mensuel_équivalent_EUR =
  part_mensuelle × prix_mensuel
  + part_annuelle × prix_annuel / 12

contribution_EUR =
  revenu_mensuel_équivalent
  - frais_de_paiement_estimés
  - coût_IA_USD / taux_USD_par_EUR
```

Hypothèses communes :

- conversion de travail : **1 EUR = 1,10 USD** ;
- frais de paiement hypothétiques : **2,9 % + 0,30 € par transaction** ;
- un paiement annuel porte les frais une fois par an, puis ils sont divisés par 12 ;
- aucun coût de cache n'est déduit ;
- le surplus retries/fallbacks est ajouté selon le scénario ;
- la contribution n'inclut ni hébergement, base de données, stockage, email, observabilité, support, développement, acquisition, fiscalité, TVA, impayés ou crédits fournisseur. **Ce n'est pas un bénéfice net.**

### Garde-fous V1 conservés

- Réserver le coût maximal avant envoi. Une panne après envoi, une temporisation ou une réponse sans usage laisse la réservation en état ambigu et arrête le secours.
- Ne libérer ou finaliser une réservation expirée qu'après rapprochement opérateur avec une référence de preuve. Sans preuve, la conserver.
- Calculer le coût avec les entrées non cachées, les lectures de cache et les sorties. Les tokens de raisonnement sont déjà compris dans la sortie facturée mais restent visibles séparément pour le diagnostic.
- Additionner les tentatives et étapes partageant la même demande logique pour appliquer un plafond par demande.
- Ne pas sommer les anciens journaux opérationnels et les nouveaux événements sans identifiant commun : un même appel peut être présent dans les deux.
- Distinguer coût calculé, dépense facturée et crédit promotionnel. Seul un relevé fournisseur atteste la facture ; un crédit n'est retenu qu'après preuve et ne réduit pas durablement le coût unitaire.

## 4. Hypothèses d'usage par fonctionnalité

Seuls les parcours réellement raccordés sont chiffrés : `classification`, `quote_review` et `quote_generation`. Les autres fonctionnalités enregistrées dans le catalogue ne sont pas valorisées tant qu'un point d'entrée réel et une taille d'appel ne sont pas prouvés.

| Fonction | Hypothèse par appel | Luna | Terra | Sol | Astra |
|---|---:|---:|---:|---:|---:|
| Classification | 1 000 entrée + 300 sortie | 0,00025 $ | 0,00250 $ | 0,00500 $ | 0,02000 $ |
| Questions/revue | 2 500 entrée + 600 sortie | 0,00055 $ | 0,00550 $ | 0,01100 $ | 0,04400 $ |
| Génération/régénération | 6 000 entrée + 2 000 sortie | 0,00160 $ | 0,01600 $ | 0,03200 $ | 0,12800 $ |

Ces volumes sont des **hypothèses de dimensionnement**, pas des mesures. Un dossier consomme une classification, une revue et une génération. Une régénération ajoute seulement une génération.

Le scénario principal suit désormais la preuve disponible : classification toujours sur Luna ; affinage/revue et génération sur Luna pour les cas simples, avec Sol pour une part de dossiers ambigus. Terra et Astra ne sont pas inclus dans le coût principal faute de supériorité systématique observée.

| Scénario | Starter | Business | Pro | Surplus retries/fallbacks | Part Sol des revues/générations |
|---|---|---|---|---:|---:|
| Prudent | 3 dossiers, 5 % régénérés | 10 dossiers, 10 % régénérés | 30 dossiers, 15 % régénérés | 5 % | 0 % |
| Central | 8 dossiers, 10 % régénérés | 22 dossiers, 15 % régénérés | 80 dossiers, 20 % régénérés | 10 % | 10 % |
| Stress | 10 dossiers, 25 % régénérés | 30 dossiers, 30 % régénérés | 200 dossiers, 50 % régénérés | 25 % | 30 % |

| Scénario / plan | Requêtes | Tokens entrée | Tokens sortie |
|---|---:|---:|---:|
| Prudent Starter / Business / Pro | 9,2 / 31 / 94,5 | 29 400 / 101 000 / 312 000 | 9 000 / 31 000 / 96 000 |
| Central Starter / Business / Pro | 24,8 / 69,3 / 256 | 80 800 / 228 800 / 856 000 | 24 800 / 70 400 / 264 000 |
| Stress Starter / Business / Pro | 32,5 / 99 / 700 | 110 000 / 339 000 / 2 500 000 | 34 000 / 105 000 / 780 000 |

Les fractions de requête représentent une moyenne de portefeuille.

## 5. Hypothèses d'abonnements

| Scénario | Mix Starter / Business / Pro | Part annuelle | Revenu mensuel moyen/entreprise |
|---|---:|---:|---:|
| Prudent | 60 % / 30 % / 10 % | 70 % | 13,19 € |
| Central | 35 % / 45 % / 20 % | 50 % | 16,91 € |
| Stress | 20 % / 40 % / 40 % | 30 % | 20,87 € |

Le scénario stress combine volontairement plus de Pro, moins d'annuel et beaucoup plus d'IA. Ce n'est pas une projection commerciale.

## 6. Simulation à 10, 100, 500 et 1 000 entreprises

La « contribution » retranche seulement les frais de paiement supposés et l'IA convertie à 1 EUR = 1,10 USD.

### Scénario prudent

| Entreprises | Revenu EUR/mois | Paiement EUR | IA USD | Contribution EUR | Taux |
|---:|---:|---:|---:|---:|---:|
| 10 | 131,89 | 4,90 | 0,21 | 126,80 | 96,1 % |
| 100 | 1 318,87 | 49,00 | 2,11 | 1 267,95 | 96,1 % |
| 500 | 6 594,33 | 244,99 | 10,53 | 6 339,77 | 96,1 % |
| 1 000 | 13 188,67 | 489,97 | 21,07 | 12 679,54 | 96,1 % |

### Scénario central

| Entreprises | Revenu EUR/mois | Paiement EUR | IA USD | Contribution EUR | Taux |
|---:|---:|---:|---:|---:|---:|
| 10 | 169,12 | 6,53 | 2,30 | 160,50 | 94,9 % |
| 100 | 1 691,17 | 65,29 | 23,01 | 1 604,96 | 94,9 % |
| 500 | 8 455,83 | 326,47 | 115,04 | 8 024,79 | 94,9 % |
| 1 000 | 16 911,67 | 652,94 | 230,07 | 16 049,57 | 94,9 % |

### Scénario stress

| Entreprises | Revenu EUR/mois | Paiement EUR | IA USD | Contribution EUR | Taux |
|---:|---:|---:|---:|---:|---:|
| 10 | 208,68 | 8,23 | 23,13 | 179,43 | 86,0 % |
| 100 | 2 086,80 | 82,27 | 231,29 | 1 794,27 | 86,0 % |
| 500 | 10 434,00 | 411,34 | 1 156,45 | 8 971,34 | 86,0 % |
| 1 000 | 20 868,00 | 822,67 | 2 312,90 | 17 942,69 | 86,0 % |

Le scénario stress reste une simulation favorable au routage : il suppose encore 70 % de tâches simples sur Luna. Pro stress, pris seul, laisse environ **22,88 €** avant les autres charges, mais l'IA absorbe près de 16 % du revenu équivalent. Il reste donc en pilote conditionnel.

## 7. Lecture par plan

| Plan | Prudent : IA USD / contribution EUR | Central | Stress | Décision proposée |
|---|---:|---:|---:|---|
| Starter | 0,008 / 8,40 | 0,061 / 8,64 | 0,217 / 8,78 | Luna recommandé ; Sol non nécessaire sur les cas simples |
| Business | 0,027 / 16,96 | 0,174 / 17,44 | 0,670 / 17,59 | Luna par défaut ; Sol conditionnel si ambiguïté prouvée |
| Pro | 0,083 / 25,49 | 0,652 / 25,90 | 5,004 / 22,88 | Luna simple, Sol détaillé ; stress en pilote conditionnel |

Règles provisoires :

- **Starter** : Luna automatique/économique. Pas de modèle premium manuel. Le plafond de 10 dossiers borne déjà le risque.
- **Business** : Luna par défaut pour classification, affinage et brouillon simples. Sol seulement si le dossier est ambigu ou si une relecture détaillée est demandée. Terra n'a pas montré de supériorité systématique.
- **Pro** : même base Luna, avec accès conditionnel à Sol. Astra reste reporté jusqu'à un gain mesuré sur un corpus plus exigeant.
- **Régénération** : compter chaque régénération comme une nouvelle génération. Alerter lorsque le ratio régénérations/générations dépasse 20 %.

| Offre × fonction | Starter | Business | Pro |
|---|---|---|---|
| Classification simple | Luna — recommander | Luna — recommander | Luna — recommander |
| Questions d'affinage simples | Luna — recommander | Luna — recommander | Luna — recommander |
| Brouillon/génération simple | Luna — recommander | Luna — recommander | Luna — recommander |
| Dossier ambigu / relecture détaillée | Reporter ou contrôle humain | Sol conditionnel | Sol conditionnel |
| Contrôle autonome du devis | Reporter : parcours non branché | Reporter | Reporter |
| Terra / Astra | Reporter sans gain mesuré | Reporter sans gain mesuré | Essai ciblé seulement |

## 8. Enveloppe initiale de 30 USD

| Scénario | Coût IA moyen/entreprise | Capacité théorique | Capacité avec réserve de 20 % |
|---|---:|---:|---:|
| Prudent | 0,021 USD | 1 424 entreprises | 1 139 entreprises |
| Central | 0,230 USD | 130 entreprises | 104 entreprises |
| Stress | 2,313 USD | 12 entreprises | 10 entreprises |

Décision de pilote : garder le hard stop à 30 USD. Le portefeuille central de 100 entreprises tient théoriquement avec 20 % de réserve, mais ce chiffre n'autorise pas un lancement à 100 : augmenter par paliers, rapprocher les réservations ambiguës et contrôler la part réellement routée vers Sol.

## 9. Sensibilités

| Scénario à 1 000 entreprises | 1 EUR = 1,00 USD | 1 EUR = 1,10 USD | 1 EUR = 1,20 USD |
|---|---:|---:|---:|
| Central — contribution EUR | 16 028,66 | 16 049,57 | 16 067,00 |
| Stress — contribution EUR | 17 732,43 | 17 942,69 | 18 117,91 |

- Chaque point de commission variable supplémentaire retire environ 1 % du revenu affiché.
- Fast, traitement régional et long contexte peuvent augmenter les tarifs. Batch/Flex et cache peuvent les réduire, mais ne sont pas comptés avant preuve de compatibilité.
- Une tentative de secours peut doubler une partie du coût. Le budget additionne toutes les tentatives d'une même demande logique.
- Les sorties coûtent davantage que les entrées. Limiter les sorties inutiles est prioritaire.
- Les crédits promotionnels ne sont comptés qu'après preuve dans le compte fournisseur.

## 10. Règles « recommander » ou « reporter »

### Recommander

Les seuils ci-dessous sont des **repères proposés pour une montée en charge**, pas des exigences déjà autorisées, ni des garanties contractuelles. Ils devront être validés par le responsable produit et révisés avec les mesures réelles.

Recommander une montée en charge seulement si toutes les conditions sont réunies :

- tarif vérifié, modèle disponible et plafonds configurés ;
- coût IA observé inférieur ou égal à 10 % du revenu mensuel équivalent du plan ;
- au moins 30 appels comparables, sans double comptage ;
- succès technique d'au moins 95 % et aucune anomalie métier critique ;
- valeur BTP vérifiable : moins de ressaisie, devis plus complet ou temps gagné, sans fabriquer de prix ni de coûts.

### Pilote conditionnel

Maintenir en pilote si le coût IA représente 10 à 20 % du revenu, si l'échantillon est inférieur à 30 appels ou si la qualité métier reste à confirmer. **Pro central reste sous 3 % de coût IA simulé** avec le routage Luna/Sol révisé ; c'est Pro stress, à près de 16 %, qui se trouve dans cette zone conditionnelle.

### Reporter

Reporter si l'une de ces conditions apparaît :

- coût IA supérieur à 20 % du revenu du plan ;
- enveloppe globale consommée à 75 % sans rapprochement complet ;
- tarif, change ou commission non vérifié ;
- réservations expirées sans preuve ;
- retries/fallbacks supérieurs à 10 % ;
- régénérations supérieures à 20 % sans explication ;
- échec de structure, prix BTP inventés ou corrections humaines fréquentes ;
- modèle premium sans amélioration mesurée face au modèle moins cher.

## 11. Mesures à remplacer après le pilote

Le tableau administrateur doit fournir par fonctionnalité, plan et modèle : appels, succès, erreurs, délais, fallbacks, tokens, coût calculé, réservations, dépense fournisseur rapprochée, dossiers, régénérations, coût médian et p95, taux de devis conservés et corrections humaines.

Le champ `actual_cost_usd_micros` est un rapprochement calculé à partir de l'usage. Seule une facture ou un relevé fournisseur atteste la dépense facturée. Les anciens journaux opérationnels et les nouveaux événements peuvent décrire le même appel : ne jamais les sommer sans identifiant de demande commun.
