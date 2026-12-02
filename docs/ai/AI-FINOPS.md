# FinOps IA — politique commerciale Luna / Terra / Sol

> État au 2 décembre 2026. Cette étude applique la décision du propriétaire : Starter utilise Luna, Business utilise Terra au minimum et Pro utilise Sol exclusivement. Les simulations sont des hypothèses de dimensionnement, pas un relevé de production ni une prévision comptable. Les mesures réelles antérieures sont conservées sans nouvel appel fournisseur.

## Décision courte

- L'enveloppe applicative initiale reste **30 USD par mois**, avec alertes à 15, 22,50, 27 et 30 USD. C'est un plafond interne partagé, pas une limite de facture OpenAI.
- Avec la nouvelle différenciation commerciale, le coût moyen simulé par entreprise passe à **0,240 USD** en prudent, **1,139 USD** en central et **5,471 USD** en intensif.
- Une enveloppe de 30 USD et une réserve de 20 % couvrent environ **100 entreprises prudentes, 21 centrales ou 4 intensives** selon les mix définis ci-dessous.
- Starter reste très peu exposé. Business reste confortable avec Terra. Pro central représente **4,352 USD** d'IA par entreprise et environ **14,4 %** du revenu mensuel équivalent avant les autres coûts.
- Pour un auteur Pro à 400 versions mensuelles, 267 dossiers et 133 régénérations coûtent **17,072 USD** aux volumes de tokens retenus. Traiter intégralement 400 dossiers plus 200 régénérations demanderait 25,60 USD et 600 places.
- Le pilotage Pro exige un plafond par plan et par entreprise, des alertes de régénération et un rapprochement fréquent. Ces protections gardent Sol et ne changent ni le tarif ni la promesse commerciale.

## 1. Sources de vérité et limites

### Prix commerciaux présents dans le dépôt

La façade tarifaire utilise [`PLAN_PRICES`](../../lib/tier-model.ts) et [`app/pricing/page.tsx`](../../app/pricing/page.tsx).

| Plan | Mensuel affiché | Annuel affiché | Équivalent mensuel annuel | Limite visible ou interne |
|---|---:|---:|---:|---|
| Starter | 9,99 € | 99 € | 8,25 € | 10 dossiers/mois |
| Business | 19,99 € | 199 € | 16,58 € | 30 dossiers/mois |
| Pro | 29,99 € | 299 € | 24,92 € | « sans limite » affiché, fair-use interne 400 |

Les prix actifs Stripe, remises, impayés, remboursements et commissions réellement encaissées n'ont pas été lus. Le dépôt ne suffit pas à déterminer si les prix affichés sont HT ou TTC. Aucun produit, tarif ou abonnement réel n'est modifié par cette analyse.

### Politique commerciale calculée

| Plan | Modèle de base | Modèles admis par la décision | Secours automatique initial |
|---|---|---|---|
| Starter | `gpt-6-luna` | Luna | aucun |
| Business | `gpt-6.1-terra` | Terra, puis Sol seulement si le Super Administrateur l'autorise | aucun dans la configuration initiale |
| Pro | `gpt-6.2-sol` | Sol exclusivement | aucun |

Astra reste hors abonnements commerciaux. Les fonctionnalités futures non raccordées ne sont pas chiffrées.

### Tarifs de calcul

Tarifs Standard par million de tokens, vérifiés le 1er décembre 2026 et enregistrés dans le registre qualifié.

| Modèle | Entrée | Entrée en cache | Sortie |
|---|---:|---:|---:|
| Luna | 0,10 USD | 0,01 USD | 0,50 USD |
| Terra | 1,00 USD | 0,05 USD | 5,00 USD |
| Sol | 2,00 USD | 0,10 USD | 10,00 USD |
| Astra, hors plans | 8,00 USD | 0,40 USD | 40,00 USD |

La simulation n'applique ni cache, ni Batch/Flex, ni traitement régional, ni niveau de service accéléré. Un changement de tarif ou de service impose un nouveau calcul avant activation.

## 2. Mesures réelles historiques conservées

Le benchmark court a produit 12 réponses structurées valides. Sol a obtenu 3/3 cas entièrement exacts ; Luna, Terra et Astra 2/3. Le seul écart des trois autres était le pluriel « sacs », sans perte de quantité ni d'unité métier.

