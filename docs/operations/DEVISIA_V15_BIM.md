# Devisia V1.5 · Vérifier une maquette depuis le chantier

## Périmètre

Cette étude fonctionne uniquement dans le serveur de développement local avec le dossier synthétique **Maison des pins**. Elle ne modifie aucun devis. Elle reconstruit des objets depuis un relevé de segments et de cotes connus. La reconnaissance de fichiers arbitraires, l’édition d’un bâtiment professionnel et le calcul réglementaire de surface habitable restent hors périmètre.

Dans **Chantier → Plans → Maquette BIM**, lire la cote verticale du plan, contrôler la profondeur et la confirmer. Pivoter la maquette à la souris, au toucher ou avec les commandes de rotation. Passer en plan, afficher la toiture, sélectionner une baie ou son mur puis ouvrir la page de référence. L’inspecteur, son sélecteur et les formes de la vue sont utilisables au clavier. Une correction laisse la cote antérieure dans l’historique.

## Sources et échelle

- Les deux pages sont les PDF déterministes de [l’étude Vision](DEVISIA_V14_VISION.md). Leurs octets sont reconstruits localement. Le navigateur vérifie les deux SHA-256, l’ordre des pièces et l’empreinte des versions autorisées avant d’afficher l’étude. Il revérifie le fichier présenté dans le lecteur de Plans. Aucun téléversement, aucune URL de stockage ni image générée.
- Chaque objet porte un identifiant stable, la mesure, la version de pièce résolue par sa source et le niveau. Le repère métrique porte un ancrage, une translation et une rotation. L’axe X va vers l’est, Y vers le nord et Z vers le haut. Les coordonnées de la page PDF partent du bas à gauche. La conversion vers le repère du lecteur retourne l’axe vertical.
- Les 594 points horizontaux représentent 10,80 m. La cote indépendante lit 352 points, soit 6,40 m sur le plan, et 180,4 points, soit 3,28 m en façade. Tolérance de contrôle de 10 mm, bornes incluses. Une saisie de 6,411 m bloque la confirmation. Une correction à 6,405 m reste au journal avec un écart de 5 mm. Elle ne change ni l’échelle ni les quantités.
- La façade fournit les trois percements, l’allège, la hauteur libre de 2,80 m et le point haut de 3,28 m. Les épaisseurs de 20 cm pour les murs, 18 cm pour la dalle et 16 cm pour la toiture sont des hypothèses affichées. Les volumes des murs sont nominaux par segment, sans fusion des jonctions. Aucune composition d’acrotère ou de plénum n’est déduite des 48 cm de différence entre hauteur libre et point haut.

| Grandeur du témoin | Calcul indépendant | Valeur |
|---|---|---:|
| Emprise extérieure | 10,80 × 6,40 | 69,12 m² |
| Volume d’enveloppe à hauteur libre | 69,12 × 2,80 | 193,536 m³ |
| Mur sud brut | 10,80 × 2,80 | 30,24 m² |
| Trois ouvertures | 8,568 + 2,5228 + 4,806 | 15,8968 m² |
| Mur sud net | 30,24 − 15,8968 | 14,3432 m² |
| Ensemble des murs sur une face | 2 × (10,80 + 6,40) × 2,80 − 15,8968 | 80,4232 m² |
| Dalle basse nominale | 69,12 × 0,18 | 12,4416 m³ |

## Contrôles géométriques

Le moteur s’appuie sur le calcul d’aire et la scène volumique de Plans. Le cas général couvre murs, cloisons, ouvertures, pièces, niveaux, dalles, planchers et pans de toiture. L’inspecteur est dédié au niveau du témoin. Une source manquante, des unités contradictoires, une échelle incertaine, une filiation absente, un recouvrement, un contour ouvert ou une incohérence d’altitude interdisent la production du modèle. La confirmation porte sur le contrôle de l’échelle. Une quantité issue du modèle ne prend pas automatiquement la valeur d’un poste validé.

