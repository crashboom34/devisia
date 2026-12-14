# Devisia V1.3.8 — séparation des quotas et octroi pilote

État local du 14 décembre 2026. Ce document prépare une correction additive et un octroi futur. Il n’autorise ni migration, ni changement de droit, ni écriture de production.

## Verdict métier

La colonne historique `subscription_tiers.max_projects_per_month` ne représente pas un plafond de dossiers chantier fiable. La migration `20260218212153` la décrit et l’affiche comme le nombre de devis mensuels. La réservation commerciale `reserve_monthly_estimate_slot_for_organization` l’utilise comme quota de générations IA par auteur, toutes ses entreprises réunies. Pour Pro, la valeur sentinelle `999999` est ramenée au `fair_use_limit` existant, soit 400 sur le profil connu.

La migration `20261214110000` réutilisait cette même colonne et un compteur historique pour refuser des insertions dans `projects`. Un auteur pouvait ainsi perdre la création manuelle de chantier dans toutes ses entreprises alors qu’il s’agissait d’une limite de devis IA.

La correction additive `20261214113000_workspace_project_quota_separation.sql` conserve :

- l’auteur et l’horodatage imposés par le serveur ;
- le verrou transactionnel mensuel par auteur ;
- le comptage des lignes réellement insérées, y compris les lots ;
- l’absence de consommation sur `ON CONFLICT DO NOTHING` ;
- le suivi agrégé par auteur entre ses entreprises ;
- l’isolation des entreprises et les politiques existantes.

Elle retire seulement le refus commercial des chantiers. Le compteur chantier devient informatif et renvoie `limit=-1`, `remaining=-1`, `has_reached_limit=false`. Une suppression ne diminue pas le nombre de créations enregistrées. Les réservations IA, les compteurs d’abonnement, les budgets, les bonus commerciaux, les tarifs et les migrations déjà appliquées ne changent pas.

Le correctif verrouille les écritures sur les chantiers sans attendre. Il vérifie la fonction, le câblage et le corps des trois déclencheurs, y compris le contrôle d’appartenance à l’entreprise. Il s’arrête si l’état privé créé à 70 contient une ligne qui pourrait mélanger compteur IA et chantiers. Conserver cet état pour expertise. Les insertions du rôle délégué sont aussi suivies pour leur auteur. Les lignes existantes sont comptées au premier enregistrement du mois. Les créations déjà supprimées avant ce premier enregistrement ne sont pas reconstituées.

## Conséquence multi-entreprise

Le quota IA reste par auteur et par mois UTC, toutes entreprises réunies. Il n’est pas multiplié par le nombre d’entreprises ou de membres. Les bonus commerciaux d’une entreprise restent réservés atomiquement et ne deviennent pas un avantage personnel réutilisable ailleurs.

Exemples sur les valeurs existantes, sans création d’un nouveau plafond :

| Offre connue | Générations IA mensuelles de base | Exemple A + B | Créations de chantiers A + B |
| --- | ---: | --- | --- |
| Starter | 10 | 6 + 4 consomment les 10 places de l’auteur | 7 + 8 = 15, suivies mais non refusées |
| Business | 30 | 18 + 12 consomment les 30 places de l’auteur | 12 + 23 = 35, suivies mais non refusées |
| Pro | 400 de fair use avec la configuration connue | 250 + 150 consomment les 400 places de l’auteur | 300 + 250 = 550, suivies mais non refusées |

La lecture des deux environnements le 14 décembre 2026 confirme les bases 10, 30 et 999999, avec une limite interne effective de 400 pour Pro. Les enveloppes IA sont respectivement de 0,50, 2 et 6 USD. Le champ de maximum de devis par chantier vaut 999 pour chaque offre. Les protections par requêtes, jetons et budget global restent distinctes. Les exemples ci-dessus illustrent le décompte et ne mesurent aucune consommation réelle.

## Libellés corrigés

`max_projects_per_month` garde son nom de colonne pour compatibilité. L’administration le présente désormais comme « Générations IA de devis par mois ». Le simulateur d’offre parle aussi de générations IA. Le tableau de bord présente le nombre de chantiers créés ce mois comme un suivi sans plafond commercial. Le formulaire de chantier ne fait plus dépendre l’insertion d’un précontrôle commercial client ; la base conserve le contrôle d’identité et de destination.

## Plan d’octroi permanent des trois outils au pilote

Les clés sont `workspace_search`, `workspace_favorites` et `workspace_shortcuts`. Les quatre droits historiques à préserver sont `plans_metres`, `plans_refinement`, `plans_purchasing` et `plans_3d`.

L’octroi futur passe uniquement par `preview_commercial_change_admin` puis `apply_commercial_change_admin`. Aucun `INSERT`, `UPDATE` ou `DELETE` direct n’est prévu. Chaque application verrouille la révision commerciale ; il faut refaire un aperçu frais après chaque changement et ne jamais réutiliser un jeton.

1. Vérifier la cible, le registre à 71, le rôle Super Administrateur et l’identifiant exact de l’entreprise pilote. Lire l’état commercial agrégé avant changement. Consigner les quatre droits historiques, les trois modes, les bénéficiaires des trois outils et les empreintes des offres et quotas.
2. Pour chaque outil, préparer puis confirmer un changement `type=mode`, `mode=beta`. Ce mode n’accorde rien aux autres entreprises.
3. Préparer un seul changement `type=override`, limité à l’entreprise pilote, avec les trois `feature_keys`, `effect=allow` et sans `expires_at`. Vérifier que l’aperçu annonce une seule entreprise et exactement trois activations.
4. Confirmer avec un motif explicite. Relire l’accès effectif, les trois lignes sans expiration et les trois événements `access_granted`.
5. Vérifier que les quatre anciens droits du pilote sont identiques, que les autres entreprises n’ont gagné aucun des trois outils, et que matrices d’offres, quotas IA, budgets et tarifs sont inchangés.

Forme des changements, avec une cible à remplacer après contrôle humain :

```json
{"type":"mode","feature_key":"workspace_search","mode":"beta"}
{"type":"mode","feature_key":"workspace_favorites","mode":"beta"}
{"type":"mode","feature_key":"workspace_shortcuts","mode":"beta"}
{"type":"override","organization_id":"TARGET_ORGANIZATION_UUID","feature_keys":["workspace_search","workspace_favorites","workspace_shortcuts"],"effect":"allow"}
```

Le repli utilise la même double confirmation avec `effect=reset` pour la cible. Fermer ensuite les trois modes par les RPC auditées seulement si aucune autre décision commerciale ne les utilise. Les préférences restent stockées mais ne confèrent plus d’accès.

## Ordre et garde de livraison

Le profil proposé est `candidate_workspace_v1_3_8_quota_separated`, avec 71 versions. Il reprend strictement le profil à 70 et ajoute uniquement `20261214113000`. La migration 70 n’est ni modifiée ni rejouée. Sur une cible autorisée, appliquer la migration 71 avant le frontend qui retire les messages de plafond chantier.

L’isolat à 70 accepte uniquement le complément après contrôle. Pour la production à 64, exiger une autorisation de la séquence complète de sept migrations et une sauvegarde fraîche restaurée. Effectuer l’ensemble dans une transaction testée, pendant la suspension des écritures. Au moindre refus revenir au point de départ. Après validation, ne pas effacer de lignes pour simuler un retour arrière. Vérifier les droits, les compteurs et les offres avant la réouverture.
