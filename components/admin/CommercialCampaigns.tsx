import { useState, type FormEvent } from 'react';
import { ArrowRight, Gift, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { Chip, EmptyState, Notice, PeriodEditor, PeriodSummary, SectionTitle, SelectionInput, selectClass, surfaceClass, toggleSelection } from './CommercialControls';
import {
  buildPeriod,
  campaignActionLabels,
  campaignStatus,
  formatParis,
  initialPeriod,
  nameOfFeature,
  nameOfOrganization,
  nameOfTier,
  type Campaign,
  type CampaignAction,
  type CommercialChange,
  type Snapshot,
  type TargetMode,
} from './commercial-access';

export default function CommercialCampaigns({
  snapshot, onReview, busy, now,
}: {
  snapshot: Snapshot;
  onReview: (change: CommercialChange) => void;
  busy: boolean;
  now: number;
}) {
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null);
  const [filter, setFilter] = useState('all');
  const campaigns = snapshot.campaigns.filter(campaign => filter === 'all' || campaignStatus(campaign, now) === filter);

  return (
    <section className="space-y-5">
      <SectionTitle
        title="Avantages commerciaux"
        description="Planifiez des avantages pour des entreprises sélectionnées ou pour les abonnés d’une ou plusieurs offres."
        actions={<Button variant="outline" type="button" disabled={busy || editing === 'new'} onClick={() => setEditing('new')}><Plus className="h-4 w-4" aria-hidden="true" /> Créer un avantage</Button>}
      />
      {editing && <CampaignEditor
        key={editing === 'new' ? 'new' : editing.id}
        campaign={editing === 'new' ? undefined : editing}
        snapshot={snapshot}
        busy={busy}
        onReview={onReview}
        onClose={() => setEditing(null)}
      />}
      <div className="max-w-xs space-y-1.5">
        <Label htmlFor="commercial-campaign-filter">État de l’avantage</Label>
        <select id="commercial-campaign-filter" className={selectClass} value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="all">Tous les états</option>
          {['En cours', 'Programmé', 'Expiré', 'Révoqué'].map(status => <option key={status} value={status}>{status}</option>)}
        </select>
      </div>
      {campaigns.length === 0 && <EmptyState>Aucun avantage dans cette sélection.</EmptyState>}
      <div className="grid gap-3 lg:grid-cols-2">
        {campaigns.map(campaign => {
          const status = campaignStatus(campaign, now);
          const canChange = status === 'En cours' || status === 'Programmé';
          const targets = [
            ...campaign.tiers.map(tier => nameOfTier(snapshot.tiers, tier)),
            ...campaign.organization_ids.map(id => {
              const organization = snapshot.organizations.find(item => item.organization_id === id);
              return organization ? nameOfOrganization(organization) : id.slice(0, 8);
            }),
          ];
          return <article className={cn(surfaceClass, 'space-y-3 p-3 sm:p-4')} key={campaign.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="min-w-0 break-words font-semibold">{campaign.name}</h3>
              <Chip tone={status === 'En cours' ? 'positive' : status === 'Programmé' ? 'warning' : 'default'}>{status}</Chip>
            </div>
            <p className="text-sm">{campaignActionLabels[campaign.action]}{campaign.upgrade_tier ? ' · ' + nameOfTier(snapshot.tiers, campaign.upgrade_tier) : ''}</p>
            {campaign.feature_keys.length > 0 && <ul aria-label="Fonctionnalités" className="flex flex-wrap gap-1.5">
              {campaign.feature_keys.map(key => <li key={key}><Chip>{nameOfFeature(snapshot.features, key)}</Chip></li>)}
            </ul>}
            {campaign.quota_key && <p className="text-sm text-cyan-100">+{campaign.quota_bonus} · {snapshot.supported_quotas.find(quota => quota.key === campaign.quota_key)?.label ?? campaign.quota_key}</p>}
            <dl className="space-y-2 break-words text-sm text-muted-foreground">
              <div><dt className="text-xs">Public</dt><dd>{targets.join(', ') || 'Aucune cible enregistrée'}</dd></div>
              {campaign.tiers.length > 0 && <div><dt className="text-xs">Suivi des abonnés de l’offre</dt><dd>{campaign.target_mode === 'dynamic' ? 'Abonnés éligibles pendant toute la période' : 'Entreprises présentes au moment de la création'}</dd></div>}
              <div><dt className="text-xs">Période · Paris</dt><dd><PeriodSummary period={campaign} /></dd></div>
              {campaign.revoked_at && <div><dt className="text-xs">Date de révocation</dt><dd>{formatParis(campaign.revoked_at)}</dd></div>}
              <div><dt className="text-xs">Motif de la dernière décision</dt><dd className="whitespace-pre-wrap">{campaign.reason}</dd></div>
            </dl>
            {canChange && <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => setEditing(campaign)}>Modifier ou prolonger</Button>
              <Button variant="ghost" size="sm" type="button" disabled={busy} onClick={() => onReview({ type: 'campaign_revoke', id: campaign.id })}>
                {status === 'En cours' ? 'Interrompre' : 'Révoquer'}
              </Button>
            </div>}
          </article>;
        })}
      </div>
    </section>
  );
}

