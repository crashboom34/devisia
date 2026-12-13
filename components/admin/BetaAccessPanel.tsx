'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Building2, ClipboardList, Gift, LayoutDashboard, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import CommercialAudit from './CommercialAudit';
import CommercialCampaigns from './CommercialCampaigns';
import CommercialMatrix from './CommercialMatrix';
import CommercialOrganizations from './CommercialOrganizations';
import CommercialOverview from './CommercialOverview';
import { Notice, PeriodSummary } from './CommercialControls';
import VisionReadiness from './VisionReadiness';
import {
  applyCommercialChange,
  campaignActionLabels,
  CommercialError,
  formatParis,
  listCommercialAccess,
  modeLabels,
  nameOfFeature,
  nameOfOrganization,
  nameOfTier,
  previewCommercialChange,
  type CommercialChange,
  type Preview,
  type Snapshot,
} from './commercial-access';

const tabs = [
  { id: 'overview', label: 'Vue d’ensemble', Icon: LayoutDashboard },
  { id: 'offers', label: 'Offres', Icon: SlidersHorizontal },
  { id: 'organizations', label: 'Entreprises', Icon: Building2 },
  { id: 'campaigns', label: 'Avantages', Icon: Gift },
  { id: 'audit', label: 'Historique', Icon: ClipboardList },
];
const tabHashes: Record<string, string> = {
  overview: 'synthese', offers: 'offres', organizations: 'entreprises', campaigns: 'avantages', audit: 'historique',
};
const tabClass = 'min-h-11 w-full justify-start gap-2 px-2.5 text-left text-xs sm:w-auto sm:justify-center sm:px-4 sm:text-sm';

