# TVA et remises dans le devis PDF : diagnostic

Daté du 22 décembre 2026. Diagnostic seul : aucun calcul ni document n'est modifié. Chiffres reproduits par `tests/vat-discount-diagnostic.test.ts` et par le PDF réel du parcours de consolidation. Les choix de présentation sont à valider avec un expert-comptable.

## Conclusion

- **Le montant TTC à payer est juste** pour une remise en pourcentage.
- **La présentation est fausse** : le PDF affiche la TVA et les bases d'avant remise. Le client lit une TVA supérieure à la TVA due.
- **Une remise en euros est incomplète** : elle est saisie en TTC, sans dire à quel taux elle s'applique. La TVA due ne peut pas en être déduite.

## Exemple avec une remise de 10 %

| | Affiché aujourd'hui | Attendu |
| --- | ---: | ---: |
| Total HT brut | 4 042,80 € | 4 042,80 € |
| Remise HT | non affichée | − 404,28 € |
| Total HT net | non affiché | 3 638,52 € |
| Base à 10 % | 3 594,80 € | 3 235,32 € |
| TVA à 10 % | 359,48 € | 323,53 € |
| Base à 20 % | 448,00 € | 403,20 € |
| TVA à 20 % | 89,60 € | 80,64 € |
| Total TVA | 449,08 € | 404,17 € |
| Remise | − 449,19 € TTC | déjà déduite en HT |
| **Total TTC** | **4 042,69 €** | **4 042,69 €** |

L'écart de TVA affichée est de 44,91 €.

## Par sujet

| Sujet | Nature | Constat |
| --- | --- | --- |
| Remise globale en % | Présentation | TTC exact. Bases et TVA affichées avant remise. |
| Remise globale en € | Calcul indéterminé | Déduite du TTC sans répartition. Exemple : 1 000 € HT à 10 %, 1 000 € HT à 20 %, remise de 230 € TTC. La TVA affichée est de 300 €. La TVA due est de 270 € au prorata, ou de 261,67 € si toute la remise porte sur les travaux à 20 %. |
| Remise par ligne | Absente du modèle | Seul un prix unitaire déjà remisé est possible. La remise n'est alors pas visible. |
| Plusieurs taux | Présentation | Le détail par taux existe, mais sur les bases d'avant remise |
| Arrondis | À valider | La TVA est arrondie par ligne puis additionnée. Dix lignes de 10,02 € à 20 % donnent 20,00 €, contre 20,04 € sur la base totale. |
| Concordance | Correct | Les totaux de l'écran, de la base et du PDF sont identiques |

## Références officielles

Ces textes visent la facture. Le devis est concerné indirectement : il annonce la facture à venir.

- [CGI, art. 267, II-1°](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042910064) : les remises et rabais consentis directement au client sont exclus de la base d'imposition. Doctrine : [BOI-TVA-BASE-10-10-30](https://bofip.impots.gouv.fr/bofip/488-PGP.html/identifiant=BOI-TVA-BASE-10-10-30-20220511).
- [CGI, annexe II, art. 242 nonies A](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000050811276), en vigueur depuis le 1er janvier 2025 : la facture mentionne les remises acquises et chiffrables, puis, par taux, le total HT et la taxe correspondante. Doctrine : [BOI-TVA-DECLA-30-20-20-10](https://bofip.impots.gouv.fr/bofip/140-PGP.html/identifiant=BOI-TVA-DECLA-30-20-20-10-20131018).
- [Arrêté du 24 janvier 2017](https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000033935513), pour le dépannage, la réparation et l'entretien dans le bâtiment : le devis détaille quantités et prix, et donne les sommes HT et TTC avec le taux de TVA.

Aucune règle officielle imposant l'arrondi par ligne plutôt que par total n'a été trouvée. C'est une question pour l'expert-comptable.

## Correction proposée

Elle demande l'accord du propriétaire, après validation comptable.

1. Présenter, dans cet ordre : total HT brut, remise HT, base nette et TVA par taux, total HT net, total TVA, total TTC.
2. Répartir la remise au prorata du HT de chaque taux, ou demander le taux concerné. Saisir la remise en euros en **HT**.
3. Appliquer la règle aux **nouveaux brouillons seulement**, avec une version de calcul enregistrée sur le devis.
4. Laisser tout devis accepté ou déjà émis identique, au centime et dans sa présentation.

## Questions pour l'expert-comptable

1. Une remise globale se répartit-elle au prorata des bases, sauf mention contraire ?
2. L'arrondi se fait-il par ligne ou par base et par taux ?
3. Comment traiter la remise en euros des devis déjà émis, au moment de la facture ?
