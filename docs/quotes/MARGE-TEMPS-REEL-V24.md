# Marge prévisionnelle en temps réel — V2.4

Priorité 4 de la feuille de route (AGENTS.md). Référence : cahier maître, partie I § 4, « Marge ». Calcul déterministe côté navigateur, sans IA, sans migration et sans écriture.

## Existant remplacé

L'onglet « Rentabilité » affichait une « Marge totale » issue de `calculateTotalMargin`. Ce calcul posait trois problèmes :
- il additionnait seulement les lignes chiffrées, sans signaler les autres ;
- il ignorait la remise ;
- il ne distinguait pas le taux de marque du taux de marge.

Il donnait donc une marge flatteuse sur un devis à moitié chiffré. La fonction reste dans `lib/pricing/engine.ts`, toujours testée, mais n'est plus utilisée par le devis.

## Règles (`lib/quote-margin.ts`)

| Élément | Règle |
| --- | --- |
| Coût connu d'une ligne | `cost_price` s'il est fini et positif ou nul. Sinon `materials_cost` + `labor_cost`, si les deux sont connus. Sinon : inconnu. |
| Ligne facturable | Ligne dont le montant HT est non nul, ou dont le coût est connu. Un geste commercial gratuit mais chiffré compte donc dans les coûts. |
| Ventes nettes HT | Total HT des lignes moins la part HT de la remise. La remise est stockée en TTC : sa part HT suit le rapport HT/TTC du devis, ce qui reste juste en TVA mixte. Elle est plafonnée au total. |
| Coûts | Jamais réduits par la remise. |
| Statut | `complete` quand toutes les lignes facturables ont un coût. `incomplete` sinon. `empty` sans ligne facturable. |
| Marge | Ventes nettes HT − coûts, calculée **uniquement** au statut `complete`. |
| Taux de marque | Marge ÷ ventes nettes HT. |
| Taux de marge | Marge ÷ coûts. Aucun taux n'est donné quand le dénominateur est nul. |

Au statut `incomplete`, aucune marge ni aucun taux n'est affiché. Le panneau indique à la place :
- le nombre de lignes sans coût et leur montant HT ;
- les cinq premières de ces lignes ;
- les coûts déjà connus.

## Affichage (`components/QuoteMarginPanel.tsx`)

- **Emplacement** : sous le récapitulatif, dans les vues « Chiffrage » et « Rentabilité ». Le panneau suit les changements pendant la modification du devis, sans enregistrement. Il est annoncé aux lecteurs d'écran par `aria-live`.
- **Marge négative** : affichée en rouge, jamais masquée.
- **Vue « Devis client » et exports client** : aucun panneau. L'export client ne lit toujours que les montants de vente.
- **Exposition** : réservée aux entreprises qui ont le droit commercial `cost_engine_basic` (« Coûts internes du devis »), celui qu'exige déjà la RLS de `quote_cost_items`. L'ancien pied « Marge totale » ne le vérifiait pas. Réserver en plus les marges aux administrateurs relève d'une décision séparée (cahier, pôle C, salarié).

## Vérifications

- **Unitaires** (`tests/quote-margin.test.ts`), 16 cas :
  - coût d'une ligne : explicite, composé ou partiel ;
  - devis complet ;
  - remise simple et remise en TVA mixte ;
  - coût manquant ;
  - ligne gratuite chiffrée ;
  - marge négative ;
  - devis vide ;
  - division par zéro ;
  - remise supérieure au total.
- **Navigateur** (`tests/quote-assemblies.e2e.mjs`) :
  - marge, taux de marque et taux de marge en direct après insertion d'un ouvrage ;
  - statut « non calculable » après insertion d'un ouvrage incomplet ;
  - absence du panneau en vue client.

## Hors périmètre

- Seuils de marge paramétrables et alertes.
- Marge par lot.
- Frais généraux et résultat net comptable : la marge affichée est une marge sur coûts directs prévus.
- Restriction des marges aux administrateurs, en plus du droit commercial.
