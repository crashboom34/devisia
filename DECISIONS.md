# Décisions d’architecture

## V2.0 · Sources et périmètre de l’étude

La démonstration utilise un chantier synthétique, son budget v1 et deux tâches réalisées. Elle conserve le devis accepté DEV-TCE-001 v1 et simule le complément pour EL-01 dans un journal privé. Les mécanismes de coût horaire, d’avenant et d’ouvrage existants servent de références. Une facture d’achat explique un prix de revient. Seuls les mécanismes consommés sont imputés et le reliquat est conservé au dépôt.

Le cas métier fixe la date de situation au 14 décembre 2026. La saisie sans réseau se limite à l’onglet et à la session courante. L’utilisateur confirme la transmission à la reprise. La clôture ne remplace pas un résultat comptable. Le format Central BTP est une hypothèse versionnée testée localement, sans interface fournisseur ni envoi. Les droits et les contrôles d’arrêt de ce lot sont propres au banc de développement.

Les réservations, sorties et retours doivent rester vérifiables sur un dépôt partagé. Le solde net et les réservations sont bornés par la quantité disponible, tandis que le cumul des mouvements autorise les retours suivis d’une nouvelle sortie. Le serveur calcule son propre constat à la clôture. Il relit aussi les pointages publics après attente sous verrou et suspend le banc en cas de dérive, sans bloquer une saisie métier ultérieure. Au retour du réseau, retirer le brouillon de l’onglet dès la perte du droit. L’accord de clôture et l’accord de simulation restent deux actes distincts.

## V1.8 · Une version de prix et une décision d’emploi

La fiche commune EL-01 est une hypothèse réutilisable de l’étude TCE. Le coût unitaire concerne les quantités consommées en supposant le stock disponible. Le nombre de boîtes à commander relève du chiffrage d’achats. Un même composant peut être présent dans deux sous-ensembles, à raison d’une occurrence par emploi.

Le 14 décembre 2026 sert de date métier fixe à l’exercice. La règle des 180 jours rend visible le prix devenu ancien et bloque son application dans l’exercice. Il s’agit d’un paramètre d’essai, sans effet sur les offres. L’historique de l’entreprise et les applications propres à chaque chantier sont distincts. Seul un brouillon privé d’étude peut recevoir une version. Ni le prix de vente d’un devis accepté ni ses coûts ne sont modifiés.

## V1.7 · Prix d’achat et coût retenu · 14 décembre 2026

Séparer l’aperçu d’offre, les observations datées approuvées et le coût HT net des factures et avoirs rapprochés. Une réception est un nombre d’unités, jamais une seconde dépense. Un tarif extérieur en saillie ne couvre pas un interrupteur intérieur encastré. Conserver l’origine de chaque champ, le colis, la remise et le transport. Le calcul du montant signé intervient une fois par pièce. L’identité de la pièce et celle de la requête protègent deux risques différents.

La voie locale est limitée à cinq PDF synthétiques reproductibles. Rien n’est envoyé à un fournisseur. Le client ne décide ni de l’accès ni de l’état du contrôle documentaire. Les prix, les réceptions, les lignes de devis et les sources sont contrôlés par la base. L’élargissement à une entrée libre, à la photo ou à l’IA exigera une qualification distincte.

## 14 décembre 2026 · Déboursé TCE

La comparaison porte sur la quantité posée, avant pertes. Une boîte entamée est achetée entière. Les heures ne sont jamais recalculées sur les unités de réserve. Le prix du pot et la cadence de pose du lot peinture couvrent déjà les deux couches. La correction manuelle a un motif et ne réécrit pas le métré. Un écart ou un poste absent demande un arbitrage humain.

Le serveur conserve sous contrôle commercial les paramètres, les origines et les versions, sans écriture sur le devis et sans accepter un montant calculé par l’appelant. La référence du devis et celle des deux pièces autorisées font partie du contrôle de concurrence. L’interface ne propose pas de montant si la cote n’est pas confirmée. L’historique affiché est une fenêtre de lecture. Les versions antérieures sont conservées. Voir le [détail](docs/operations/DEVISIA_V16_TCE.md).

## 14 décembre 2026 · Mesures vérifiables et visualisation

Chaque pièce relie un identifiant de version, une empreinte, une page, une unité et un repère. La largeur fixe l’échelle. Une deuxième cote vérifie sa cohérence. Un écart admis par le contrôle n’étire jamais les murs. Les surfaces nettes ne valent que pour la face et la révision indiquées. Sans épaisseur mesurée, seul un volume nominal est affiché.

La reconstruction exige deux droits Plans existants et une permission commerciale indépendante fermée par défaut. La confirmation possède un arrêt distinct. Les corrections sont ajoutées par une fonction authentifiée, avec contrôle de révision et reprise de la même opération. Le lecteur de plans synthétiques est local. Les essais IFC sont isolés du chantier et aucun scénario ne transfère des métrés dans un devis. Le profil de développement à 73 versions ne remplace aucun profil de production.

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

## 14 décembre 2026 · Portée de la simulation intégrée

Le droit Vision, le droit Plans et la liste de pièces fictives sont cumulatifs. Le changement de finitions projette une géométrie locale fixe. L’autorisation de génération distante demeure distincte et fermée. Les prix de référence sont recalculés côté base. Les compteurs de simulation ne modifient aucune offre. L’historique n’est consultable que pour les pièces admissibles et les entreprises autorisées. Seul le super-administrateur peut lire les agrégats des deux centres.

### Archive du prototype initial · 13 décembre 2026 · Simulation V1.4

Les panneaux administratifs partagent un registre descriptif des six opérations et un calcul de référence en micro-USD. Aucune entrée commerciale ou fournisseur n’est activée. La branche ne crée ni route de génération, ni migration. Le HTML autonome utilise trois pièces fictives et une géométrie commune aux dessins. L’aperçu change sans coût. Seul l’enregistrement d’une variante affecte le compteur fictif de l’onglet. La politique de sécurité du fichier interdit les connexions réseau. Le [contrat du prototype](docs/operations/DEVISIA_V14_VISION.md) précise les limites de fidélité et les préalables à l’usage de dossiers réels.
