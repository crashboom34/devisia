# Décisions d’architecture

## 22 décembre 2026 · Consolidation V2.1 à V2.6

- **Coût inconnu.** Un composant de coût non saisi est absent, jamais nul. Zéro est une valeur saisie. Une ligne au coût inconnu rend la marge non calculable.
- **Coût et quantité.** Les coûts d'une ligne suivent sa quantité, à coût unitaire constant, dans l'éditeur comme par la commande IA. Cela remplace la règle V2.1 qui les laissait inchangés. Le propriétaire peut revenir sur ce choix.
- **Rejeu d'un import.** Le même identifiant avec un contenu différent est refusé. L'ancien devis n'est jamais rendu à la place d'une correction.
- **Bouton IA.** L'écran applique les conditions du serveur : administrateur et droit `quote_review`.
- **Fenêtres de saisie.** Un appui à côté ne ferme pas une fenêtre qui contient une saisie.
- **Profil combiné.** `candidate_consolidation_v2_6` remplace les profils séparés V2.2 à V2.6 si les lots partent ensemble.

Décisions du propriétaire, le même jour :

- **Bibliothèque.** La PR #51 est retenue. La PR #43 reste une étude, sans reprise mécanique.
- **Coûts variables.** Leur proportionnalité à la quantité est validée. Un coût fixe ne doit pas la suivre : le modèle ne sait pas encore le dire, l'évolution est proposée.
- **Import PDF.** Il est déterministe et ne consomme aucun quota IA.
- **Commandes IA.** Quotas configurables par abonnement et par fonctionnalité. Aucune valeur n'est fixée.
- **Rentabilité.** Coûts, déboursés et marges sont réservés aux dirigeants et administrateurs, avec accord nominatif possible.

Choix techniques qui en découlent :

- **Confidentialité dans la base.** Une seule fonction décide, l'écran suit. Les colonnes qui contiennent des coûts ne sont plus lisibles directement. Un champ ajouté plus tard est masqué par défaut.
- **Accord nominatif, en lecture.** Voir les coûts ne donne pas le droit de modifier.
- **Budget d'un chantier.** Le budget enregistré n'est pas réécrit. Sa couverture est ajoutée, et une marge incomplète est « non calculable ».
- **Disponibilité de la commande IA.** L'interface interroge la fonction publiée et reste fermée au moindre doute.
- **Repli.** La base n'est jamais défaite. La CI rejoue l'interface servie en production, à actualiser à chaque publication.
- **Liste des chantiers après repli.** Corrigée dans l'interface de repli, sur une page, et non dans la base. Rouvrir la table aux membres rendrait le budget lisible ; déplacer le budget toucherait quatre fonctions comptables.
- **Isolat.** Il a son propre fichier de profils, lié à son identifiant. Les migrations s'y appliquent une par une, avec contrôle du registre dans la même transaction.

## 17 décembre 2026 · A · Qualification 71 et toiture

Le pincement s’applique uniquement à Déplacer et respecte les limites de zoom. Aucun assouplissement de l’antivirus. Une session de scanner terminée ne peut pas être réutilisée. Aucun changement de production.

## 17 décembre 2026 · A · Clôture de la campagne synthétique

Réserver la lecture directe des deux documents au HTML statique complet vérifié par le manifeste. La porte privée reste en amont et le cache privé est désactivé. Les requêtes de navigation serveur et les mutations ne changent pas.

Un état de file vide ne prouve pas qu’une place de quarantaine est disponible. La limite SQL reste inchangée. Le lien plan ne sélectionne que dans la liste autorisée déjà reçue. Le canevas de travail est libéré après copie et le canevas de lecture reste intact. Aucun cache de session public.

## 17 décembre 2026 · Lot A · Qualification réelle

Une indication de même pan renvoie à la pente précédente dans l’ordre du texte, avec traçabilité des deux sources. Les pans distincts ne sont pas confondus. En cas de conflit, bloquer la page avant tout calcul. Une hauteur provenant d’une autre page exige un bâtiment et un niveau identifiés. Ne jamais valider de quantité sur la seule interprétation du modèle.


<!-- lot17 -->
## 17 décembre 2026 · V1.3.9 · Lot A · Préparation privée

Limiter les lectures à une page à la fois et libérer les ressources PDF et OCR entre les étapes. La comparaison d’un rectangle calibré avec deux cotes ne valide pas une surface. Conserver les quantités contradictoires ou sans source hors devis. La simulation ne vaut pas accord pour un transfert. Aucun abonnement ni droit réel à modifier.


<!-- v139-point -->
## 16 décembre 2026 · V1.3.9 en qualification privée

Utiliser le routeur, les droits, la réservation, le cache et le journal existants. Un résultat déjà facturé ne déclenche pas de second essai automatique. Une demande ambiguë reste à rapprocher. Le contrôle de coût précède le consentement versionné. Aucune nouvelle migration. La lecture distante du document complet reste limitée à une page validée, derrière les gardes existantes. L’analyse de plusieurs PDF reste locale. Le consentement ne dispense pas de vérifier les conditions applicables de conservation fournisseur.