| Modèle | Entrée / sortie observées | Coût calculé des 3 cas | Latence moyenne |
|---|---:|---:|---:|
| Luna | 512 / 194 | 0,0001482 USD | 2 244 ms |
| Terra | 512 / 175 | 0,001387 USD | 2 086 ms |
| Sol | 569 / 106 | 0,002198 USD | 1 702 ms |
| Astra | 569 / 136 | 0,009992 USD | 3 016 ms |

Les quatre sondes supplémentaires par modèle ont conservé les faits demandés. Leurs coûts calculés étaient de 0,0002504 USD pour Luna, 0,002124 USD pour Terra, 0,004814 USD pour Sol et 0,019176 USD pour Astra. Sol détaillait davantage la pente, les raccords et l'étanchéité. Cette différence ne transforme pas le benchmark en garantie sur un devis long.

Source brute : [`AI-MESURES-V1-1.json`](./AI-MESURES-V1-1.json). Les 31 appels Responses historiques ont coûté **0,0459489 USD estimé**. Aucun nouvel appel n'est nécessaire pour les calculs de cette version.

## 3. Formules et hypothèses comptables

```text
coût_appel_USD =
  tokens_entrée_non_cachés × prix_entrée / 1 000 000
  + tokens_entrée_cachés × prix_cache / 1 000 000
  + tokens_sortie × prix_sortie / 1 000 000

revenu_mensuel_équivalent_EUR =
  part_mensuelle × prix_mensuel
  + part_annuelle × prix_annuel / 12

contribution_commerciale_EUR =
  revenu_mensuel_équivalent
  - frais_de_paiement_estimés
  - coût_IA_USD / 1,10
```

Hypothèses communes :

- conversion de travail **1 EUR = 1,10 USD** ;
- frais de paiement hypothétiques **2,9 % + 0,30 € par transaction** ;
- un paiement annuel porte les frais fixes une fois, puis ils sont divisés par 12 ;
- aucune économie de cache ;
- zéro retry et zéro fallback dans le scénario de base ; toute nouvelle tentative est comptée en plus ;
- une entreprise représente un utilisateur IA actif portant le volume décrit. Deux utilisateurs avec le même volume doublent le coût de l'entreprise ;
- les tokens de raisonnement sont compris dans les tokens de sortie facturés ;
- les coûts IA sont convertis en euros uniquement pour calculer la contribution.

La contribution calculée est une **contribution commerciale brute après paiement et IA**. Elle ne retranche pas hébergement, base, stockage, email, observabilité, support, développement, acquisition, fiscalité, impayés ou coûts de personnel. Le bénéfice net reste inconnu.

### TVA

Le calcul principal traite les prix affichés comme revenu disponible avant reversement de TVA, faute de qualification HT/TTC. Si ces prix sont TTC avec 20 % de TVA intégralement à reverser, le revenu économique doit être divisé par 1,20. Pour 100 entreprises centrales, la contribution tomberait d'environ **1 522,33 € à 1 240,47 €** avant les autres coûts. Cette sensibilité ne préjuge pas du taux réellement applicable à Devizia.

## 4. Coût par fonctionnalité

Hypothèses par appel : 1 000 tokens d'entrée et 300 de sortie pour une classification, 2 500 et 600 pour un affinage, 6 000 et 2 000 pour une génération ou régénération.

| Fonction | Starter Luna | Business Terra | Pro Sol |
|---|---:|---:|---:|
| Classification | 0,00025 USD | 0,00250 USD | 0,00500 USD |
| Affinage/revue | 0,00055 USD | 0,00550 USD | 0,01100 USD |
| Génération | 0,00160 USD | 0,01600 USD | 0,03200 USD |
| Régénération | 0,00160 USD | 0,01600 USD | 0,03200 USD |
| Dossier complet sans régénération | 0,00240 USD | 0,02400 USD | 0,04800 USD |

Les sorties structurées réelles de qualification étaient plus courtes. Ces volumes gardent une marge de dimensionnement et ne constituent pas une réservation exacte de production.

## 5. Scénarios d'usage

