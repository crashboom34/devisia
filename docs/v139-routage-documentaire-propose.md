# Routage documentaire proposé pour la Super Administration

## Périmètre

Étude hors ligne. Aucune activation, migration, clé ou modification de prix. Le modèle général d’une offre et l’autorisation d’analyse documentaire sont deux décisions distinctes. Les contrats actuels de `lib/ai-commercial-policy.ts`, `lib/ai-control-center.ts` et du pilote Edge restent en vigueur. Starter n’accède pas au pilote. Business peut choisir Terra ou Sol si permis. Pro conserve exclusivement Sol. Astra reste visible en simulation, bloqué à l’exécution. Son ouverture nécessiterait une nouvelle politique commerciale et technique qualifiée et approuvée séparément.

## Contrats proposés

| Objet versionné | Champs et invariants |
| --- | --- |
| Catalogue | Identifiant stable de modèle et fournisseur, capacités image/texte, efforts admis, contexte et prix horodatés. Si une valeur manque ou expire, bloquer. |
| Règle | Une version active par offre, fonctionnalité et période. Modèle prioritaire, repli optionnel explicite, effort, budget de raisonnement et sortie totale, nombre de pages, plafond par demande et par mois. |
| Exception | Une entreprise, une fonctionnalité, début inclus, fin exclue, révocation, auteur et motif. Une interdiction prime. Une exception ne contourne ni la liste autorisée de l’offre ni les plafonds globaux. |
| Réservation | Clé idempotente par entreprise, usage, empreinte, version, page et décision. Prix en millionièmes de dollar entiers. Déduire engagements en cours et consommations dans la même transaction. |
| Journal | Révision du catalogue et de la règle, motif de décision, acteur, usage et coût rapproché. Aucune image, invite, réponse, clé, URL signée ou donnée client dans ce journal. |

## Décision côté serveur

1. Vérifier session et entreprise par appartenance serveur, arrêt d’urgence, droit, pilote, consentement et état antivirus de la version. Appliquer avant lecture du contenu, accès au cache et réservation. Refuser toute incohérence.
2. Résoudre la règle de l’usage demandé, puis la dérogation active de cette seule entreprise. Intersecter avec l’offre, le catalogue, les capacités et les plafonds. Une priorité identique ou un intervalle ambigu bloque la demande.
3. Vérifier le pire coût cumulé, y compris comptage éventuel, pages, raisonnement et sortie. Refuser si le solde de l’entreprise ou global est insuffisant. Aucune relance ou bascule payante implicite. Ne jamais valider une quantité sur une sortie tronquée.
4. Réserver atomiquement avant appel, revérifier la révision et l’arrêt. Rapprocher coût et usage une seule fois. Un résultat inconnu conserve la provision pour contrôle. Fermer les accès révoqués, y compris en cache.
5. Conserver source, version, page et contour pour chaque proposition. L’intervenant contrôle les unités et écarts avant transfert explicite au brouillon.

## Écran et retour arrière

Dans le Centre IA, filtrer par abonnement et usage, simuler le choix et la dépense maximale avec des entrées synthétiques, afficher le motif de chaque refus et le nombre d’entreprises concernées. L’aperçu ne produit aucune écriture. Une future confirmation exigera un jeton de révision à durée courte, une élévation Super Admin vérifiée côté serveur et un motif. Les utilisateurs ordinaires ne liront ni les autres entreprises ni ce journal. Le Centre commercial conservera la gestion des droits.

Avant mise en service, tester deux réservations concurrentes pour la dernière page, l’expiration pendant la prévisualisation, la révocation pendant une lecture en cache, la réponse incomplète et le verrou financier. En incident, fermer le pilote, restaurer la précédente politique par une révision auditée et rapprocher les réservations ouvertes. Conserver documents et historiques.
