# Budgets et lecture des coûts

L’unité comptable du contrôle IA est le microdollar américain. Un dollar représente 1 000 000 de microdollars. Le plafond global initial est de **30 USD par mois**. Pour la qualification fournisseur de cette phase, le plafond cumulé distinct est **1 USD**. Une modification applicative de budget ne déclenche aucun achat.

## Réserver puis rapprocher

La passerelle évalue l’enveloppe avant l’appel à partir de l’entrée sérialisée, de la sortie maximale et des prix du catalogue. La transaction PostgreSQL arbitre les réservations concurrentes. Les limites pertinentes se cumulent au niveau global, entreprise, abonnement, utilisateur et demande. Le blocage par arrêt d’urgence s’applique aux nouvelles demandes.

Après exécution, le coût calculé pour les tokens est la somme de trois termes. Entrées non mises en cache × prix d’entrée, lectures de cache × tarif du cache, sorties × prix de sortie. Le raisonnement fait déjà partie des tokens de sortie. Le diviseur vaut un million pour obtenir des USD à partir des tarifs du registre. Les tokens de cache et de raisonnement sont aussi visibles séparément à titre de diagnostic.

Une temporisation, une panne après envoi ou une réponse sans usage conserve les tokens et les dollars réservés et arrête le secours. Après expiration du délai, le super administrateur peut rapprocher une réservation avec une référence justificative. Sans preuve, la conserver. Le rapprochement est journalisé. Les plafonds par demande additionnent les tentatives et les étapes partageant la même demande logique.

Les événements portent la tentative, la fonctionnalité, l’entreprise, l’utilisateur, le plan, le fournisseur, le modèle, la latence et le résultat. Les anciens journaux opérationnels restent disponibles. Éviter de sommer les deux sources, car une même génération peut figurer dans chacune.

## Interpréter le tableau

- **Réservation** signifie enveloppe conservatrice avant appel. Une tentative dont l’issue est ambiguë peut immobiliser cette enveloppe jusqu’au rapprochement.
- **Coût calculé** signifie consommation valorisée aux tarifs connus. Les valeurs techniques portant le nom `actual_cost_usd_micros` désignent le rapprochement applicatif. Une facture ou un relevé du fournisseur est nécessaire pour attester une dépense facturée.
- **Crédits** signifie attribution promotionnelle vérifiable dans l’organisation OpenAI. La clé de projet sert aux appels applicatifs. Elle ne donne aucune preuve d’un solde exact.
- **Marge** signifie estimation fondée sur le revenu de l’abonnement et la dépense IA. La comparaison de recettes en EUR et de coûts en USD exige un taux de conversion explicite. Les autres charges, remises, impayés ou crédits peuvent changer la marge réelle.

Consulter les jours, semaines et mois, puis les regroupements et l’historique. Contrôler les alertes à 50, 75, 90 et 100 % et les réservations en cours lorsqu’un budget paraît plus consommé que l’historique des succès. Vérifier les tarifs après tout changement de modèle. [Tarifs OpenAI](https://developers.openai.com/api/docs/pricing) · [Crédits des abonnements éligibles](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions)
