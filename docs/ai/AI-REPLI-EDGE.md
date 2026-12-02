# Fermeture des anciens chemins IA et repli Edge

État relevé le 2 décembre 2026. Cette procédure ne vaut pas autorisation de
production. Elle complète le runbook principal et conserve l'arrêt d'urgence
actif pendant toute la fenêtre.

## Décision actuelle

**NO GO pour la production.** La fonction `llm-proxy` v6 est active dans le
projet Supabase de production, mais son paquet ne peut pas être téléchargé par
l'API de gestion. Supabase répond que les métadonnées du déploiement sont
incomplètes. Le dernier fichier connu dans Git précède cette version et appelle
OpenAI ou OpenRouter directement. Il ne constitue pas un paquet de retour
acceptable.

Écraser `llm-proxy` avec la réponse de maintenance ferait perdre le seul
déploiement v6 connu. Le tableau de bord Supabase ne fournit pas de gestion de
versions ni de retour arrière pour les modifications Edge. La fenêtre reste
donc bloquée jusqu'à l'obtention et l'empreinte du paquet exact, ou jusqu'à la
validation d'un filtrage amont qui couvre aussi l'URL Supabase directe.
[Éditeur Edge et absence de retour arrière](https://supabase.com/docs/guides/functions/quickstart-dashboard)

## Inventaire de production en lecture seule

| Fonction | Version | Empreinte disponible | Appel fournisseur observé dans la source disponible | Décision |
| --- | ---: | --- | --- | --- |
| `generate-estimate` | 41 | `90c6a9c5…816142` | OpenRouter direct | remplacer par le candidat après fermeture |
| `refine-project` | 6 | `359ce996…b0cb6` | OpenRouter direct | remplacer par le candidat après fermeture |
| `regenerate-estimate` | 11 | `2ae09074…02560` | délègue à `generate-estimate` | remplacer par le candidat après fermeture |
| `llm-proxy` | 6 | indisponible | blob Git historique `ed1d316e…52f00b9d7246` vers OpenAI/OpenRouter | blocage de livraison |
| `get-user-ai-model` | 4 | `d3a48f7a…2af6` | aucune sortie fournisseur | hors lot, conserver |
| `finalize-estimate` | 4 | `5b51452f…13d9` | calcul déterministe | hors lot, conserver |

`admin-ai-control` n'est pas encore déployée en production. L'inventaire a été
obtenu sans invoquer les fonctions et sans lire de secret.

Les paquets exacts restitués par l'API Management pour `generate-estimate` v41,
`refine-project` v6 et `regenerate-estimate` v11 ont été conservés hors Git,
octet pour octet, avec un reçu privé contenant leurs empreintes Supabase et les
empreintes SHA-256 de chaque fichier. `llm-proxy` v6 reste le seul paquet absent.

## Réponse de maintenance

Le fichier versionné
[`scripts/release/edge-maintenance/index.ts`](../../scripts/release/edge-maintenance/index.ts)
retourne toujours HTTP 503 avec le code `ai_maintenance`. Il n'accède ni à
l'environnement, ni à la base, ni au réseau. Il accepte les méthodes et en-têtes
CORS usuels pour que le frontend obtienne une erreur exploitable pendant la
fenêtre.

La répétition locale utilise l'image officielle déjà qualifiée
`supabase/edge-runtime:v1.79.2`, un réseau sans sortie et aucun secret
fournisseur. Elle doit établir les points suivants avant chaque fenêtre réelle.

- les quatre noms historiques répondent 503 sans authentification lorsque la
  vérification JWT est désactivée dans le banc isolé ;
- avec la vérification JWT active, une identité synthétique valide atteint la
  même réponse 503 et une identité absente est refusée par la passerelle ;
- aucune variable `OPENAI_*`, `OPENROUTER_*` ou clé Supabase n'est présente ;
- le conteneur ne possède aucune route vers Internet ;
- les quatre points d'entrée du candidat démarrent avant le passage aux
  réponses de maintenance ;
- aucun service de base de données n'est joint par le banc.

### Contrôle local intermédiaire du 2 décembre 2026

En attendant la disponibilité du store de l'image officielle, le fichier
versionné a été importé sans modification par Deno. Le banc n'autorisait que
`127.0.0.1:55225`. Douze appels directs ont été effectués : quatre slugs,
chacun en GET anonyme, POST avec une identité synthétique et OPTIONS CORS. Les
douze réponses contenaient HTTP 503, `ai_maintenance`, `Cache-Control:
no-store`, `Retry-After: 300` et l'origine CORS `*`. L'écoute a ensuite été
fermée et contrôlée absente.

Ce contrôle est **PARTIEL** : il qualifie le handler exact et son absence de
sortie réseau, mais ne remplace ni le démarrage du candidat ni le rejeu sous
`supabase/edge-runtime:v1.79.2` décrit ci-dessus.

### Répétition officielle isolée du 2 décembre 2026

La répétition complète a ensuite été exécutée dans une VM privée, dans le store
Podman dédié `/var/tmp/devisia-edge-store-20261202`. Aucun conteneur de
restauration ni aucun port de QA n'a été utilisé.

- Image de base officielle : ID
  `90ae561d609cc42b584dd1ca4c1671de151113e30d72c37e39696289753a7b9e`,
  digest
  `sha256:23766e9bd4c8f4883897e72bae42208d52924fa9002ee96797b93ea3d584929d`.
- Candidat : sources exactes du SHA
  `a85d4ae07417a7be9a4be096a97fa019625820cb`, lock Deno
  `14bc6a4a230d17d856baf96a25aea287b414c1d6e6bddde3e2423f1a26855cb5`.
- Le préchargement a servi à résoudre les imports JSR/npm, sans secret ni URL
  Supabase. Seuls des préflights ont été invoqués ; aucun chemin métier ou
  fournisseur n'a été exécuté. Le cache local a été figé sur l'image dérivée
  `f2ff78c3…c37795fe`, étiquetée avec le digest de base, le SHA candidat et
  l'empreinte du lock.
- Avec `--network none`, les OPTIONS de `admin-ai-control`,
  `generate-estimate`, `refine-project` et `regenerate-estimate` ont tous
  répondu HTTP 200. Le candidat a ensuite été arrêté explicitement ; le code
  de sortie 15 correspond au signal d'arrêt attendu.
- Le repli a démarré depuis l'image officielle brute, toujours avec
  `--network none`. Pour chacun des quatre slugs historiques, GET anonyme, POST
  avec identité synthétique et OPTIONS ont retourné HTTP 503,
  `ai_maintenance`, `Cache-Control: no-store`, `Retry-After: 300` et CORS `*` :
  12 cas sur 12 conformes.
- Les quatre copies du handler avaient la même empreinte
  `0a2412e3c4b97e0536fbca4d281e977a5c58807f276d216ced71f156bddbaafe`.
  La table de routage ne contenait aucune route et une connexion vers
  `1.1.1.1:443` a échoué avec `Network is unreachable` dans les deux phases.
- Les environnements ne contenaient que les variables standards du conteneur
  et `EDGE_RUNTIME_PORT`. Aucun secret fournisseur, jeton Supabase ou URL de
  base n'était présent. Les requêtes candidat étaient des préflights et le
  handler de maintenance n'a aucun accès base/réseau : aucune interaction DB ou
  fournisseur n'a donc été exercée.

Les conteneurs de préchargement, candidat et repli ont tous été arrêtés en fin
de répétition. Cette preuve reste locale et ne lève pas le **NO GO** lié à
`llm-proxy` v6.

## Préparation obligatoire de la fenêtre

Dans un dossier opérateur neuf, avec Supabase CLI v3 épinglée, télécharger et
empreindre chaque fonction avant toute modification.

```text
supabase functions list --remote=fwuwzoxanrmsobwfnbxe
supabase functions download llm-proxy --use-api --remote=fwuwzoxanrmsobwfnbxe
supabase functions download generate-estimate --use-api --remote=fwuwzoxanrmsobwfnbxe
supabase functions download refine-project --use-api --remote=fwuwzoxanrmsobwfnbxe
supabase functions download regenerate-estimate --use-api --remote=fwuwzoxanrmsobwfnbxe
```

La commande `llm-proxy` échoue actuellement. Cet échec est bloquant. Les quatre
répertoires téléchargés, leurs options JWT, leurs empreintes et le résultat de
leur démarrage isolé doivent figurer dans le reçu privé. Ne jamais substituer le
dernier ancêtre Git au paquet v6.

La CLI v3 exige une cible explicite sous la forme `--remote=<référence>` pour un
projet hébergé. Les déploiements ciblés acceptent plusieurs noms. L'option
`--prune` est interdite dans cette procédure.
[Ciblage CLI v3](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3)
· [Déploiement ciblé des fonctions](https://supabase.com/docs/reference/cli/supabase-functions-deploy)

## Séquence autorisable après levée du blocage

1. Vérifier la cible, le SHA candidat, la sauvegarde restaurée et les paquets
   Edge précédents. Maintenir `emergency_stop=true`.
2. Déployer la réponse de maintenance sous `llm-proxy`, `generate-estimate`,
   `refine-project` et `regenerate-estimate`, sans `--prune`.

   ```text
   supabase functions deploy llm-proxy generate-estimate refine-project regenerate-estimate --use-api --remote=fwuwzoxanrmsobwfnbxe
   supabase functions list --remote=fwuwzoxanrmsobwfnbxe
   ```

3. Appeler chaque URL Supabase directe sans jeton puis avec un compte de recette.
   Attendre un refus JWT ou `503 ai_maintenance`. Vérifier zéro usage et zéro
   réservation.
4. Appliquer les migrations ciblées selon le runbook principal.
5. Déployer uniquement `admin-ai-control`, `generate-estimate`,
   `refine-project` et `regenerate-estimate` depuis le même SHA. Laisser
   `llm-proxy` en maintenance.

   ```text
   supabase functions deploy admin-ai-control generate-estimate refine-project regenerate-estimate --use-api --remote=fwuwzoxanrmsobwfnbxe
   supabase functions list --remote=fwuwzoxanrmsobwfnbxe
   ```

6. Vérifier les quatre versions et leurs empreintes. Effectuer les fumées sans
   inférence, puis déployer le frontend du même candidat.
7. Ouvrir progressivement après les contrôles de droits, de budget et
   l'autorisation du propriétaire.

## Repli sans restauration de base

Au premier écart, activer ou conserver l'arrêt d'urgence. Redéployer la réponse
de maintenance sous les trois fonctions métier du candidat. `llm-proxy` reste
en maintenance. Revenir au déploiement Vercel précédent seulement après avoir
confirmé qu'il tolère les réponses 503. Conserver les migrations, les
réservations, les usages, les brouillons et les devis.

Depuis le dossier opérateur contenant les trois copies du handler de
maintenance :

```text
supabase functions deploy generate-estimate refine-project regenerate-estimate --use-api --remote=fwuwzoxanrmsobwfnbxe
supabase functions list --remote=fwuwzoxanrmsobwfnbxe
```

Les anciens binaires qui appellent un fournisseur directement ne font pas
partie du repli opérationnel. Les paquets téléchargés servent à l'analyse et à
la preuve de conservation. Leur réouverture demanderait une autorisation
distincte et des plafonds fournisseur indépendants.

## Limites de la preuve

La répétition locale démontre le comportement du handler, du runtime officiel,
du réseau fermé et de la bascule de sources. Elle ne démontre pas la propagation
multi-région de Supabase, l'identité d'un futur déploiement, ni la récupération
du paquet `llm-proxy` v6. Ces trois points doivent être consignés pendant la
fenêtre réelle.
