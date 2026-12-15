# Devisia V1.3.7 · Catalogue et matrice de départ

Le catalogue provient de la RPC `list_commercial_access_admin` après application locale des migrations sur les offres synthétiques de référence. Les 93 indicateurs historiques (31 clés × 3 offres) ont été rapprochés le 13 décembre 2026 avec les seules valeurs booléennes de production. Aucun écart. Aucune fiche client dans cet export.

**54 entrées, 12 réglables, 10 en lecture seule et 32 verrouillées.** Les trois colonnes indiquent l’inclusion brute de départ ou le socle fixe. Une coche historique sur une ligne verrouillée ne rend rien disponible. Une ligne en pilote privé nécessite un droit spécifique. Le mode, les dépendances, les permissions, les quotas et les arrêts globaux restent prioritaires. Le comparatif public exclut les libellés historiques redondants et les fonctions indisponibles.

| Catégorie | Fonction et identifiant | État | Starter | Business | Pro | Parent | Conditions et coût |
|---|---|---|---|---|---|---|---|
| Achats | Achats depuis les plans (`plans_purchasing`) | Pilote privé | — | — | — | plans_metres | Les prix internes restent soumis aux droits de l’entreprise.  |
| Achats | Dépenses de chantier (`purchase_tracking`) | Commercial | — | Oui | Oui | job_management | Requiert Suivi de chantier. Les rôles et restrictions financières restent applicables.  |
| Bibliothèques d’ouvrages | Bibliothèque d’ouvrages (`library_assemblies`) | Verrouillée | — | — | — | — | Capacité commerciale à qualifier.  |
| Devis | Devis (`quotes`) | Lecture seule | Oui | Oui | Oui | — | Les permissions sur les devis et les limites existantes s’appliquent.  |
| Devis | Duplication de devis (`quote_duplication`) | Lecture seule | Oui | Oui | Oui | — | Le devis d’origine et ses données sont conservés.  |
| Devis | Import de devis PDF (`quote_pdf_import`) | Verrouillée | — | — | — | — | Capacité commerciale à qualifier. AI Control Center après qualification |
| Devis | PDF et documents de devis (`quote_documents`) | Lecture seule | Oui | Oui | Oui | — | Les exports respectent les permissions du devis.  |
| Devis | Radar anti-oubli (`quote_gap_review`) | Verrouillée | — | — | — | — | Capacité commerciale à qualifier.  |
| Fournisseurs | Analyse de devis fournisseurs (`supplier_quote_analysis`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Fournisseurs | Analyse des factures fournisseurs (`supplier_invoice_analysis`) | Verrouillée | — | — | — | — | Capacité commerciale à qualifier. AI Control Center après qualification |
| Fournisseurs | Catalogue fournisseurs (`supplier_catalog`) | Verrouillée | — | — | — | — | Capacité commerciale à qualifier.  |
| Futurs modules ERP | Automatisation ERP (`erp_automation`) | Verrouillée | — | — | — | — | Module à qualifier.  |
| Futurs modules ERP | Gestion commerciale et CRM (`crm`) | Verrouillée | — | — | — | — | Module à qualifier.  |
| Futurs modules ERP | Matériel et engins (`equipment_management`) | Verrouillée | — | — | — | — | Module à qualifier.  |
| Futurs modules ERP | Tableaux de bord ERP (`erp_dashboards`) | Verrouillée | — | — | — | — | Module à qualifier.  |
| Gestion de chantier | Dossier chantier (`project_workspace`) | Lecture seule | Oui | Oui | Oui | — | Les permissions du dossier restent obligatoires.  |
| Gestion de chantier | Gestion des équipes (`team_management`) | Commercial | — | — | Oui | — | L’administration de l’entreprise reste obligatoire.  |
| Gestion de chantier | Planning et ressources (`job_scheduling`) | Verrouillée | — | — | — | — | Module à qualifier.  |
| Gestion de chantier | Pointage et saisie des heures (`time_tracking`) | Commercial | — | — | Oui | job_management + team_management | Requiert Suivi de chantier et Gestion des équipes. Les permissions de pointage restent applicables.  |
| Gestion de chantier | Suivi de chantier (`job_management`) | Commercial | — | Oui | Oui | — | Les opérations financières restent réservées aux rôles autorisés.  |
| Intelligence artificielle | Analyse de CCTP (`cctp_analysis`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Intelligence artificielle | Analyse de plans (`plan_analysis`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Intelligence artificielle | Analyse des risques (`risk_analysis`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Intelligence artificielle | Analyse documentaire distante (`plans_document_ai`) | Verrouillée | — | — | — | plans_metres | Fermé jusqu’à qualification et autorisation spécifiques. AI Control Center après qualification |
| Intelligence artificielle | Assistant conversationnel (`assistant`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Intelligence artificielle | Classification IA (`classification`) | Commercial | Oui | Oui | Oui | — | Modèle et consommation soumis au contrôle IA existant. AI Control Center |
| Intelligence artificielle | Classification automatique (`auto_classification`) | Lecture seule | Oui | Oui | Oui | — | La capacité opérationnelle se règle dans Classification IA. AI Control Center |
| Intelligence artificielle | Extraction IA des heures (`time_extraction`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Intelligence artificielle | Extraction de quantités assistée (`quantity_takeoff`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Intelligence artificielle | Extraction documentaire (`document_extraction`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Intelligence artificielle | Génération IA de devis (`quote_generation`) | Commercial | Oui | Oui | Oui | — | Modèle, quotas et plafonds soumis au contrôle IA existant. AI Control Center |
| Intelligence artificielle | IA avancée (`advanced_ai`) | Lecture seule | — | — | Oui | — | Les modèles se règlent dans le contrôle IA. AI Control Center |
| Intelligence artificielle | Recherche de matériaux (`material_research`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Intelligence artificielle | Relecture distante de plan (`plan_page_review`) | Verrouillée | — | — | — | plans_metres | Qualification distante requise. AI Control Center après qualification |
| Intelligence artificielle | Relecture et affinage IA (`quote_review`) | Commercial | Oui | Oui | Oui | — | Modèle et consommation soumis au contrôle IA existant. AI Control Center |
| Intelligence artificielle | Rédaction commerciale assistée (`commercial_writing`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Intelligence artificielle | Vision PDF (`plan_visual_pdf`) | Verrouillée | — | — | — | plans_metres | Qualification distante requise. AI Control Center après qualification |
| Intelligence artificielle | Vision images (`plan_visual_image`) | Verrouillée | — | — | — | plans_metres | Qualification distante requise. AI Control Center après qualification |
| Intelligence artificielle | Vision sur plans (`plan_vision`) | Verrouillée | — | — | — | plans_metres | Qualification distante requise. AI Control Center après qualification |
| Plans et métrés | Affinage depuis les plans (`plans_refinement`) | Pilote privé | — | — | — | plans_metres | Un métré doit être vérifié avant d’être repris dans un devis.  |
| Plans et métrés | Métrés automatiques locaux (`plan_auto_takeoff`) | Lecture seule | — | — | — | plans_metres | La capacité dépend de Plans & Métrés et de son mode.  |
| Plans et métrés | OCR local (`plan_local_ocr`) | Lecture seule | — | — | — | plans_metres | La capacité dépend de Plans & Métrés et de son mode.  |
| Plans et métrés | Plans & Métrés (`plans_metres`) | Pilote privé | — | — | — | — | Le scanner antivirus, les limites de stockage et les permissions du chantier restent obligatoires.  |
| Plans et métrés | Revue croisée de plans (`plan_cross_review`) | Verrouillée | — | — | — | plans_metres | Qualification commerciale requise.  |
| Rentabilité | Analyse IA de la rentabilité (`profitability_analysis`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Rentabilité | Analyse IA des coûts (`cost_analysis`) | Verrouillée | Oui | Oui | Oui | — | Qualification commerciale requise. AI Control Center |
| Rentabilité | Coûts internes du devis (`cost_engine_basic`) | Lecture seule | Oui | Oui | Oui | — | Droit de consultation existant. Les permissions sur les coûts et la lisibilité des devis historiques sont conservées.  |
| Rentabilité | Historique de coûts (`historical_cost_learning`) | Commercial | — | — | Oui | job_management | L’accès aux données historiques reste soumis aux permissions.  |
| Rentabilité | Rentabilité du chantier (`job_profitability`) | Lecture seule | — | — | Oui | job_management | La route financière dépend du suivi de chantier et des rôles autorisés.  |
| Stocks | Stocks et consommations (`inventory`) | Verrouillée | — | — | — | — | Module à qualifier.  |
| Visualisation 3D | Import BIM (`plan_bim_import`) | Verrouillée | — | — | — | plans_metres | Qualification commerciale requise.  |
| Visualisation 3D | Rendu d’architecture distant (`architectural_render`) | Verrouillée | — | — | — | plans_metres | Qualification distante requise. AI Control Center après qualification |
| Visualisation 3D | Rendus architecturaux (`plans_architectural`) | Verrouillée | — | — | — | plans_metres | Fermé jusqu’à qualification et autorisation spécifiques. AI Control Center après qualification |
| Visualisation 3D | Visualisation 3D (`plans_3d`) | Pilote privé | — | — | — | plans_metres | Le repère et les mesures doivent être validés.  |

## Évolution des dix droits en lecture seule

La V1.3.7 conserve ces dix entrées en lecture seule. La colonne « Réglage envisageable » définit ce qui pourrait devenir une option commerciale après vérification des contrats existants et des contrôles serveur. Les occasions de modifier ou d’exporter des données restent soumises aux permissions métier, notamment aux règles d’entreprise et de chantier.

| Entrée | Réglage envisageable | Consultation, modification et export à préserver |
|---|---|---|
| Devis (`quotes`) | Garder le droit socle. À terme, distinguer la création de nouveaux devis des opérations sur les devis existants si l’offre le permet. Qualifier séparément la duplication et la génération IA. | Conserver la lecture et les exports autorisés des devis existants. Traiter séparément la correction d’un brouillon existant et la modification des versions acceptées, qui reste encadrée par les règles métier. |
| Duplication de devis (`quote_duplication`) | Oui. Contrôler la création d’un nouveau brouillon par duplication, quelle que soit la route d’entrée, et traiter le rejeu d’une demande déjà effectuée. | Conserver le devis d’origine et les brouillons déjà créés, avec leurs droits habituels de lecture, modification et export. |
| PDF et documents de devis (`quote_documents`) | Envisager un droit distinct pour de futurs exports avancés une fois leurs formats et engagements définis. Garder l’export PDF standard des devis existants dans le socle. | Maintenir l’accès aux documents existants et aux PDF standards pour les utilisateurs habilités. Les exports destinés au client excluent les coûts internes. |
| Dossier chantier (`project_workspace`) | Garder le dossier existant dans le socle. Une future segmentation peut encadrer la création de nouveaux dossiers, avec un contrôle commun aux points d’entrée et une analyse des dépendances des devis. | Conserver les dossiers et pièces existants ainsi que leur consultation, correction et export selon les permissions actuelles. |
| Classification automatique (`auto_classification`) | Garder comme libellé historique. Piloter les nouvelles exécutions par le droit réglable Classification IA (`classification`) et ses quotas existants. | Conserver la classification déjà enregistrée. Les corrections manuelles et les exports suivent les droits propres à l’objet classé. |
| IA avancée (`advanced_ai`) | Garder comme indicateur historique. Une future opération IA peut recevoir son propre droit et sa propre politique. Le choix du modèle se pilote dans le contrôle IA. | Préserver l’accès aux sorties enregistrées selon les droits de leur objet. Les modèles et capacités de génération dépendent de la politique IA en vigueur. |
| Métrés automatiques locaux (`plan_auto_takeoff`) | Oui pour lancer de nouveaux calculs, sous réserve de Plans & Métrés et du mode qualifié. Vérifier la reprise d’une opération déjà acceptée. | Conserver les métrés enregistrés. Leur consultation, la correction manuelle et les exports dépendent des droits métier et de la politique d’accès au chantier et aux plans. |
| OCR local (`plan_local_ocr`) | Oui pour lancer une nouvelle reconnaissance, sous réserve de Plans & Métrés et du mode qualifié. | Conserver les résultats déjà enregistrés et les documents sources. Leurs consultation, correction et export dépendent des permissions et des règles documentaires applicables. |
| Coûts internes du devis (`cost_engine_basic`) | Garder le moteur de calcul et la lecture autorisée dans le socle. Réserver un éventuel réglage à de futures opérations à valeur ajoutée, par exemple une simulation distincte. | Conserver coûts, marges et historique. La consultation, la modification et l’export interne sont réservés aux rôles habilités. Les exports client excluent les coûts internes. |
| Rentabilité du chantier (`job_profitability`) | Garder les agrégats historiques accessibles aux rôles financiers habilités. Envisager un droit propre à de nouvelles captures ou à un export analytique avancé, sous réserve du Suivi de chantier. | Préserver les données de calcul, les rapports historiques et la correction autorisée de leurs données sources. Respecter les restrictions financières dans toute consultation et tout export. |

Une échéance commerciale arrête les opérations couvertes à partir de la date de fin. Les données restent conservées. Pour chaque future option, définir explicitement les règles de lecture, de modification et d’export des données antérieures ainsi que le traitement des opérations engagées. En cas de retrait d’une permission utilisateur, appliquer les règles d’accès métier dès le retrait, y compris pour un brouillon créé par cet utilisateur.

### Condition de livraison d’une nouvelle fonctionnalité

Avant de livrer une fonctionnalité commercialisable, enregistrer sa clé, son libellé, son état, ses dépendances et ses conditions dans le catalogue. Qualifier l’application du droit commercial côté serveur sur chaque point d’entrée concerné, en plus de la vérification des droits utilisateur et de l’isolation des entreprises. Couvrir les droits standards et personnalisés, les débuts, expirations et révocations, la conservation de l’historique, les exports et les opérations engagées. Une fonction absente ou dont les contrôles ne sont pas qualifiés reste verrouillée.

## Utiliser le Centre commercial

- **Offres** présente les droits standards de Starter, Business et Pro. Examiner l’impact avant confirmation et vérifier le maintien ou le retrait des droits acquis au besoin.
- **Entreprises** affiche le droit standard, le droit effectif et l’origine de ce dernier. Sélectionner une ou plusieurs fonctionnalités pour les accorder, les retirer ou revenir aux droits standards. Un avantage collectif encore applicable peut alors continuer à s’appliquer.
- **Avantages** permet de choisir les fonctionnalités, les entreprises ou les offres et la période. Les réglages couvrent notamment une semaine, un début programmé et une période sans expiration. Un avantage en cours peut être prolongé ou interrompu depuis sa fiche.
- L’aperçu indique le nombre d’entreprises concernées, les gains et pertes de droits et les changements de bonus. Jusqu’à 50 entreprises sont affichées. Le motif est obligatoire et l’**Historique** conserve la décision.

La navigation Administration affiche **Centre commercial**. Les liens existants vers `/admin/beta` restent valides. Côté client, **Mon abonnement** présente l’offre souscrite, les fonctionnalités disponibles et les avantages offerts avec leur date de fin.

## Bonus de générations IA

Le plafond initial est de **25 générations IA de devis supplémentaires cumulées actives par entreprise**. Les campagnes éligibles s’additionnent dans cette limite. Le serveur applique le plafond à la décision d’usage. L’activation d’un bonus laisse en vigueur les compteurs d’usage, les plafonds FinOps, l’arrêt d’urgence et les réservations atomiques.

Les modèles suivent l’offre souscrite. Starter utilise Luna exclusivement, Business a Terra comme niveau minimum et Pro utilise Sol exclusivement. Astra figure uniquement au catalogue administrateur. Un avantage fonctionnel ne déclenche ni facturation ni changement de modèle IA.

Pour rendre ce plafond administrable ultérieurement, prévoir une configuration serveur dédiée avec une borne maximale validée, des droits Super Administrateur, un aperçu des entreprises affectées et une trace d’audit. Tester les modifications concurrentes, la baisse du plafond et le traitement des réservations déjà engagées avant d’ouvrir ce réglage.

## Couverture du cahier maître

Le tableau situe les 22 modules dans le périmètre commercial. Une correspondance partielle ne qualifie jamais tout un module. Les fonctions futures demandent une implémentation et une vérification serveur avant de pouvoir être proposées.

| Module | Couverture de ce lot |
|---|---|
| 01 · CRM | Dossier existant. CRM complet verrouillé. |
| 02 · Saisie IA | Classification et relecture qualifiées. Modèle sous contrôle IA. |
| 03 · Chiffrage | Génération IA réglable. Coûts historiques en lecture seule dans la matrice. Devis, duplication et PDF conservés. Bibliothèque complète et radar verrouillés. |
| 04 · Cycle commercial | Devis existants conservés. Aucun droit de signature ajouté. |
| 05 · Chantiers | Suivi de chantier. Aucune promesse de génération automatique des tâches. |
| 06 · Pointage | Saisie des heures. |
| 07 · Salariés | Gestion des équipes dans le périmètre existant. |
| 08 · Planning | Planification avancée verrouillée. |
| 09 · Matériel | Parc matériel verrouillé. |
| 10 · Factures fournisseurs | Analyse verrouillée. |
| 11 · Matériaux | Historique des coûts en place. Catalogue fournisseur verrouillé. |
| 12 · Stocks | Gestion complète verrouillée. |
| 13 · Prévision d’achats | Préparation depuis les plans sous condition du parent. |
| 14 · Approvisionnements | Dépenses de chantier. Commandes fournisseurs complètes hors périmètre. |
| 15 · Rentabilité | Coûts et indicateurs existants. Aucune nouvelle fonction financière. |
| 16 · Direction | Tableaux de bord ERP verrouillés. |
| 17 · Facturation | Aucune ouverture. Phase financière 2 exclue. |
| 18 · Documents | Plans, affinage, 3D locale. Analyse distante et rendus fermés. |
| 19 · Automatisations | Moteur ERP verrouillé. Expiration vérifiée à chaque décision serveur. |
| 20 · Apprentissage | Historique de coûts. Aucun apprentissage externe activé. |
| 21 · Rapports | PDF du devis. Aucune nouvelle intégration externe. |
| 22 · Administration | Super Administrateur, accès commerciaux et audit. Aucune promotion de rôle utilisateur. |