export default function BetaAccessPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState('overview');
  const [organizationId, setOrganizationId] = useState('');
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [review, setReview] = useState<{ change: CommercialChange; impact: Preview } | null>(null);
  const [reason, setReason] = useState('');
  const [operation, setOperation] = useState<'preview' | 'apply' | null>(null);
  const [reviewError, setReviewError] = useState('');
  const [message, setMessage] = useState('');
  const [tokenInvalid, setTokenInvalid] = useState(false);
  const [stale, setStale] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const inFlight = useRef(false);

  useEffect(() => {
    function syncTab() {
      setTab(tabs.find(item => '#' + tabHashes[item.id] === window.location.hash)?.id ?? 'overview');
    }
    syncTab();
    window.addEventListener('hashchange', syncTab);
    return () => window.removeEventListener('hashchange', syncTab);
  }, []);

  function navigate(value: string) {
    if (!tabs.some(item => item.id === value)) return;
    setReviewError('');
    setTab(value);
    window.location.hash = tabHashes[value];
  }

  const refresh = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setLoadError(false);
    try {
      const result = await listCommercialAccess();
      if (request.current !== current) return;
      setSnapshot(result);
      setRevision(value => value + 1);
      setNow(Date.now());
    } catch {
      if (request.current !== current) return;
      setSnapshot(null);
      setLoadError(true);
    } finally {
      if (request.current === current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      request.current += 1;
      window.clearInterval(timer);
    };
  }, [refresh]);

  async function reviewChange(change: CommercialChange, retry = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    setOperation('preview');
    setMessage('');
    setReviewError('');
    if (!retry) {
      setReason('');
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    try {
      const impact = await previewCommercialChange(change);
      setTokenInvalid(false);
      setStale(false);
      setReview({ change, impact });
    } catch (error) {
      setReviewError(error instanceof CommercialError && error.code === '42501'
        ? 'Vos droits Super Administrateur n’ont pas pu être confirmés.'
        : 'Impossible de calculer l’impact. Vérifiez la sélection, la disponibilité des fonctionnalités et la période.');
    } finally {
      inFlight.current = false;
      setOperation(null);
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!review || !reason.trim() || tokenInvalid || inFlight.current) return;
    inFlight.current = true;
    setOperation('apply');
    setReviewError('');
    try {
      await applyCommercialChange(review.change, review.impact.token, reason.trim());
      setReview(null);
      setMessage('Modification enregistrée et ajoutée à l’historique.');
      await refresh();
    } catch (error) {
      setTokenInvalid(true);
      const wasStale = error instanceof CommercialError && error.code === '40001';
      setStale(wasStale);
      setReviewError(wasStale
        ? 'Les droits ont changé depuis l’aperçu. Recalculez l’impact avant de confirmer.'
        : 'L’enregistrement n’a pas pu être confirmé. Fermez cet aperçu et actualisez le centre pour vérifier l’état actuel.');
    } finally {
      inFlight.current = false;
      setOperation(null);
    }
  }

  const busy = loading || !!operation;
  function onReview(change: CommercialChange) { void reviewChange(change); }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Fonctionnalités des offres, accès par entreprise et avantages commerciaux.</p>
        <Button
          ref={refreshButton}
          className="min-h-10"
          variant="outline"
          type="button"
          disabled={busy}
          onClick={() => { setMessage(''); setReviewError(''); void refresh(); }}
        ><RefreshCw className="h-4 w-4" aria-hidden="true" />Actualiser</Button>
      </div>
      <VisionReadiness center="commercial" />
      {message && <Notice>{message}</Notice>}
      {loadError && <Notice error>Impossible de charger le centre commercial. Actualisez pour réessayer.</Notice>}
      {loading && <p role="status" className="text-sm text-muted-foreground">Chargement du centre commercial…</p>}
      {operation === 'preview' && !review && <p role="status" className="text-sm text-muted-foreground">Calcul de l’impact…</p>}
      {reviewError && !review && <Notice error>{reviewError}</Notice>}
      {snapshot && !loading && <>
        {!snapshot.plans_globally_enabled && <Notice>Plans &amp; Métrés est à l’arrêt au niveau global. Les droits restent enregistrés et les accès sont suspendus.</Notice>}
        <Tabs value={tab} onValueChange={navigate} className="min-w-0 space-y-5">
          <TabsList aria-label="Centre commercial" className="grid h-auto w-full grid-cols-2 gap-1 rounded-xl border border-border bg-card/85 p-1 sm:flex sm:flex-wrap sm:justify-start">
            {tabs.map(({ id, label, Icon }) => <TabsTrigger key={id} value={id} className={tabClass}>
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}
            </TabsTrigger>)}
          </TabsList>
          <TabsContent value="overview"><CommercialOverview key={revision} snapshot={snapshot} now={now} setTab={navigate} /></TabsContent>
          <TabsContent value="offers"><CommercialMatrix key={revision} snapshot={snapshot} busy={busy} onReview={onReview} /></TabsContent>
          <TabsContent value="organizations"><CommercialOrganizations now={now} key={revision} snapshot={snapshot} organizationId={organizationId} setOrganizationId={setOrganizationId} busy={busy} onReview={onReview} /></TabsContent>
          <TabsContent value="campaigns"><CommercialCampaigns key={revision} snapshot={snapshot} now={now} busy={busy} onReview={onReview} /></TabsContent>
          <TabsContent value="audit"><CommercialAudit key={revision} snapshot={snapshot} /></TabsContent>
        </Tabs>
      </>}
      <Dialog
        open={!!review}
        onOpenChange={open => {
          if (!open && !inFlight.current) {
            setReview(null);
            setReviewError('');
          }
        }}
      >
        {review && snapshot && <DialogContent
          className="max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-xl"
          onOpenAutoFocus={event => { event.preventDefault(); reasonField.current?.focus(); }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (opener.current?.isConnected && !opener.current.matches(':disabled')) opener.current.focus();
            else refreshButton.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Confirmer la décision commerciale</DialogTitle>
            <DialogDescription>Vérifiez le public concerné et renseignez le motif avant l’enregistrement.</DialogDescription>
          </DialogHeader>
          <form onSubmit={confirm} className="space-y-4">
            <ChangeSummary change={review.change} impact={review.impact} snapshot={snapshot} />
            <div className="space-y-1.5">
              <Label htmlFor="commercial-change-reason">Motif du changement</Label>
              <Textarea ref={reasonField} id="commercial-change-reason" required maxLength={500} disabled={!!operation} value={reason} onChange={event => setReason(event.target.value)} />
            </div>
            {reviewError && <Notice error>{reviewError}</Notice>}
            <DialogFooter className="gap-2">
              <Button variant="ghost" type="button" disabled={!!operation} onClick={() => { setReview(null); setReviewError(''); }}>Annuler</Button>
              {tokenInvalid && stale && <Button
                variant="secondary"
                type="button"
                disabled={!!operation}
                onClick={() => void reviewChange(review.change, true)}
              >Recalculer l’impact</Button>}
              <Button
                variant={review.impact.disabled_count > 0 || review.change.type === 'campaign_revoke' ? 'danger' : 'primary'}
                type="submit"
                disabled={!!operation || !reason.trim() || tokenInvalid}
              >{operation === 'apply' ? 'Enregistrement…' : 'Confirmer la modification'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>}
      </Dialog>
    </div>
  );
}

