import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { Chip, EmptyState, SectionTitle, surfaceClass } from './CommercialControls';
import { formatParis, nameOfFeature, nameOfOrganization, type AuditEntry, type Snapshot } from './commercial-access';

const actionLabels: Record<string, string> = {
  feature_mode_changed: 'Mode d’ouverture modifié',
  access_granted: 'Droit individuel accordé',
  access_revoked: 'Droit révoqué',
  access_denied: 'Droit individuel suspendu',
  access_reset: 'Droit individuel réinitialisé',
  tier_entitlement_changed: 'Composition de l’offre modifiée',
  campaign_created: 'Avantage créé',
  campaign_updated: 'Avantage modifié',
  campaign_revoked: 'Avantage révoqué',
};

function auditTarget(entry: AuditEntry, snapshot: Snapshot) {
  const organization = snapshot.organizations.find(org => org.organization_id === entry.organization_id);
  const campaign = entry.new_state?.name ?? entry.previous_state?.name;
  const tier = entry.new_state?.tier ?? entry.previous_state?.tier;
  const parts: string[] = [];
  if (entry.feature_key) parts.push(nameOfFeature(snapshot.features, entry.feature_key));
  if (entry.organization_id) parts.push(organization ? nameOfOrganization(organization) : entry.organization_id);
  if (typeof campaign === 'string') parts.push(campaign);
  if (typeof tier === 'string') parts.push(snapshot.tiers.find(item => item.name === tier)?.display_name ?? tier);
  return parts.join(' · ') || 'Catalogue commercial';
}

export default function CommercialAudit({ snapshot }: { snapshot: Snapshot }) {
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase('fr');
  const decisions = snapshot.audit.filter(entry => [
    actionLabels[entry.action] ?? entry.action,
    auditTarget(entry, snapshot),
    entry.reason,
    entry.actor_user_id ?? '',
  ].some(term => term.toLocaleLowerCase('fr').includes(query)));

  return <section className="space-y-5">
    <SectionTitle title="Historique des décisions" description="Consultez les décisions les plus récentes. Les dates sont affichées en heure de Paris." />
    <div className="max-w-sm space-y-1.5">
      <Label htmlFor="commercial-audit-search">Rechercher une décision</Label>
      <Input id="commercial-audit-search" value={search} onChange={event => setSearch(event.target.value)} />
    </div>
    {!decisions.length && <EmptyState>Aucune décision dans cette sélection.</EmptyState>}
    <ol className="grid gap-3">
      {decisions.map(entry => {
        const period = entry.new_state && 'starts_at' in entry.new_state ? entry.new_state : entry.previous_state;
        const start = period?.starts_at;
        const end = period?.expires_at;
        return <li className={cn(surfaceClass, 'space-y-3 p-3 sm:p-4')} key={entry.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="text-sm font-semibold">{actionLabels[entry.action] ?? entry.action}</h3>
            <Chip><time dateTime={entry.created_at}>{formatParis(entry.created_at)}</time></Chip>
          </div>
          <dl className="grid gap-2 break-words text-sm text-muted-foreground sm:grid-cols-2">
            <div><dt className="text-xs">Cible</dt><dd className="text-foreground">{auditTarget(entry, snapshot)}</dd></div>
            <div><dt className="text-xs">Auteur</dt><dd className="break-all">{entry.actor_user_id ?? '—'}</dd></div>
            <div><dt className="text-xs">Motif</dt><dd className="whitespace-pre-wrap">{entry.reason}</dd></div>
            {typeof start === 'string' && <div><dt className="text-xs">Période</dt><dd>Du {formatParis(start)}{typeof end === 'string' ? ' au ' + formatParis(end) : ' · sans expiration'}</dd></div>}
          </dl>
          <details className="rounded-lg border border-border p-2 text-sm sm:p-3">
            <summary className="w-fit cursor-pointer font-medium text-cyan-200">Voir les états avant et après</summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <AuditState title="État précédent" state={entry.previous_state} />
              <AuditState title="Nouvel état" state={entry.new_state} />
            </div>
          </details>
        </li>;
      })}
    </ol>
  </section>;
}

function AuditState({ title, state }: { title: string; state: Record<string, unknown> | null }) {
  return <div className="min-w-0 rounded-md bg-muted/45 p-2">
    <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p>
    {state ? <pre className="whitespace-pre-wrap break-all text-xs leading-5">{JSON.stringify(state, null, 2)}</pre> : <p className="text-xs text-muted-foreground">Aucun</p>}
  </div>;
}