Les transformations du lecteur sont visuelles. Les contours, la calibration et les zones restent dans le repère du PDF. L’identité de planche suggérée s’affine en session. Une correspondance de texte ne constitue pas un métré validé. Le cache d’extraction est versionné et vérifié par empreinte avant réutilisation.

## 14 décembre 2026 · séparer usage IA et activité de chantier

La colonne historique `max_projects_per_month` concerne les générations de devis IA. Aucun plafond supplémentaire de création de chantiers n’a été autorisé. Conserver le verrou transactionnel et le décompte des insertions effectives par auteur sur le mois UTC, toutes ses entreprises réunies. Une correction additive suit le registre immuable de l’isolat à 70. Ne pas exposer l’état intermédiaire pendant une future bascule.

Le gel Vercel doit pouvoir être vérifié indépendamment du contenu de la branche. Aucun changement de la liaison de publication ni aucune fusion n’est autorisé par le contrôle en lecture seule.

La lecture `inspect_catalog` est réservée au super-administrateur et ne nécessite aucune clé fournisseur. Elle renvoie uniquement des agrégats. Les six modèles restent actifs jusqu’à autorisation et vérification du lecteur réellement servi. Une absence d’appel sur la période observée ne permet pas d’exclure des consommateurs externes.

## 13 décembre 2026 · Base V1.3.7

L’arbre déployé est la référence fonctionnelle. Le candidat descend de #36, elle-même issue de #34 et du main vérifié. Chaque comparaison s’effectue contre la tête qui la précède. Conserver les trois arbres et les deux registres sans réécriture.

## Limites de confiance

Les pages statiques contiennent la structure publique de l’interface. Les requêtes gardent la session utilisateur, l’appartenance et les contrôles serveur. Ne pas introduire de cache partagé des données métier. Les raccourcis ne confèrent aucun droit. Les décisions commerciales, le routage et les réservations IA restent des contrôles séparés.

## Exploitation

Préparer l’automatisation Windows séparément de son installation. En l’absence d’un verdict valide, conserver la quarantaine. Une copie portable chiffrée et une restauration prouvée ne suffisent pas à établir la disponibilité hors poste. Le facteur privé reste chez le propriétaire.

## 13 décembre 2026 · Intégrité de la qualification

- L’entreprise voyage dans les liens métier et la création vérifie la destination par la RPC de session. Les contrôles de la base restent obligatoires, y compris si un utilisateur modifie l’URL. Les préférences n’acceptent que des actions connues.
- Les trois nouvelles capacités sont fermées par défaut. Le commercial accorde un accès, le contrôle IA applique en plus la matrice, les plafonds et la réservation. Une nouvelle organisation ne reçoit aucun droit par son historique de navigation.
- L’installation des protections de routage tient dans un bloc serveur unique. Le verrou couvre l’inventaire et l’installation. Une répétition locale doit désormais appliquer les octets du fichier seul. Conserver les échecs et reprendre au premier numéro réellement absent.
- La CI extrait le SHA de la tête de PR sur les deux plateformes. Le test de repli distingue la V1.3.7 du candidat par le comportement de l’ancienne route du catalogue. Le retour du Worker ne restaure aucune donnée et ne justifie aucun retrait de sécurité en base.

## V1.3.8 · Limite de chantiers et continuité de la saisie

Le formulaire historique vérifiait un compteur avant de créer le chantier. Il ne réservait aucune place. Deux onglets pouvaient donc dépasser le plafond et un appel direct pouvait ignorer le contrôle. Le candidat conserve la valeur définie par l’offre et impose le contrôle dans la même transaction que l’insertion. Le rôle d’administration sans simulation garde sa règle existante. Si l’offre ne peut être déterminée, la création est refusée.

Le serveur fixe l’auteur et l’horodatage, puis compte les insertions effectives par auteur et mois UTC, toutes ses entreprises réunies. Une écriture groupée réussit en entier ou échoue. Une ligne ignorée sur conflit ne consomme rien. Le plus grand des compteurs historiques et du nombre de chantiers existants sert de plancher à la première admission limitée. Supprimer un chantier après son admission ne libère aucune place. Le formulaire conserve les champs en cas de refus et laisse le choix de consulter les offres.

La limite des chantiers et celle des créations IA s’appuient historiquement sur le même champ d’offre. Le candidat les comptabilise séparément. La migration ne touche ni aux compteurs d’abonnement, ni aux réservations d’estimation, ni aux tarifs. **Décision propriétaire avant toute bascule** pour confirmer cette interprétation et l’effet sur les utilisateurs déjà au plafond.

## V1.3.8 · Signaux du scanner

La date en base atteste un passage authentifié sur la file. Elle ne prouve ni le verdict d’un document ni la disponibilité instantanée du moteur Windows. Le superviseur local doit signaler la mise à jour avant l’arrêt et attendre un premier passage réussi après le redémarrage. Un profil de qualification peut recourir à un relais transitoire limité à un isolat, une entreprise synthétique et une date butoir. Conserver et comparer le code initial, l’authentification machine et les empreintes avant et après. Ce montage ne qualifie aucun profil de production.