function ChangeSummary({ change, impact, snapshot }: { change: CommercialChange; impact: Preview; snapshot: Snapshot }) {
  const { features, tiers, organizations, campaigns } = snapshot;
  let details;
  switch (change.type) {
    case 'matrix': {
      const removesAccess = change.entries.some(entry => !entry.enabled);
      details = <>
        <ul className="max-h-28 list-disc space-y-1 overflow-y-auto break-words pl-4">
          {change.entries.map(entry => <li key={entry.feature_key + ':' + entry.tier}>
            {nameOfFeature(features, entry.feature_key)} · {nameOfTier(tiers, entry.tier)} · {entry.enabled ? 'Inclure' : 'Retirer'}
          </li>)}
        </ul>
        {removesAccess && <p className={change.grandfather ? 'text-emerald-200' : 'text-amber-200'}>
          {change.grandfather
            ? 'Les entreprises déjà abonnées conservent leurs droits acquis.'
            : 'Les entreprises déjà abonnées peuvent perdre les fonctionnalités retirées de leur offre.'}
        </p>}
      </>;
      break;
    }
    case 'override': {
      const company = organizations.find(item => item.organization_id === change.organization_id);
      const effect = { allow: 'Accorder un droit individuel', deny: 'Retirer un droit individuel', reset: 'Revenir aux droits standards' }[change.effect];
      details = <>
        <p className="font-medium">{company ? nameOfOrganization(company) : change.organization_id} · {effect}</p>
        <p>{change.feature_keys.map(key => nameOfFeature(features, key)).join(', ')}</p>
        {change.effect !== 'reset' && <p><PeriodSummary period={change} /></p>}
      </>;
      break;
    }
    case 'campaign':
      details = <>
        <p className="font-medium">{change.name} · {campaignActionLabels[change.action]}</p>
        {change.feature_keys.length > 0 && <p>{change.feature_keys.map(key => nameOfFeature(features, key)).join(', ')}</p>}
        {change.upgrade_tier && <p>Offre offerte · {nameOfTier(tiers, change.upgrade_tier)}</p>}
        {change.quota_key && <p>+{change.quota_bonus} · {snapshot.supported_quotas.find(quota => quota.key === change.quota_key)?.label ?? change.quota_key}</p>}
        {change.tiers.length > 0 && <p>Offres ciblées · {change.tiers.map(tier => nameOfTier(tiers, tier)).join(', ')} · {change.target_mode === 'dynamic' ? 'Suivi pendant toute la période' : 'Liste arrêtée à la création'}</p>}
        <p><PeriodSummary period={change} /></p>
      </>;
      break;
    case 'campaign_revoke':
      details = <p className="font-medium">Révoquer l’avantage « {campaigns.find(campaign => campaign.id === change.id)?.name ?? change.id} »</p>;
      break;
    case 'mode':
      details = <p className="font-medium">{nameOfFeature(features, change.feature_key)} · Passage en mode {modeLabels[change.mode]}</p>;
      break;
  }

  return <div className="space-y-2 break-words rounded-lg border border-border bg-muted/45 p-3 text-sm">
    {details}
    <p className="border-t border-border pt-2 font-semibold">{impact.organization_count} entreprise{impact.organization_count === 1 ? '' : 's'} concernée{impact.organization_count === 1 ? '' : 's'}</p>
    <dl className="grid gap-1 text-muted-foreground sm:grid-cols-3">
      <div><dt className="text-xs">Entreprises gagnant un droit</dt><dd className="font-medium text-foreground">{impact.enabled_count}</dd></div>
      <div><dt className="text-xs">Entreprises perdant un droit</dt><dd className="font-medium text-foreground">{impact.disabled_count}</dd></div>
      {impact.quota_changed_count > 0 && <div><dt className="text-xs">Entreprises dont le bonus change</dt><dd className="font-medium text-foreground">{impact.quota_changed_count}</dd></div>}
    </dl>

    {(impact.scheduled_upgrade_organization_count ?? 0) > 0 && <div className="space-y-1 rounded-md border border-amber-400/25 bg-amber-400/10 p-2 text-sm text-amber-100">
      <p>Surclassements programmés · {impact.scheduled_upgrade_organization_count} entreprise(s) potentiellement concernée(s).</p>
      <p className="text-xs">Estimation selon les entreprises éligibles aujourd’hui.</p>
      {impact.scheduled_upgrade_campaigns?.length ? <ul className="max-h-24 list-disc space-y-0.5 overflow-y-auto pl-4 text-xs">
        {impact.scheduled_upgrade_campaigns.map(campaign => <li key={campaign.id}>{campaign.name} · {formatParis(campaign.starts_at)} · {campaign.organization_count} entreprise(s)</li>)}
      </ul> : null}
    </div>}
    {impact.organizations.length > 0 && <details>
      <summary className="w-fit cursor-pointer text-cyan-200">Voir les entreprises</summary>
      <ul className="mt-1 max-h-24 list-disc space-y-1 overflow-y-auto pl-4 text-muted-foreground">
        {impact.organizations.map(company => <li key={company.organization_id}>{nameOfOrganization(company)} · {nameOfTier(tiers, company.tier)}</li>)}
      </ul>
      {impact.organization_count > impact.organizations.length && <p className="mt-1 text-xs text-muted-foreground">Premières entreprises affichées.</p>}
    </details>}
  </div>;
}