Les essais comprennent aussi un plan non orthogonal, une rotation et une translation, deux niveaux, une toiture inclinée, un contour concave répété en sens inverse et une jonction partielle sans sommet commun. Pour deux plans contigus, les altitudes sont comparées aux extrémités de leur contact, par interpolation. Les raccords et limites de baies utilisent 1 mm. Les écarts d’aire et de volume suivent le seuil du moteur Plans, maximum de 0,01 unité et de 0,1 %. Un profil de développement limite le contrôle quadratique à 2 048 primitives cumulées (arêtes des contours, murs et ouvertures), 256 sommets par contour et 50 diagnostics affichables. Il n’instaure aucun quota commercial.

Voir [le sous-ensemble IFC 4.3.2.0 et le second lecteur](DEVISIA_V15_IFC.md). Le laboratoire d’échange reste séparé des routes et de la base applicatives. Les seuls calculs du chantier sont déterministes, sans moteur IA, générateur d’images ou appel externe.

## Isolation et historique

- La migration additive `20261214130000_bim_workspace.sql` prolonge le profil Vision à 72 versions pour ce seul candidat. Le profil de production reste indépendant. Les trois offres démarrent fermées. Le centre commercial expose `plan_bim_reconstruction`, subordonné aux droits `plans_metres` et `plans_3d` et à l’interrupteur Plans. L’import BIM reste verrouillé et aucun droit d’export n’est créé.
- Deux arrêts techniques privés distinguent consultation et confirmation. Aucune attribution utilisateur, aucun projet et aucune pièce ne sont créés par la migration. Les jeux de démonstration sont limités aux bases jetables.
- Six tables privées avec sécurité par ligne, sans accès direct des rôles applicatifs. Deux fonctions authentifiées contrôlent le membre, l’entreprise, le chantier, la capacité effective et les sources. La confirmation vérifie les références ordonnées, la révision attendue, les millimètres et la clé d’opération. Le même essai après une perte de réponse ne crée pas une deuxième ligne. Les corrections sont cumulatives. La limite technique de 32 confirmations par défaut bloque une nouvelle entrée sans effacer l’historique.
- Les droits sont revérifiés côté serveur lors des requêtes. Le navigateur actualise aussi le dossier au retour sur l’onglet et toutes les 45 secondes quand il est visible. Un refus de lecture retire la vue. L’interface de développement exige une origine locale et une configuration Supabase locale, le commutateur de test dédié et la fermeture du vrai module Vision. Une compilation de production ne propose pas cette interface.

## Recette et livraison

Dans une copie de travail sans secret de production, suivre le job de qualification du dépôt. Les répétitions nécessitent PostgreSQL 17 sur la boucle locale avec les jeux synthétiques commerciaux puis Vision. La recette crée ses propres bases à partir du témoin Vision intact. Ne pas réutiliser une démonstration déjà modifiée pour le premier contrôle.

```sh
npm run typecheck
npm run lint
npm test -- tests/bim-geometry.test.ts tests/bim-maison.test.ts tests/bim-workspace.test.ts tests/bim-ifc.test.ts tests/plan-volume-model.test.ts --maxWorkers=1
python3 supabase/tests/bim-rehearse.py --port 55457 --suffix ci
```

La CI démarre ensuite un serveur local de développement avec `NEXT_PUBLIC_BIM_STUDY_ENABLED=true`. Elle exécute les parcours Vision et BIM sur leurs bases distinctes. Les séances synthétiques et le transport HTTP sont simulés. Les fonctions de l’étude s’exécutent sur PostgreSQL avec le rôle authentifié. La revue des captures porte sur le contenu applicatif. Le badge du serveur Next est masqué pour les captures normales après contrôle des erreurs JavaScript et React. Les captures d’échec conservent les diagnostics.

**Livraison de cette branche** en proposition distincte contre Vision. Aucun déploiement de ce profil sur le Worker de qualification ni sur celui de production. Une promotion demanderait notamment des pièces autorisées, une recette sur données représentatives, un contrôle des performances réelles et des limites Worker, la validation des échanges éventuels et un accord de production. Les mesures de la V1.3.8 ne sont pas transférables.

**Repli** en suspendant la confirmation puis la reconstruction et en fermant la seule capacité dédiée. En développement, désactiver son commutateur et revenir au candidat Vision déjà qualifié. Conserver pièces, journaux, versions et droits Plans antérieurs. Ne pas écraser une base ou supprimer une mesure.
