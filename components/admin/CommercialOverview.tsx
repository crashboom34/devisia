import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Building2, Clock3, Gauge, Gift, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { Chip, EmptyState, SectionTitle, surfaceClass } from './CommercialControls';
import { campaignStatus, nameOfOrganization, type Snapshot } from './commercial-access';

const numberFormat = new Intl.NumberFormat('fr-FR');
const quantity = (count: number, singular: string, plural: string) =>
  numberFormat.format(count) + ' ' + (count > 1 ? plural : singular);
const monthFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: 'long' });

type QuotaUsage = {
  period_start: string;
  quota_key: string;
  finalized: number;
  reserved: number;
  organization_count: number;
  organizations: { organization_id: string; finalized: number; reserved: number }[];
};

export default function CommercialOverview({
  snapshot, now, setTab,
}: {
  snapshot: Snapshot;
  now: number;
  setTab: (tab: string) => void;
}) {
  const { stats, tiers, offers } = snapshot;
  const [quotaUsage, setQuotaUsage] = useState<QuotaUsage | null>(null);
  const [quotaError, setQuotaError] = useState(false);
  const currentMonth = new Date(now).toISOString().slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const activeBonuses = snapshot.campaigns.filter(item => item.action === 'quota_bonus' && campaignStatus(item, now) === 'En cours');

  useEffect(() => {
    if (!snapshot.supported_quotas.length) return;
    let active = true;
    async function readQuotaUsage() {
      try {
        const { data, error } = await supabase.rpc('get_commercial_quota_usage_admin', month === currentMonth
          ? undefined : { p_period_start: month + '-01' });
        if (error || !data || typeof data.period_start !== 'string'
          || typeof data.finalized !== 'number' || typeof data.reserved !== 'number'
          || !Array.isArray(data.organizations)) throw new Error('Invalid quota response');
        if (active) setQuotaUsage(data);
      } catch {
        if (active) setQuotaError(true);
      }
    }
    void readQuotaUsage();
    return () => { active = false; };
  }, [snapshot, month, currentMonth]);

  const metrics = [
    { label: 'Entreprises', count: snapshot.organizations.length, Icon: Building2, text: 'Utilisez les fiches pour vérifier un accès.' },
    { label: 'Droits individuels actifs', count: stats.active_overrides, Icon: ShieldCheck, text: numberFormat.format(stats.permanent_overrides) + ' sans expiration' },
    { label: 'Avantages en cours', count: stats.active_campaigns, Icon: Gift, text: numberFormat.format(stats.permanent_campaigns) + ' sans expiration' },
    { label: 'Expirent dans les 7 jours', count: stats.expiring_overrides + stats.expiring_campaigns, Icon: Clock3, text: quantity(stats.expiring_overrides, 'droit individuel', 'droits individuels') + ' · ' + quantity(stats.expiring_campaigns, 'avantage', 'avantages') },
  ];

  return <section className="space-y-5">
    <SectionTitle title="Vue d’ensemble" description="Suivez les droits commerciaux, les avantages en cours et les prochaines expirations." />
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
      {metrics.map(({ label, count, text, Icon }) => (
        <article className={cn(surfaceClass, 'min-w-0 p-3 sm:p-4')} key={label}>
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-medium text-muted-foreground">{label}</h3>
            <Icon className="hidden h-4 w-4 shrink-0 text-cyan-300 sm:block" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{numberFormat.format(count)}</p>
          <p className="mt-2 text-xs text-muted-foreground">{text}</p>
        </article>
      ))}
    </div>

    <div className="grid gap-3 lg:grid-cols-2">
      <section className={cn(surfaceClass, 'space-y-4 p-4 sm:p-5')}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="font-semibold">Répartition par offre</h3>
          <Button size="sm" variant="ghost" type="button" onClick={() => setTab('offers')}>Matrice des offres <ArrowRight className="h-4 w-4" aria-hidden="true" /></Button>
        </div>
        <dl className="divide-y divide-border">
          {tiers.map(tier => {
            const count = offers[tier.name].length;
            return <div key={tier.name} className="flex flex-wrap items-center justify-between gap-1 py-3 text-sm first:pt-0 last:pb-0">
              <dt className="font-medium">{tier.display_name}</dt>
              <dd className="flex flex-wrap items-center gap-2">
                <span>{quantity(stats.tier_counts[tier.name] ?? 0, 'entreprise', 'entreprises')}</span>
                <Chip>{quantity(count, 'fonctionnalité incluse', 'fonctionnalités incluses')}</Chip>
              </dd>
            </div>;
          })}
        </dl>
      </section>

      <section className={cn(surfaceClass, 'space-y-4 p-4 sm:p-5')}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold"><Gauge className="h-4 w-4 text-cyan-300" aria-hidden="true" /> Bonus et consommation IA</h3>
          <Button size="sm" variant="ghost" type="button" onClick={() => setTab('campaigns')}>Voir les avantages <ArrowRight className="h-4 w-4" aria-hidden="true" /></Button>
        </div>
        {activeBonuses.length > 0
          ? <ul className="space-y-2 break-words text-sm">{activeBonuses.map(campaign => <li className="flex flex-wrap items-center gap-2" key={campaign.id}>
            <span>{campaign.name}</span>
            <Chip tone="positive">+{numberFormat.format(campaign.quota_bonus ?? 0)} par entreprise éligible</Chip>
          </li>)}</ul>
          : <p className="text-sm text-muted-foreground">Aucun bonus de quota actif.</p>}
        {snapshot.supported_quotas.length > 0 && <div className="max-w-xs space-y-1.5">
          <Label htmlFor="commercial-bonus-month">Mois de consommation (UTC)</Label>
          <Input id="commercial-bonus-month" className="[color-scheme:dark]" type="month" max={currentMonth} value={month} onChange={event => {
            const nextMonth = event.target.value || currentMonth;
            if (nextMonth === month) return;
            setMonth(nextMonth);
            setQuotaUsage(null);
            setQuotaError(false);
          }} />
        </div>}
        {quotaUsage && <div className="space-y-3 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">{monthFormat.format(new Date(quotaUsage.period_start))} · {snapshot.supported_quotas.find(quota => quota.key === quotaUsage.quota_key)?.label ?? 'Générations de devis IA'}</p>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Unités de bonus consommées</dt><dd className="mt-1 text-xl font-semibold">{numberFormat.format(quotaUsage.finalized)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Unités de bonus réservées</dt><dd className="mt-1 text-xl font-semibold">{numberFormat.format(quotaUsage.reserved)}</dd></div>
          </dl>
          {quotaUsage.organizations.length > 0 && <details className="text-sm">
            <summary className="w-fit cursor-pointer text-cyan-200">Détail par entreprise</summary>
            <dl className="mt-2 divide-y divide-border">
              {quotaUsage.organizations.map(item => {
                const company = snapshot.organizations.find(organization => organization.organization_id === item.organization_id);
                return <div className="flex flex-wrap justify-between gap-1 py-2" key={item.organization_id}>
                  <dt className="min-w-0 break-words">{company ? nameOfOrganization(company) : item.organization_id.slice(0, 8)}</dt>
                  <dd className="text-muted-foreground">{item.finalized} finalisée(s) · {item.reserved} réservée(s)</dd>
                </div>;
              })}
            </dl>
            {quotaUsage.organization_count > quotaUsage.organizations.length && <p className="mt-2 text-xs text-muted-foreground">Détail limité aux {quotaUsage.organizations.length} premières entreprises. Le total inclut {quotaUsage.organization_count} entreprises.</p>}
          </details>}
        </div>}
        <Button asChild size="sm" variant="link" className="-ml-2"><Link href="/admin/ai">Ouvrir le centre IA</Link></Button>
        {quotaError && <p role="status" className="text-sm text-amber-200">La consommation du bonus n’a pas pu être chargée.</p>}
      </section>
    </div>

    <section className={cn(surfaceClass, 'space-y-3 p-4 sm:p-5')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold">Décisions commerciales récentes</h3>
        <Button size="sm" variant="ghost" type="button" onClick={() => setTab('audit')}>Ouvrir l’historique <ArrowRight className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
      {snapshot.audit.length
        ? <ol className="space-y-2">{snapshot.audit.slice(0, 3).map(entry => <li className="break-words rounded-lg border border-border p-3 text-sm" key={entry.id}>{entry.reason}</li>)}</ol>
        : <EmptyState>Aucune décision commerciale enregistrée.</EmptyState>}
    </section>
  </section>;
}
