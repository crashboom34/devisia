import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { Availability, Chip, EmptyState, Notice, PeriodEditor, SectionTitle, selectClass, surfaceClass, toggleSelection } from './CommercialControls';
import {
  buildPeriod,
  formatParis,
  initialPeriod,
  nameOfFeature,
  nameOfOrganization,
  nameOfTier,
  readOrganizationRights,
  type CommercialChange,
  type Effect,
  type Feature,
  type OrganizationRights,
  type Right,
  type Snapshot,
} from './commercial-access';

const sourceLabels: Record<string, string> = {
  global_stop: 'Arrêt global ou mode fermé',
  unavailable: 'Indisponibilité technique',
  dependency: 'Prérequis indisponible',
  individual_deny: 'Retrait individuel',
  individual_allow: 'Autorisation individuelle',
  campaign_deny: 'Suspension collective',
  campaign_allow: 'Avantage commercial',
  grandfathered: 'Droits acquis',
  plan: 'Abonnement',
  excluded: 'Hors abonnement ou hors pilote',
};

export default function CommercialOrganizations({
  snapshot, organizationId, setOrganizationId, onReview, busy, now,
}: {
  snapshot: Snapshot;
  now: number;
  organizationId: string;
  setOrganizationId: (id: string) => void;
  onReview: (change: CommercialChange) => void;
  busy: boolean;
}) {
  const { organizations, tiers } = snapshot;
  const [query, setQuery] = useState('');
  const search = query.trim().toLocaleLowerCase('fr');
  const company = organizations.find(item => item.organization_id === organizationId);
  const matching = organizations.filter(item => item.organization_id === organizationId
    || nameOfOrganization(item).toLocaleLowerCase('fr').includes(search)
    || item.organization_id.includes(search));

  return (
    <section className="space-y-5">
      <SectionTitle title="Droits des entreprises" description="Consultez les droits effectifs et gérez les dérogations de chaque entreprise." />
      <div className={cn(surfaceClass, 'grid gap-3 p-3 sm:grid-cols-2 sm:p-4')}>
        <div className="space-y-1.5">
          <Label htmlFor="commercial-company-search">Rechercher une entreprise</Label>
          <Input id="commercial-company-search" value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="commercial-company">Entreprise</Label>
          <select id="commercial-company" className={selectClass} value={company?.organization_id ?? ''} disabled={busy} onChange={event => setOrganizationId(event.target.value)}>
            <option value="">Sélectionner une entreprise</option>
            {matching.map(item => <option key={item.organization_id} value={item.organization_id}>
              {nameOfOrganization(item)} · {nameOfTier(tiers, item.tier)} · {item.organization_id.slice(0, 8)}
            </option>)}
          </select>
        </div>
      </div>
      {company
        ? <CompanySheet now={now} key={company.organization_id} id={company.organization_id} name={nameOfOrganization(company)} snapshot={snapshot} onReview={onReview} busy={busy} />
        : <EmptyState>{organizations.length ? 'Sélectionnez une entreprise pour ouvrir sa fiche.' : 'Aucune entreprise enregistrée.'}</EmptyState>}
    </section>
  );
}

