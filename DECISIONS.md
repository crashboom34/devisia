# Décisions d’architecture

## 13 décembre 2026 · Base V1.3.7

L’arbre déployé est la référence fonctionnelle. Le candidat descend de #36, elle-même issue de #34 et du main vérifié. Chaque comparaison s’effectue contre la tête qui la précède. Conserver les trois arbres et les deux registres sans réécriture.

## Limites de confiance

Les pages statiques contiennent la structure publique de l’interface. Les requêtes gardent la session utilisateur, l’appartenance et les contrôles serveur. Ne pas introduire de cache partagé des données métier. Les raccourcis ne confèrent aucun droit. Les décisions commerciales, le routage et les réservations IA restent des contrôles séparés.

## Exploitation

Préparer l’automatisation Windows séparément de son installation. En l’absence d’un verdict valide, conserver la quarantaine. Une copie portable chiffrée et une restauration prouvée ne suffisent pas à établir la disponibilité hors poste. Le facteur privé reste chez le propriétaire.
