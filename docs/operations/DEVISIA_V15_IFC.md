# Devisia V1.5 · Échange IFC hors ligne

## Domaine de l’essai

Le profil `DEVISIA_BIM_V1_5_IFC4X3_ADD2` décrit un aller-retour synthétique entre deux fonctions TypeScript séparées. Il cible la [publication officielle buildingSMART IFC 4.3.2.0](https://standards.buildingsmart.org/IFC/RELEASE/IFC4_3/). Les signatures ont également été rapprochées du [dépôt de développement](https://github.com/buildingSMART/IFC4.3.x-development/tree/5d08761e63557bd3ded140139eede665ec31511c). Le second lecteur applique le schéma publié `IFC4X3_ADD2`. Les fichiers restent hors de l’application, des routes, du stockage de projets et des services externes.

Les longueurs sont exprimées en mètres, les surfaces en mètres carrés, les volumes en mètres cubes et les angles en radians. Une section de données STEP relie un projet, un site, un bâtiment et ses niveaux. Le profil couvre les éléments suivants.

| Objet du relevé | Représentation IFC |
|---|---|
| Pièce | `IfcSpace` |
| Mur ou cloison rectiligne | `IfcWall` |
| Percement rectangulaire | `IfcOpeningElement` et un `IfcRelVoidsElement` sur son mur |
| Dalle ou plancher | `IfcSlab` |
| Pan de toiture plan, pente possible | `IfcRoof` |
| Prisme | `IfcExtrudedAreaSolid` sur rectangle ou polygone fermé |
| Quantités | `IfcElementQuantity` et quantités de longueur, surface ou volume |

L’identifiant métier et le type déterminent un GUID stable pour l’étude. Le jeu `Pset_DevisiaExchange` conserve versions, calibration, contours dans le repère des feuilles et provenance. Le segment de mur suit la face extérieure. L’épaisseur se développe à sa gauche. Le volume de coupe dépasse les deux faces de 10 mm chacune pour réaliser le percement. Le volume du vide technique ne sert jamais de quantité à facturer.

## Contrôles et limites

L’import et l’export locaux admettent uniquement le modèle du rez-de-chaussée témoin et son cas synthétique d’essai à deux niveaux. Le contrôle final reconstruit ces références depuis les empreintes des deux PDF fixées dans le code et compare les champs du modèle. Un fichier qui se déclare compatible et fournit des mesures cohérentes d’un autre chantier est refusé. La variante à étage sert uniquement à l’essai de calcul et n’est pas une observation déduite des PDF du rez-de-chaussée. Les bornes de lecture ci-dessous sont des limites techniques préalables, pas une autorisation d’échanger d’autres dossiers.

L’export vérifie de nouveau le modèle contre les sources. L’import confronte la hiérarchie spatiale, les solides, les percements et les quantités avant de reconstruire les objets depuis leurs cotes. Une dérive de calibration, une ambiguïté géométrique ou une référence de niveau incohérente bloque le résultat. Ce rapprochement interne ne fournit ni signature de l’émetteur ni preuve d’authenticité d’un document externe.

| Limite | Valeur |
| --- | ---: |
| Taille | 8 Mio |
| Lignes | 60 000 |
| Longueur d’une ligne | 32 768 caractères |
| Entités | 50 000 |
| Sources / niveaux | 32 / 32 |
| Pièces / murs / ouvertures / plaques | 256 / 1 024 / 2 048 / 256 |
| Sommets par contour | 256 |
| Valeur absolue d’une coordonnée | 100 000 m |
| Profondeur maximale des placements imbriqués non résolus | 16 |
| Segments et ouvertures du contrôle topologique combinés | 2 048 |

Le profil de lecture est délibérément strict. Une entité non prise en charge bloque l’étude, hormis les entités de présentation `IfcColourRgb`, `IfcPresentationLayerAssignment`, `IfcPresentationStyleAssignment`, `IfcStyledItem`, `IfcSurfaceStyle` et `IfcSurfaceStyleRendering`. Chaque objet ignoré est signalé avec son numéro STEP. Deux identifiants STEP identiques sont interdits, même parmi les styles ignorés.

Les BRep, maillages généraux, courbes, profils composés, trous de plaque, matières, classifications, géoréférencement, unités impériales, équipements techniques, portes et fenêtres remplies ainsi que l’édition de fichiers de tiers restent hors du contrat.

## Qualification du 14 décembre 2026

Le témoin est la Maison des pins, reconstruit uniquement depuis les deux feuilles synthétiques. Le test écrit deux fois le même modèle en mémoire, vérifie l’identité des octets et des GUID, puis relit le texte produit. Les essais négatifs couvrent une relation de percement modifiée, une calibration incohérente, une quantité changée, un niveau détaché, un identifiant répété, une unité différente, un schéma ambigu, une taille excessive et une entité inconnue. Un second cas TypeScript comporte un étage, un plancher et une toiture de pente 25 %. Les extrémités hautes sont à 6,00 et 7,60 m.

[IfcOpenShell](https://docs.ifcopenshell.org/ifcopenshell-python/installation.html) `0.9.0.post1`, dans un environnement temporaire local isolé, contrôle indépendamment le premier cas. Aucune erreur de schéma ni de règle EXPRESS relevée. Les maillages de quatre murs, trois ouvertures, une dalle, une toiture et une pièce sont relus. Leurs volumes, l’unité, les trois relations de percement et les dix boîtes englobantes en coordonnées mondiales sont vérifiés. Ces résultats valent pour le témoin. Une interopérabilité générale reste à qualifier.

## Commandes de répétition

Choisir un nouveau répertoire de preuves externe au dépôt. L’écriture des fichiers de preuve est exclusive. Le second lecteur reste facultatif pour la compilation et ne fait pas partie des dépendances de Devisia.

```powershell
if (-not $env:DEVISIA_NODE) { throw 'DEVISIA_NODE doit désigner Node 22.' }
if (-not $env:DEVISIA_IFC_EVIDENCE_DIR) { throw 'Répertoire de preuve hors dépôt requis.' }
if (-not $env:DEVISIA_IFCOPENSHELL_PYTHON) { throw 'Python isolé avec IfcOpenShell requis.' }

& $env:DEVISIA_NODE node_modules\vitest\vitest.mjs run tests/bim-ifc.test.ts
if ($LASTEXITCODE) { throw 'Échec de la lecture TypeScript.' }

& $env:DEVISIA_IFCOPENSHELL_PYTHON `
  scripts\bim\ifc-external-verify.py `
  (Join-Path $env:DEVISIA_IFC_EVIDENCE_DIR 'maison-des-pins.ifc') `
  --output (Join-Path $env:DEVISIA_IFC_EVIDENCE_DIR 'ifcopenshell-validation.json')
if ($LASTEXITCODE) { throw 'Échec du lecteur indépendant.' }
```
