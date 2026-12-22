# Bibliothèque d'ouvrages : comparaison des PR #43 et #51

Daté du 22 décembre 2026. Décision du propriétaire : **la PR #51 est retenue.** La PR #43 reste ouverte comme étude. Rien n'en est repris dans la consolidation.

| | #51, retenue | #43, étude |
| --- | --- | --- |
| Base | #48, version servie | #41 (fournisseurs), elle-même non intégrée |
| Usage | Fiche réutilisable copiée dans un devis brouillon | Étude sur un modèle de démonstration, dans un brouillon privé, en développement seulement |
| Structure | Ouvrage simple : coût matière, temps, coût horaire, prix de vente | Ouvrages imbriqués, avec composants partagés et contrôle des cycles |
| Coût inconnu | Accepté, reste inconnu | Non admis : chaque paramètre est obligatoire |
| Historique | Version en cours, archivage, source et date du prix | Versions consultables, retour en arrière, journal des décisions |
| Lien avec le devis | Direct, par copie | Séparé du devis commercial |
| Droit commercial | `library_assemblies`, fermé | `work_library`, fermé |
| Migration | `20261221130000` | `20261214160000` |

## Écarts utiles de #43

À examiner un par un, sans fusion de la branche :

1. **Sous-ouvrages et composants partagés.** Nécessaires au tous corps d'état, par exemple pour une salle de bains composée de plusieurs lots.
2. **Historique complet des versions.** #51 garde un numéro de version, pas le contenu des versions passées.
3. **Comparaison avant application**, qui montre l'effet sur les coûts et la vente.
4. **Calcul rationnel**, arrondi une seule fois à la fin.

## Risques d'une fusion mécanique

- Deux bibliothèques, deux droits commerciaux et deux sources de prix pour un même ouvrage.
- Une dépendance à #41, dont le modèle fournisseurs n'est pas arbitré.
- Un numéro de migration antérieur à ceux déjà préparés.

**Recommandation :** livrer #51 seule. Reprendre ensuite l'historique des versions, puis les sous-ouvrages, par des migrations additives sur les tables de #51. Ne fermer #43 qu'après cette reprise, sur décision du propriétaire.