| Scénario | Starter | Business | Pro | Part annuelle | Mix Starter / Business / Pro |
|---|---|---|---|---:|---:|
| Prudent | 3 dossiers, 5 % régénérés | 10 dossiers, 10 % régénérés | 30 dossiers, 15 % régénérés | 70 % | 60 % / 30 % / 10 % |
| Central | 8 dossiers, 10 % régénérés | 22 dossiers, 15 % régénérés | 80 dossiers, 20 % régénérés | 50 % | 35 % / 45 % / 20 % |
| Intensif | 10 dossiers, 25 % régénérés | 30 dossiers, 30 % régénérés | 200 dossiers, 50 % régénérés | 30 % | 20 % / 40 % / 40 % |

Une fraction de régénération représente une moyenne de portefeuille. Le scénario intensif peut demander plus de créations de devis que le nombre de dossiers affiché. L'admission réelle dépend du compteur applicatif de devis et de ses réservations. Le produit doit afficher clairement ce qui consomme le quota.

## 6. Coût et contribution par abonnement

Le coût moyen par utilisateur actif est identique au coût par entreprise dans l'hypothèse d'un utilisateur IA actif. Si plusieurs utilisateurs portent chacun le volume complet, multiplier le coût par leur nombre.

| Plan | Prudent IA / contribution | Central IA / contribution | Intensif IA / contribution | Part IA du revenu intensif |
|---|---:|---:|---:|---:|
| Starter | 0,00744 USD / 8,40 € | 0,02048 USD / 8,67 € | 0,02800 USD / 8,95 € | 0,27 % |
| Business | 0,25600 USD / 16,75 € | 0,58080 USD / 17,07 € | 0,86400 USD / 17,41 € | 4,14 % |
| Pro | 1,58400 USD / 24,12 € | 4,35200 USD / 22,54 € | 12,80000 USD / 15,79 € | 40,88 % |

La politique du propriétaire explique l'augmentation face à l'étude du 1er décembre : Business n'utilise plus Luna et Pro utilise Sol à chaque appel. Le coût reste faible en valeur absolue pour Starter et Business. Pro devient la source principale du risque budgétaire.

## 7. Portefeuille de 10 à 1 000 entreprises

### Scénario prudent

| Entreprises | Revenu EUR | Paiement EUR | IA USD | Contribution EUR | Taux |
|---:|---:|---:|---:|---:|---:|
| 10 | 131,89 | 4,90 | 2,40 | 124,81 | 94,6 % |
| 100 | 1 318,87 | 49,00 | 23,97 | 1 248,08 | 94,6 % |
| 500 | 6 594,33 | 244,99 | 119,83 | 6 240,41 | 94,6 % |
| 1 000 | 13 188,67 | 489,97 | 239,66 | 12 480,82 | 94,6 % |

### Scénario central

| Entreprises | Revenu EUR | Paiement EUR | IA USD | Contribution EUR | Taux |
|---:|---:|---:|---:|---:|---:|
| 10 | 169,12 | 6,53 | 11,39 | 152,23 | 90,0 % |
| 100 | 1 691,17 | 65,29 | 113,89 | 1 522,33 | 90,0 % |
| 500 | 8 455,83 | 326,47 | 569,46 | 7 611,67 | 90,0 % |
| 1 000 | 16 911,67 | 652,94 | 1 138,93 | 15 223,34 | 90,0 % |

### Scénario intensif

| Entreprises | Revenu EUR | Paiement EUR | IA USD | Contribution EUR | Taux |
|---:|---:|---:|---:|---:|---:|
| 10 | 208,68 | 8,23 | 54,71 | 150,72 | 72,2 % |
| 100 | 2 086,80 | 82,27 | 547,12 | 1 507,15 | 72,2 % |
| 500 | 10 434,00 | 411,34 | 2 735,60 | 7 535,75 | 72,2 % |
| 1 000 | 20 868,00 | 822,67 | 5 471,20 | 15 071,51 | 72,2 % |

Ces taux élevés ne sont pas des marges nettes. Les coûts d'exploitation exclus peuvent changer la décision commerciale.

## 8. Enveloppes API hypothétiques

Le tableau indique le nombre entier d'entreprises couvertes par l'enveloppe avec une réserve de 20 %. Ces enveloppes ne sont ni des crédits disponibles ni un solde fournisseur vérifié.

