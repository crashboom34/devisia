# V1.7 · Pièces fournisseurs et réception du poste électrique

## Ce que l’on peut essayer

Dans la fiche **Maison des pins → Chiffrage → Fournisseurs**, accéder au comparateur, aux originaux puis au journal. Le devis accepté DEV-TCE-001 v1 reste en lecture seule. La ligne EL-01 concerne 21 interrupteurs simples, blancs, 10 AX, à encastrer. Les prix proviennent de documents d’exercice. L’aperçu n’engage ni commande ni dépense.

| Pièce | Périmètre | Après remise | Port | HT | TVA | TTC |
|---|---|---:|---:|---:|---:|---:|
| Offre NE-2601 | 3 boîtes de 10 à 48 €, remise de 5 % | 136,80 € | 6 € | 142,80 € | 28,56 € | 171,36 € |
| Offre SA-804 | 21 unités à 6,45 €, remise de 2,5 % | 132,06 € | 7,50 € | 139,56 € | 27,91 € | 167,47 € |
| Offre SA-809 | 21 appareils extérieurs IP55 | 105 € | 0 € | 105 € | 21 € | 126 € |
| Facture NE-F312 | 2 boîtes livrées sur NE-2601 | 91,20 € | 6 € | 97,20 € | 19,44 € | 116,64 € |
| Avoir NE-A47 | Retour d’une boîte facturée sur NE-F312 | −45,60 € | 0 € | −45,60 € | −9,12 € | −54,72 € |

Pour les quantités indiquées, **SA-804 coûte 3,24 € HT de moins**. Le carton se compare sur la quantité réellement achetable. Ses neuf unités supplémentaires expliquent pourquoi un prix unitaire livré inférieur peut coûter davantage au total. Ne pas compter les interrupteurs en saillie dans le besoin encastré. L’historique identifie néanmoins leur référence séparée, EL-55.

Le moteur calcule en centimes et points de base, avec des intermédiaires entiers de précision arbitraire. Il arrondit le montant de la ligne après remise au centime le plus proche, demi-centime vers le haut, ajoute le transport une seule fois puis arrondit la TVA de la pièce. Pour SA-804, les 13 545 centimes bruts donnent 13 206,375 centimes après remise, arrondis à 13 206. Le transport amène le coût à 13 956 centimes. Le montant de l’avoir est positif sur la pièce source. Le signe est appliqué une fois au rapprochement.

## Vérification humaine

1. Consulter **Offres**. Examiner le prix et la couverture. SA-809 est écartée pour incompatibilité de pose.
2. Choisir **Vérifier SA-804**. Le lecteur recalcule la taille et l’empreinte des octets, puis PDF.js affiche l’original sur une page et vérifie les vingt champs visibles. La liste sous le PDF indique pour chacun la ligne et la valeur d’origine. Agrandir la page au besoin. Essayer 6,44 puis 6,45 et cocher la confirmation. Seul le prix correspondant au justificatif permet de valider.
3. Vérifier la facture. Saisir 20 unités réceptionnées. Ouvrir la réception pour constater 97,20 € HT et une unité manquante. Les offres n’ont produit aucune dépense.
4. Vérifier l’avoir avec un retour de 10 unités. Le serveur exige la facture préalable. Après rapprochement, il reste **10 unités reçues, 11 manquantes, 51,60 € HT, 10,32 € de TVA et 61,92 € TTC**. Ni la réception ni le retour n’ajoutent une seconde charge.
5. Contrôler le journal après rechargement. Les prix bruts sont identifiés par référence, conditionnement, date, nature, pièce et fournisseur. Filtrer par fournisseur. L’avoir corrige une facture et ne devient pas un nouveau tarif. Les documents déjà approuvés restent consultables. Un refus ou un désaccord appelle la relecture du justificatif. Laisser la pièce en attente si le doute persiste.

## Contrat et sécurité

