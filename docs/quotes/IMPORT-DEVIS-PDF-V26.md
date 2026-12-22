# Import d’anciens devis PDF (V2.6, priorité 6)

## Objet

Une entreprise reprend un ancien devis PDF dans un projet. Devisia en crée un **devis brouillon**, que l’auteur relit avant tout envoi. L’import ne fait appel à **aucune IA**.

## Parcours

1. Dans l’onglet Devis ou Chiffrage d’un projet, un administrateur choisit « Importer un devis PDF ». Il faut aussi que le droit `quote_pdf_import` soit ouvert.
2. Le navigateur lit le texte du PDF avec `pdfjs-dist`. **Le fichier ne quitte pas l’appareil.** Il est accepté jusqu’à 10 Mo et 20 pages.
   - Un fichier qui n’est pas un PDF est refusé.
   - Un PDF sans texte, par exemple scanné, est refusé avec un message explicite. La lecture OCR des devis scannés n’est pas couverte.
3. L’analyse déterministe (`lib/quote-pdf-import.ts`) :
   - regroupe les fragments en lignes et ignore l’en-tête de l’entreprise placé avant le tableau, ainsi que les mentions légales ;
   - reconnaît les lots : « LOT », « Chapitre », titres numérotés ou en majuscules ;
   - lit pour chaque ouvrage la désignation, la quantité, l’unité, le prix unitaire HT, le total HT et, s’il est présent, le taux de TVA ;
   - lève l’ambiguïté des espaces de milliers (« 3 120,00 ») par le contrôle quantité × prix = total ;
   - rattache une ligne de suite à la description de l’ouvrage qui la précède ;
   - relève dans le récapitulatif le total HT imprimé, les taux de TVA et la présence d’une remise.
4. L’utilisateur relit chaque ligne. Il peut l’exclure, corriger sa désignation, sa quantité, son unité ou son prix, renommer les lots et choisir la TVA par défaut. Chaque ligne affiche un statut :
   - **Contrôlée** : quantité × prix redonne le total imprimé, à l’arrondi du prix unitaire près.
   - **À vérifier, écart** : le total imprimé ne correspond pas.
   - **À vérifier, déduite** : seul un montant est imprimé, la quantité est supposée égale à 1.
5. Le total recalculé est comparé au total HT imprimé : concordant, écart chiffré ou total absent.
6. « Créer le devis brouillon » appelle la RPC `import_pdf_quote`. Le devis s’ouvre ensuite dans l’onglet Devis.

## Règles financières

- Le client n’envoie que les désignations, quantités, unités, prix unitaires HT et taux de TVA. **Le serveur recalcule chaque montant** avec les arrondis de `private.validate_authenticated_quote_totals`, soit `round(q × pu, 2)` puis `round(HT × taux / 100, 2)`. Il ignore tout montant ou coût reçu.
- Le devis créé n’a **aucun coût interne**. Le trigger existant crée des lignes de coût « non réparties » : la marge reste non calculable jusqu’à la saisie des coûts.
- La remise imprimée n’est pas reprise. L’interface le signale ; l’utilisateur l’ajoute dans l’éditeur.
- Le client et l’adresse du chantier viennent du projet, jamais du PDF.
- Le devis est un brouillon inactif (`quote_status = 'draft'`, `is_active = false`) : il ne remplace aucun scénario.
- L’import ne consomme pas le quota mensuel de devis, qui concerne la génération par IA. Le compter ou non relève d’une décision du propriétaire.

## Base de données

Migration additive `20261221150000_quote_pdf_import.sql` :

- **Catalogue** : l’entrée `quote_pdf_import` devient `available` et `editable`, mais **reste en mode `closed`**. Son coût IA est retiré, car l’import n’en a pas.
- **RPC** : `public.import_pdf_quote(p_project_id, p_import_id, p_title, p_categories, p_source)`, en `SECURITY DEFINER` avec `search_path` vide.
  - **Accès** : administrateur de l’entreprise du projet et droit `quote_pdf_import` ouvert. Sinon, ou pour le projet d’une autre entreprise, l’appel est refusé avec `42501`.
  - **Idempotence** : `p_import_id` devient l’identifiant du devis. Un rejeu identique renvoie le même devis. Une réutilisation avec un autre titre, d’autres lignes ou une autre source est refusée avec `23505` : l’empreinte du contenu est gardée dans `estimate_data.requestSha256`.
  - **Validation stricte** (`22023`) :
    - de 1 à 40 lots, de 1 à 300 lignes par lot, 500 lignes au plus ;
    - textes bornés ;
    - quantité dans ]0 ; 1 000 000] avec 4 décimales au plus, prix dans [0 ; 10 000 000] avec 4 décimales au plus ;
    - TVA parmi 0, 2,1, 5,5, 10 et 20 % ;
    - types JSON exacts.
  - **Provenance** dans `estimate_data` : `origin = 'pdf_import'`, nom du fichier, nombre de pages, empreinte SHA-256 et total HT imprimé.
  - **Droits** : `anon` n’a pas le droit d’exécuter la fonction.
- **Profil de garde** : `candidate_quote_pdf_import_v2_6`, soit les 71 versions de production plus `20261221150000`.

## Exposition

- L’entrée n’apparaît qu’aux administrateurs disposant du droit `quote_pdf_import`. Ce droit est fermé : **aucune entreprise n’y accède sans ouverture commerciale**.
- La RPC refuse toute demande hors de ce périmètre, même appelée directement.

## Limites connues

- Les PDF scannés ou à texte vectorisé ne sont pas lus.
- Les mises en page très atypiques peuvent mal se lire : colonnes inversées, prix unitaire absent, quantités en toutes lettres. Elles produisent des lignes à vérifier ou absentes, que le rapprochement avec le total imprimé fait ressortir.
- Les lignes d’options, de variantes ou de sous-totaux non titrés « Total » peuvent être lues comme des ouvrages. La relecture permet de les exclure.

## Vérifications

- `tests/quote-pdf-import.test.ts` : lecture des montants, regroupement, lignes, analyse d’un devis complet, préparation et rapprochement.
- `tests/quote-pdf-import-db.test.ts` (PGlite) : catalogue, droits et isolation entre entreprises, recalcul, coûts générés, idempotence, refus.
- `tests/quote-pdf-import.e2e.mjs` : PDF synthétiques générés par le test, en navigateur réel.
  - Refus d’un fichier non PDF et d’un PDF scanné.
  - Relecture : deux lots, une ligne de suite, une page 2, une remise signalée, une ligne en écart et une ligne déduite.
  - Correction de l’écart jusqu’au total concordant, refus d’une désignation vide, charge envoyée sans montant ni coût.
  - Mobile à 390 px sans débordement, avec des cibles tactiles de 44 px.
  - Entrée masquée quand le droit est fermé.