| Enveloppe USD | Prudent | Central | Intensif |
|---:|---:|---:|---:|
| 30 | 100 | 21 | 4 |
| 100 | 333 | 70 | 14 |
| 200 | 667 | 140 | 29 |
| 500 | 1 669 | 351 | 73 |
| 1 000 | 3 338 | 702 | 146 |

Sans la réserve de 20 %, les capacités théoriques sont respectivement 125/26/5 entreprises pour 30 USD, 417/87/18 pour 100 USD, 834/175/36 pour 200 USD, 2 086/439/91 pour 500 USD et 4 172/878/182 pour 1 000 USD.

Le plafond global de 30 USD est le seul plafond mensuel créé par défaut. Les portées par plan, entreprise et utilisateur existent, mais leur valeur doit être définie par le Super Administrateur avant ouverture. Le coût maximal réellement admis par l'application est donc 30 USD pour l'ensemble du service tant qu'aucun plafond plus restrictif n'est configuré.

## 9. Surclassement Business de Terra vers Sol

Le cas central Business contient 22 dossiers et 15 % de régénérations. Il coûte 0,5808 USD si tous les appels utilisent Terra et 1,1616 USD si tous utilisent Sol.

| Part des dossiers Business entièrement surclassés Sol | Coût IA mensuel / entreprise | Écart face à Terra |
|---:|---:|---:|
| 0 % | 0,5808 USD | — |
| 10 % | 0,6389 USD | +0,0581 USD |
| 25 % | 0,7260 USD | +0,1452 USD |
| 50 % | 0,8712 USD | +0,2904 USD |
| 100 % | 1,1616 USD | +0,5808 USD |

Le surclassement porte ici sur toutes les étapes d'un dossier complexe. Si Sol ne traite que l'affinage et la génération, le surcoût est inférieur. Cette option doit être explicitement autorisée dans les droits Business, budgétée et auditée. Luna reste interdit.

## 10. Sensibilités

### Régénérations, scénario central

| Régénérations par dossier | Starter Luna | Business Terra | Pro Sol |
|---:|---:|---:|---:|
| 0 % | 0,0192 USD | 0,5280 USD | 3,8400 USD |
| 10 % | 0,0205 USD | 0,5632 USD | 4,0960 USD |
| 20 % | 0,0218 USD | 0,5984 USD | 4,3520 USD |
| 50 % | 0,0256 USD | 0,7040 USD | 5,1200 USD |
| 100 % | 0,0320 USD | 0,8800 USD | 6,4000 USD |

Une régénération doit être comptée comme une nouvelle génération. Alerter à 20 %, demander une justification métier au-delà de 50 % et bloquer avec un message explicite si un plafond est atteint.

### Taille des prompts et sorties

À tarif et nombre d'appels constants, une multiplication uniforme des tokens multiplie le coût dans la même proportion.

| Multiplicateur de tokens | Portefeuille central, coût/entreprise | Pro central |
|---:|---:|---:|
| 0,5× | 0,5695 USD | 2,1760 USD |
| 1× | 1,1389 USD | 4,3520 USD |
| 2× | 2,2779 USD | 8,7040 USD |
| 4× | 4,5557 USD | 17,4080 USD |

Les sorties sont cinq fois plus chères que les entrées pour chaque modèle retenu. Les limites de sortie par fonctionnalité sont donc le premier levier de maîtrise sans changer le modèle commercial.

### Change et frais de paiement

- Une hausse d'un point du taux de commission retire environ 1 % du revenu affiché.
- À coût IA de 1 138,93 USD pour 1 000 entreprises centrales, la contribution vaut environ 15 120 € à 1 EUR = 1,00 USD, 15 223 € à 1,10 et 15 310 € à 1,20.
- Les crédits promotionnels ne sont comptés qu'après vérification dans la console propriétaire. Ils ne changent pas le coût économique durable.

## 11. Risque Pro et fair-use

| Un auteur Pro, 400 versions admises | Coût Sol | Part de 30 USD | Contribution après paiement et IA* |
|---|---:|---:|---:|
| 400 dossiers + 0 régénération | 19,20 USD | 64,0 % | 9,97 € |
| 267 dossiers + 133 régénérations | 17,072 USD | 56,9 % | 11,90 € |
| 200 dossiers + 200 régénérations | 16,00 USD | 53,3 % | 12,88 € |

