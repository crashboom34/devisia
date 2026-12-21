-- Priorité 5 : radar anti-oubli déterministe.
-- Le radar s'exécute dans le navigateur sur le devis déjà lisible par
-- l'utilisateur ; il n'ajoute ni table, ni donnée, ni appel d'IA. Cette
-- migration rend seulement l'entrée du catalogue disponible et modifiable,
-- sans l'ouvrir : le mode reste `closed` et aucune entreprise n'y accède avant
-- une décision passée par les RPC commerciales auditées.

update private.beta_features
set available = true,
    editable = true,
    description = 'Contrôler un devis avant envoi : doublons, prix nuls, travaux associés possiblement oubliés, exclusions absentes.',
    terms = 'Contrôles déterministes et indicatifs, sans IA. Aucune correction automatique ni garantie de conformité réglementaire.'
where feature_key = 'quote_gap_review'
  and mode = 'closed';