function CampaignEditor({
  campaign, snapshot, busy, onClose, onReview,
}: {
  campaign?: Campaign;
  snapshot: Snapshot;
  busy: boolean;
  onClose: () => void;
  onReview: (change: CommercialChange) => void;
}) {
  const [name, setName] = useState(campaign?.name ?? '');
  const [action, setAction] = useState<CampaignAction>(campaign?.action ?? 'allow');
  const [features, setFeatures] = useState(campaign?.feature_keys ?? []);
  const [orgIds, setOrgIds] = useState(campaign?.organization_ids ?? []);
  const [tiers, setTiers] = useState(campaign?.tiers ?? []);
  const [targetMode, setTargetMode] = useState<TargetMode | ''>(campaign?.target_mode ?? '');
  const [upgradeTier, setUpgradeTier] = useState(campaign?.upgrade_tier ?? '');
  const [quotaKey, setQuotaKey] = useState(campaign?.quota_key ?? snapshot.supported_quotas[0]?.key ?? '');
  const [quotaBonus, setQuotaBonus] = useState(campaign?.quota_bonus?.toString() ?? '');
  const [period, setPeriod] = useState(() => initialPeriod(campaign));
  const [orgQuery, setOrgQuery] = useState('');
  const [formError, setFormError] = useState('');

  const exactFeatures = action === 'allow' || action === 'deny';
  const organizations = snapshot.organizations.filter(org => orgIds.includes(org.organization_id)
    || nameOfOrganization(org).toLocaleLowerCase('fr').includes(orgQuery.trim().toLocaleLowerCase('fr')));
  const quota = snapshot.supported_quotas.find(item => item.key === quotaKey);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!name.trim()) { setFormError('Saisissez un nom pour l’avantage.'); return; }
    if (!orgIds.length && !tiers.length) { setFormError('Sélectionnez au moins une entreprise ou une offre.'); return; }
    if (tiers.length && !targetMode) { setFormError('Précisez le suivi des abonnés de l’offre.'); return; }
    if (exactFeatures && !features.length) { setFormError('Sélectionnez au moins une fonctionnalité.'); return; }
    if (action === 'upgrade' && !upgradeTier) { setFormError('Choisissez l’offre supérieure.'); return; }
    const bonus = Number(quotaBonus);
    if (action === 'quota_bonus' && (!quota || !Number.isInteger(bonus) || bonus < 1 || bonus > quota.max_bonus)) {
      setFormError('Saisissez un bonus entier dans la limite indiquée.');
      return;
    }
    try {
      onReview({
        type: 'campaign',
        ...(campaign ? { id: campaign.id } : {}),
        name: name.trim(),
        action,
        feature_keys: exactFeatures ? features : [],
        organization_ids: orgIds,
        tiers,
        target_mode: tiers.length ? targetMode as TargetMode : 'snapshot',
        ...(action === 'upgrade' ? { upgrade_tier: upgradeTier } : {}),
        ...(action === 'quota_bonus' ? { quota_key: quotaKey, quota_bonus: bonus } : {}),
        ...buildPeriod(period, campaign),
      });
      setFormError('');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'La période de validité est incorrecte.');
    }
  }

  return (
    <form onSubmit={submit} className={cn(surfaceClass, 'space-y-4 p-3 sm:p-5')}>
      <h3 className="flex items-center gap-2 font-semibold"><Gift className="h-5 w-5 text-cyan-300" aria-hidden="true" />{campaign ? 'Modifier l’avantage' : 'Nouvel avantage'}</h3>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="campaign-name">Nom de l’avantage</Label>
          <Input id="campaign-name" required maxLength={120} value={name} onChange={event => setName(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="campaign-action">Action de l’avantage</Label>
          <select id="campaign-action" className={selectClass} value={action} onChange={event => setAction(event.target.value as CampaignAction)}>
            {(Object.keys(campaignActionLabels) as CampaignAction[]).map(item => (
              <option key={item} value={item} disabled={item === 'quota_bonus' && !snapshot.supported_quotas.length}>{campaignActionLabels[item]}</option>
            ))}
          </select>
        </div>
        {exactFeatures && <fieldset className="rounded-lg border border-border p-2 sm:col-span-2">
          <legend className="px-1 text-sm font-medium">Fonctionnalités</legend>
          <div className="grid sm:grid-cols-2">
            {snapshot.features.filter(feature => feature.editable && feature.available).map(feature => (
              <SelectionInput key={feature.feature_key} label={feature.name} checked={features.includes(feature.feature_key)} onChange={checked => setFeatures(current => toggleSelection(current, feature.feature_key, checked))} />
            ))}
          </div>
        </fieldset>}
        {action === 'upgrade' && <div className="space-y-1.5">
          <Label htmlFor="campaign-upgrade">Offre supérieure offerte</Label>
          <select id="campaign-upgrade" className={selectClass} value={upgradeTier} onChange={event => setUpgradeTier(event.target.value)} required>
            <option value="">Choisir une offre</option>
            {snapshot.tiers.filter(tier => tier.name !== 'starter').map(tier => <option key={tier.name} value={tier.name}>{tier.display_name}</option>)}
          </select>
          <p className="text-xs text-muted-foreground">Les fonctionnalités éligibles s’ajoutent aux droits courants. Le modèle IA et les plafonds de l’offre souscrite s’appliquent.</p>
        </div>}
        {action === 'quota_bonus' && <>
          <div className="space-y-1.5">
            <Label htmlFor="campaign-quota">Quota pris en charge</Label>
            <select id="campaign-quota" className={selectClass} value={quotaKey} onChange={event => setQuotaKey(event.target.value)} required>
              {snapshot.supported_quotas.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="campaign-bonus">Unités supplémentaires</Label>
            <Input id="campaign-bonus" type="number" min={1} max={quota?.max_bonus} step={1} required value={quotaBonus} onChange={event => setQuotaBonus(event.target.value)} />
            {quota && <p className="text-xs text-muted-foreground">Bonus cumulé plafonné à {quota.max_bonus} unités. Les compteurs et garde-fous de dépenses s’appliquent.</p>}
          </div>
        </>}
      </fieldset>
      <fieldset disabled={busy} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">Public de l’avantage</legend>
        <div className="space-y-2">
          <Label htmlFor="campaign-organizations">Rechercher parmi les entreprises à cibler</Label>
          <Input id="campaign-organizations" value={orgQuery} onChange={event => setOrgQuery(event.target.value)} />
          <div className="max-h-40 overflow-y-auto rounded-md border border-border p-1">
            {organizations.length === 0 && <p className="p-2 text-sm text-muted-foreground">Aucune entreprise trouvée.</p>}
            {organizations.map(org => (
              <SelectionInput
                key={org.organization_id}
                label={nameOfOrganization(org) + ' · ' + nameOfTier(snapshot.tiers, org.tier) + ' · ' + org.organization_id.slice(0, 8)}
                checked={orgIds.includes(org.organization_id)}
                onChange={checked => setOrgIds(current => toggleSelection(current, org.organization_id, checked))}
              />
            ))}
          </div>
        </div>
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">Abonnés des offres</legend>
          {snapshot.tiers.map(tier => (
            <SelectionInput key={tier.name} label={tier.display_name} checked={tiers.includes(tier.name)} onChange={checked => setTiers(current => toggleSelection(current, tier.name, checked))} />
          ))}
        </fieldset>
        {tiers.length > 0 && <fieldset className="space-y-1.5 sm:col-span-2">
          <legend className="text-sm font-medium">Suivi des abonnés de l’offre</legend>
          <label className="flex items-start gap-2 text-sm"><input className="mt-1 accent-cyan-400" type="radio" name="campaign-target-mode" checked={targetMode === 'snapshot'} onChange={() => setTargetMode('snapshot')} /> Entreprises présentes au moment de la création</label>
          <label className="flex items-start gap-2 text-sm"><input className="mt-1 accent-cyan-400" type="radio" name="campaign-target-mode" checked={targetMode === 'dynamic'} onChange={() => setTargetMode('dynamic')} /> Entreprises correspondant à l’offre pendant toute la période</label>
        </fieldset>}
      </fieldset>
      <PeriodEditor value={period} onChange={setPeriod} id="campaign-period" disabled={busy} />
      {formError && <Notice error>{formError}</Notice>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>Annuler</Button>
        <Button type="submit" variant="outline" disabled={busy}>Examiner l’avantage <ArrowRight className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
    </form>
  );
}
