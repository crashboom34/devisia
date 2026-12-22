# Compétences des agents

Daté du 22 décembre 2026. Les compétences aident à travailler sur Devisia. **Elles ne font pas partie du logiciel** et ne sont pas publiées : le dossier `.claude/skills/` est exclu de Git sur ce poste.

## Installées dans le projet

| Compétence | Rôle | Origine |
| --- | --- | --- |
| `devisia-btp-saas` | Règles métier et produit de Devisia | Pack privé |
| `devisia-handoff` | Reprise et passation | Pack privé |
| `devisia-pr-review` | Relecture de PR | Pack privé |
| `btp-estimator-fr` | Méthode de chiffrage tous corps d'état | Pack privé |
| `btp-observator` | Prix fournisseurs, comparaison, marges | Pack privé |
| `designpilot` | Conception d'interface | Pack privé |
| `ecc-devisia` | Sept modules d'ingénierie adaptés | Pack privé |
| `tokenpilot` | Économie de contexte | Pack privé |
| `ui-ux-pro-max` | Recherche de styles et règles d'interface | Pack privé |
| `using-superpowers`, `brainstorming`, `systematic-debugging`, `test-driven-development`, `requesting-code-review`, `verification-before-completion` | Méthode de développement | obra/superpowers, licence MIT |
| `supabase`, `supabase-postgres-best-practices` | Base de données | Supabase, licence MIT |
| `workers-best-practices` | Cloudflare Workers | Cloudflare, licence Apache 2.0 |

Aucun hook, serveur MCP ni réglage global n'a été ajouté. Aucun script n'a été lancé pendant l'installation.

## Contrôles

- **Détection** : une session neuve de Claude Code ouverte dans le worktree voit les 18 compétences. Une session déjà ouverte ailleurs doit être relancée depuis ce dossier.
- **Tests fournis** : Observator 22 sur 22, Estimator 40 sur 40, UI/UX Pro Max 36 sur 36, TokenPilot 16 sur 18. Les deux échecs de TokenPilot viennent d'un faux programme Unix que Windows ne sait pas lancer. La compétence elle-même est un texte d'instructions.
- **Doublons** : `designpilot` et `ui-ux-pro-max` existent aussi au niveau de l'utilisateur. Les versions de l'utilisateur sont intactes. Pour `designpilot`, celle de l'utilisateur est prioritaire.

## Compétence et logiciel : deux choses différentes

`btp-estimator-fr` et `btp-observator` guident un agent. Elles ne donnent aucune fonction aux clients de Devisia. Le code correspondant vit dans des branches expérimentales locales.

## `AGENTS.md` modifié par Next.js

`next dev` réécrit le bloc placé entre `BEGIN:nextjs-agent-rules` et `END:nextjs-agent-rules`. Le reste du fichier n'est jamais touché. L'écart actuel tient à un seul signe : la version installée écrit `##` là où le dépôt contient `#`.

| Solution | Effet |
| --- | --- |
| **Recommandée : enregistrer le bloc actuel** | L'écart disparaît jusqu'à la prochaine mise à jour de Next.js |
| `agentRules: false` dans `next.config.js` | Plus aucune réécriture, mais le bloc n'est plus tenu à jour |

Aucune des deux n'est appliquée : c'est une décision du propriétaire.