**Demande excédentaire.** Pour un même auteur et un même mois, 400 dossiers plus 200 régénérations demanderaient 600 places et 25,60 USD. Avec 400 régénérations, il faudrait 800 places et 32,00 USD. Ces volumes excèdent le quota existant. Les parts de portefeuille de la section 6 chiffrent la demande avant application des plafonds.

\* Revenu Pro du scénario intensif, avec 30 % d'annuel. Les autres coûts d'exploitation restent exclus.

Un seul Pro intensif peut donc absorber la majorité du budget global et empêcher les autres entreprises d'appeler l'IA. Les protections proposées, sans dégrader Sol, sont :

- un plafond mensuel Pro par entreprise, avec seuils visibles et valeur validée par le propriétaire ;
- un plafond Sol par requête et des limites de sortie propres à chaque fonctionnalité ;
- l'absence totale de fallback vers un modèle moins cher ou un autre fournisseur ;
- une alerte sur les régénérations et les doublons, avec idempotence obligatoire ;
- un suivi du p95 de tokens et de coût, puis ajustement du fair-use avec validation commerciale et juridique ;
- une file d'attente ou un refus explicite lorsque l'enveloppe est atteinte ;
- une réserve globale de 20 % pour les rapprochements ambigus et incidents.

Le compteur SQL par auteur inclut chaque version enregistrée et les places réservées. Avec 400 places, le mix servi par un auteur donne 400 dossiers seuls pour 19,20 USD, 267 dossiers + 133 régénérations pour 17,072 USD, ou 200 + 200 pour 16,00 USD. Ces montants supposent des dossiers complets aux volumes de tokens indiqués. Des affinages indépendants et tentatives facturables sans devis peuvent consommer davantage. Le plafond budgétaire global reste partagé entre entreprises et utilisateurs. Le chiffre de 400 est une limite interne existante. Sa présentation commerciale et son articulation avec « sans limite » doivent être validées avant le lancement. Cette étude ne modifie pas les conditions contractuelles.

## 12. Garde-fous et décisions de montée en charge

Avant ouverture :

- définir des plafonds mensuels par plan et par entreprise ;
- définir un plafond par requête pour chaque règle ;
- maintenir les alertes 50/75/90/100 % et l'arrêt d'urgence ;
- compter toutes les tentatives et conserver les réservations ambiguës jusqu'à preuve ;
- empêcher tout secours payant non autorisé ;
- afficher séparément coût réservé, coût calculé par tokens et dépense fournisseur rapprochée.

Repères proposés :

- **ouvrir progressivement** si le coût IA observé reste inférieur ou égal à 10 % du revenu mensuel équivalent du plan, avec au moins 30 appels comparables et aucun défaut métier critique ;
- **maintenir en pilote** entre 10 et 20 %, ou avec un échantillon insuffisant ;
- **bloquer l'élargissement** au-delà de 20 %, en cas de réservations non rapprochées, d'erreurs structurées, de dérive des régénérations ou de prix non vérifiés.

Avec les hypothèses actuelles, Starter et Business restent sous 5 %. Pro prudent reste sous 6 %, Pro central atteint 14,4 % et Pro intensif 40,9 %. Pro doit donc démarrer avec une surveillance et des plafonds dédiés.

## 13. Mesures à remplacer après le pilote

Le panneau doit fournir par fonctionnalité, plan, entreprise et modèle : appels, succès, erreurs, délais, tokens, coûts calculés, réservations, dépense fournisseur rapprochée, dossiers, régénérations, coût médian et p95, taux de devis conservés et corrections humaines.

Le champ `actual_cost_usd_micros` est calculé à partir de l'usage. Seule une facture ou un relevé fournisseur atteste le montant facturé. Les anciens journaux opérationnels et les événements du gateway peuvent décrire le même appel ; ils ne doivent pas être sommés sans identifiant commun.

Le calcul reproductible hors ligne se trouve dans [`scripts/ai-finops-commercial-v1-1.mjs`](../../scripts/ai-finops-commercial-v1-1.mjs). Il n'utilise aucun secret, réseau fournisseur ou donnée client.