function CompanySheet({
  id, name, snapshot, onReview, busy, now,
}: {
  now: number;
  id: string;
  name: string;
  snapshot: Snapshot;
  onReview: (change: CommercialChange) => void;
  busy: boolean;
}) {
  const [rights, setRights] = useState<OrganizationRights | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [effect, setEffect] = useState<Effect>('allow');
  const [period, setPeriod] = useState(initialPeriod);
  const [existingOverride, setExistingOverride] = useState<Right['override']>(null);
  const [formError, setFormError] = useState('');
  const [featureQuery, setFeatureQuery] = useState('');
  const editor = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    let current = true;
    void readOrganizationRights(id).then(
      result => { if (current) { setRights(result); setLoadError(false); } },
      () => { if (current) setLoadError(true); },
    );
    return () => { current = false; };
  }, [id, attempt]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError('');
    if (!selected.length || busy) return;
    try {
      onReview({
        type: 'override',
        organization_id: id,
        feature_keys: selected,
        effect,
        ...(effect === 'reset' ? {} : buildPeriod(period, existingOverride ?? undefined)),
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'La période de validité est incorrecte.');
    }
  }

  const search = featureQuery.trim().toLocaleLowerCase('fr');
  const displayed = rights?.rights.filter(right => [right.feature_key, nameOfFeature(snapshot.features, right.feature_key), sourceLabels[right.source] ?? right.source]
    .some(term => term.toLocaleLowerCase('fr').includes(search))) ?? [];

  return (
    <div className="space-y-4">
      <header className={cn(surfaceClass, 'flex flex-wrap items-start gap-3 p-4')}>
        <span className="rounded-lg bg-cyan-400/10 p-2 text-cyan-300"><Building2 className="h-5 w-5" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-lg font-semibold">{name}</h3>
          <p className="break-all text-xs text-muted-foreground">{id}</p>
        </div>
        {rights && <Chip tone="positive">{nameOfTier(snapshot.tiers, rights.tier)}</Chip>}
      </header>

      {loadError && <div className="flex flex-col gap-2 sm:flex-row">
        <Notice error>Impossible de charger les droits de cette entreprise.</Notice>
        <Button type="button" variant="outline" onClick={() => { setLoadError(false); setAttempt(value => value + 1); }}>Réessayer</Button>
      </div>}
      {!rights && !loadError && <p role="status" className="text-sm text-muted-foreground">Chargement des droits de l’entreprise…</p>}

      {rights && <>
        <form className={cn(surfaceClass, 'space-y-3 p-3 sm:p-4')} onSubmit={submit}>
          <div className="space-y-1">
            <h4 className="font-semibold">Dérogation individuelle</h4>
            <p className="text-sm text-muted-foreground">Sélectionnez les fonctionnalités à modifier dans la liste ci-dessous.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="commercial-override-effect">Action sur les droits</Label>
              <select ref={editor} id="commercial-override-effect" className={selectClass} value={effect} disabled={busy} onChange={event => setEffect(event.target.value as Effect)}>
                <option value="allow">Accorder un droit individuel</option>
                <option value="deny">Retirer un droit individuel</option>
                <option value="reset">Revenir aux droits standards</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <Chip>{selected.length} sélectionnée{selected.length > 1 ? 's' : ''}</Chip>
              <Button variant="outline" type="submit" disabled={!selected.length || busy}>
                Examiner le droit <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
          {effect === 'reset'
            ? <p className="text-sm text-muted-foreground">La dérogation active ou programmée sera révoquée. Les avantages collectifs éligibles continueront de s’appliquer.</p>
            : <PeriodEditor value={period} onChange={setPeriod} id="company-period" disabled={busy} />}
          {formError && <Notice error>{formError}</Notice>}
        </form>

        <div className="max-w-sm space-y-1.5">
          <Label htmlFor="commercial-company-right-search">Rechercher un droit</Label>
          <Input id="commercial-company-right-search" value={featureQuery} onChange={event => setFeatureQuery(event.target.value)} />
        </div>
        {!displayed.length && <EmptyState>Aucun droit dans cette sélection.</EmptyState>}
        <div className="grid gap-3 lg:grid-cols-2">
          {displayed.map(right => {
            const feature = snapshot.features.find(item => item.feature_key === right.feature_key);
            const featureName = nameOfFeature(snapshot.features, right.feature_key);
            const editable = !!feature?.editable && feature.available;
            return <article key={right.feature_key} className={cn(surfaceClass, 'space-y-3 p-3 sm:p-4')}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                {editable ? <label className="flex min-w-0 items-start gap-2">
                  <input
                    aria-label={'Sélectionner ' + featureName}
                    className="mt-1 h-4 w-4 shrink-0 accent-cyan-400"
                    type="checkbox"
                    checked={selected.includes(right.feature_key)}
                    onChange={event => {
                      if (existingOverride) setPeriod(initialPeriod());
                      setExistingOverride(null);
                      setSelected(current => toggleSelection(current, right.feature_key, event.target.checked));
                    }}
                  />
                  <span className="min-w-0 break-words font-semibold">{featureName}</span>
                </label> : <h4 className="min-w-0 break-words font-semibold">{featureName}</h4>}
                <Availability enabled={right.enabled} locked={feature?.available === false} />
              </div>
              <RightDetails now={now} right={right} feature={feature} snapshot={snapshot} />
              {editable && <Button
                variant="ghost"
                size="sm"
                type="button"
                disabled={busy}
                onClick={() => {
                  const override = right.override;
                  const valid = override && !override.revoked_at && (!override.expires_at || Date.parse(override.expires_at) > Date.now());
                  setSelected([right.feature_key]);
                  setExistingOverride(valid ? override : null);
                  setEffect(valid ? override.effect : 'allow');
                  setPeriod(initialPeriod(valid ? override : undefined));
                  editor.current?.focus();
                }}
              >Modifier ce droit</Button>}
            </article>;
          })}
        </div>
      </>}
    </div>
  );
}