Le client est exclusivement chargé en développement sur origine et cible Supabase en boucle locale, avec `NEXT_PUBLIC_SUPPLIER_STUDY_ENABLED=true` et sans vision réelle. Aucun endpoint d’import libre, appel IA, fournisseur distant ou export de coût. Les PDF sans date de génération sont reproduits par le [générateur borné](../../lib/suppliers/sheets.ts). Le lecteur refuse tout fichier extérieur aux cinq empreintes. C’est une lecture de formulaires synthétiques, sans OCR. Il n’existe pas de chemin de traitement d’un document professionnel dans cette version.

La [migration](../../supabase/migrations/20261214150000_supplier_analysis.sql) ajoute `supplier_analysis`, configurable au centre commercial et fermée à l’installation. Le profil de test `candidate_supplier_v1_7_analysis` compte 75 migrations. Les règles Plans, BIM et TCE du cas témoin, le rôle de responsable de l’entreprise et le droit fournisseur restent soumis au serveur. Les paramètres privés de lecture et d’écriture sont indépendants. Aucun nouveau plafond commercial. Les cinq décisions correspondent au corpus admissible, une par pièce. Le service authentifié ne peut pas toucher directement aux quatre tables privées sous RLS.

- `get_supplier_workspace` fournit le périmètre, la version, les sources et les décisions. Le client reconstruit les documents attendus et vérifie le rattachement au chantier, le besoin et l’empreinte d’ensemble.
- `approve_supplier_document` relit les droits, la version, le statut du devis et les sources verrouillées. Il vérifie le montant et les unités signées, les doublons par empreinte et identité de pièce, le lien facture-avoir et l’unicité de la requête. Une confirmation perdue se vérifie avec la même clé, puis par relecture du journal. Un même numéro chez deux fournisseurs différents est admis.
- Une source en quarantaine ou invalidée ne peut pas alimenter le journal. La [fixture](../../supabase/tests/supplier-fixture.sql) passe par la file Plans avec métadonnées Storage uniquement et verdicts simulés, sans transfert d’octets. Les PDF complets restent des exemples reproductibles embarqués. Ce montage ne qualifie ni l’accès à de futurs justificatifs réels dans Storage ni une ingestion antivirus connectée.

## Reproduction et repli

Sur une cible PostgreSQL 17 locale jetable au port 55457, exécuter les préparations commerciale, Vision, BIM et TCE dans l’ordre du [workflow](../../.github/workflows/qualification.yml). Le gabarit TCE doit être intact. Le répertoire de preuves externe doit être neuf. Les exemples ci-dessous utilisent les variables du job de test.

```sh
python3 supabase/tests/supplier-rehearse.py --port 55457 --suffix ci --evidence-dir "$RUNNER_TEMP/supplier-database"
node node_modules/vitest/vitest.mjs run tests/supplier-*.test.ts
SUPPLIER_PROJECT_EVIDENCE="$RUNNER_TEMP/supplier-project" node tests/supplier-project.e2e.mjs http://127.0.0.1:3114
```

Le navigateur vérifie 1 440 et 390 px avec un transport synthétique. Les deux RPC s’exécutent sous le rôle authentifié. Le [scénario](../../tests/supplier-project.e2e.mjs) couvre le zoom, le contrôle du justificatif, la correction avant validation, l’ordre des pièces, la perte de réponse, les quantités, le filtrage, le retrait d’accès et l’absence de coût interne dans l’onglet commercial. Une nouvelle exécution complète nécessite un autre clone vierge.

**Repli.** Fermer d’abord les écritures. En cas d’incident de confidentialité, fermer aussi la lecture et suspendre la capacité. Les décisions ne sont pas supprimées. Revenir au frontend V1.6 et à la saisie manuelle. Vérifier les lignes du devis, les droits précédents et l’intégrité du journal avant toute réouverture.

**Avant toute extension.** Qualifier un dépôt documentaire propre aux pièces d’achat avec des droits au moins aussi stricts que ceux des prix, les fichiers hors chantier, les formats réels, la correction auditée, les documents à plusieurs lignes, la TVA variable, le traitement des écarts et les quotas de plateforme. Les limites techniques du lecteur sont une page, cinq originaux et 8 192 octets par pièce. Aucun modèle d’IA, paiement, écriture de stock, comptabilisation, émission de facture ou mise en production n’est autorisé par cette étude.