function RightDetails({ right, feature, snapshot, now }: { now: number; right: Right; feature?: Feature; snapshot: Snapshot }) {
  const override = right.override;
  const status = override && (
    override.revoked_at ? 'révoquée'
      : override.expires_at && Date.parse(override.expires_at) <= now ? 'expirée'
        : override.starts_at && Date.parse(override.starts_at) > now ? 'programmée' : 'active'
  );

  const campaignNames = snapshot.campaigns
    .filter(campaign => right.campaign_ids.includes(campaign.id))
    .map(campaign => campaign.name);
  return <div className="space-y-3 break-words text-sm text-muted-foreground">
    <dl className="grid gap-2 sm:grid-cols-2">
      <div><dt className="text-xs">Droit de l’offre</dt><dd className="text-foreground">{right.standard_enabled ? 'Inclus' : 'Non inclus'}</dd></div>
      <div><dt className="text-xs">Origine du droit effectif</dt><dd className="text-foreground">{sourceLabels[right.source] ?? right.source ?? '—'}</dd></div>
      {feature && feature.dependency_keys.length > 0 && <div><dt className="text-xs">Prérequis</dt><dd>{feature.dependency_keys.map(key => nameOfFeature(snapshot.features, key)).join(' et ')}</dd></div>}
      {right.starts_at && <div><dt className="text-xs">Date de début du droit effectif</dt><dd>{formatParis(right.starts_at)}</dd></div>}
      {(right.starts_at || right.expires_at) && <div><dt className="text-xs">Date de fin du droit effectif</dt><dd>{right.expires_at ? formatParis(right.expires_at) : 'Sans expiration'}</dd></div>}
      {right.reason && <div className="sm:col-span-2"><dt className="text-xs">Motif du droit effectif</dt><dd className="whitespace-pre-wrap">{right.reason}</dd></div>}
      {right.actor_user_id && <div className="sm:col-span-2"><dt className="text-xs">Auteur du droit effectif</dt><dd className="break-all">{right.actor_user_id}</dd></div>}
      {campaignNames.length > 0 && <div className="sm:col-span-2"><dt className="text-xs">Avantages associés</dt><dd>{campaignNames.join(', ')}</dd></div>}
    </dl>
    <div className="rounded-lg border border-border p-2.5">
      <p className="text-xs">Dérogation individuelle</p>
      <p className="text-foreground">{override ? (override.effect === 'deny' ? 'Interdiction ' : 'Autorisation ') + status : 'Aucune'}</p>
      {override && <dl className="mt-2 grid gap-2 sm:grid-cols-2">
        {override.starts_at && <div><dt className="text-xs">Date de début</dt><dd>{formatParis(override.starts_at)}</dd></div>}
        <div><dt className="text-xs">Date de fin</dt><dd>{override.expires_at ? formatParis(override.expires_at) : 'Sans expiration'}</dd></div>
        {override.reason && <div className="sm:col-span-2"><dt className="text-xs">Motif</dt><dd className="whitespace-pre-wrap">{override.reason}</dd></div>}
        {override.actor_user_id && <div className="sm:col-span-2"><dt className="text-xs">Auteur</dt><dd className="break-all">{override.actor_user_id}</dd></div>}
      </dl>}
    </div>
  </div>;
}
