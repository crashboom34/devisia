'use client';
/* eslint-disable react-hooks/exhaustive-deps */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileText } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import DuplicateQuoteDialog from '@/components/DuplicateQuoteDialog';
import { DashboardLayout } from '@/components/DashboardLayout';
import { PageHeader } from '@/components/dashboard/PageHeader';
import { FilterBar } from '@/components/dashboard/FilterBar';
import { EmptyState } from '@/components/dashboard/EmptyState';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { estimateTtcAfterDiscount } from '@/lib/manual-estimate';
import { pageRows, organizationFilter, workspaceLink } from '@/lib/workspace';

interface Estimate {
  id: string;
  project_id: string;
  organization_id: string;
  quote_title: string | null;
  client_name: string | null;
  estimate_number: string | null;
  scenario_type: string;
  total_ttc: number;
  discount_amount?: number | null;
  created_at: string;
  estimate_date: string | null;
  validity_days: number | null;
  quote_status: string;
  projects?: {
    title: string;
    client_name: string | null;
  };
}

const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const statusLabels: Record<string, string> = {
  draft: 'Brouillon', sent: 'Envoyé', accepted: 'Accepté', rejected: 'Rejeté', expired: 'Expiré',
};

function validUntil(estimate: Estimate) {
  if (!estimate.estimate_date || estimate.validity_days === null) return 'À préciser';
  const date = new Date(estimate.estimate_date);
  date.setUTCDate(date.getUTCDate() + estimate.validity_days);
  return date.toLocaleDateString('fr-FR', { timeZone: 'UTC' });
}

export default function QuotesPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuthGuard();
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [filteredEstimates, setFilteredEstimates] = useState<Estimate[]>([]);
  const [adminOrganizations, setAdminOrganizations] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [searchValue, setSearchValue] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loadError, setLoadError] = useState(false);
  const [scoped, setScoped] = useState<string>();

  useEffect(() => {
    const statuses = new URLSearchParams(location.search).getAll('statut');
    if (statuses.length === 1 && ['draft', 'sent', 'accepted'].includes(statuses[0])) setStatusFilter(statuses[0]);
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    loadEstimates();
  }, [authLoading, user]);

  useEffect(() => {
    filterEstimates();
  }, [estimates, searchValue, statusFilter]);

  const loadEstimates = async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(false);
    try {
      const org = organizationFilter(new URLSearchParams(location.search));
      setScoped(org);
      const [data, memberships] = await Promise.all([
        pageRows<Estimate>(async (lo, hi) => {
          let query = supabase.from('estimates')
            .select('id, project_id, organization_id, quote_title, client_name, estimate_number, scenario_type, total_ttc, discount_amount, created_at, estimate_date, validity_days, quote_status, projects(title, client_name)')
            .eq('user_id', user.id).eq('estimate_kind', 'quote');
          if (org) query = query.eq('organization_id', org);
          const result = await query.order('created_at', { ascending: false }).order('id').range(lo, hi);
          return { error: result.error, data: result.data as unknown as Estimate[] | null };
        }),
        supabase.from('organization_members').select('organization_id,role').eq('user_id', user.id),
      ]);
      if (org && (memberships.error || !memberships.data?.some(row => row.organization_id === org))) {
        throw new Error('Entreprise inaccessible');
      }
      setEstimates(data);
      setAdminOrganizations(new Set(memberships.error ? [] : memberships.data
        ?.filter(row => ['owner', 'admin'].includes(row.role)).map(row => row.organization_id)));
    } catch {
      setEstimates([]);
      setAdminOrganizations(new Set());
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  const filterEstimates = () => {
    let filtered = [...estimates];

    if (searchValue) {
      filtered = filtered.filter(est =>
        est.quote_title?.toLowerCase().includes(searchValue.toLowerCase()) ||
        est.estimate_number?.toLowerCase().includes(searchValue.toLowerCase()) ||
        est.projects?.title?.toLowerCase().includes(searchValue.toLowerCase()) ||
        est.id.toLowerCase().includes(searchValue.toLowerCase())
      );
    }

    if (statusFilter !== 'all') {
      filtered = filtered.filter(est => est.quote_status === statusFilter);
    }

    setFilteredEstimates(filtered);
  };

  const calculateStats = () => {
    const total = estimates.length;
    const totalValue = estimates.reduce((sum, est) => sum + estimateTtcAfterDiscount(est), 0);
    const approved = estimates.filter(e => e.quote_status === 'accepted');
    const approvedValue = approved.reduce((sum, est) => sum + estimateTtcAfterDiscount(est), 0);
    const conversionRate = total > 0 ? ((approved.length / total) * 100).toFixed(0) : 0;

    return {
      total,
      totalValue,
      approvedValue,
      approvedCount: approved.length,
      expiredCount: estimates.filter(e => e.quote_status === 'expired').length,
      conversionRate,
    };
  };

  const stats = calculateStats();

  function duplicateAction(estimate: Estimate, className?: string) {
    if (!adminOrganizations.has(estimate.organization_id)) return null;
    return <DuplicateQuoteDialog estimateId={estimate.id} projectId={estimate.project_id}
      projectTitle={estimate.projects?.title} quoteTitle={estimate.quote_title}
      clientName={estimate.client_name || estimate.projects?.client_name} className={className} />;
  }

  const getStatusStyle = (status: string) => {
    const styles: Record<string, string> = {
      accepted: 'bg-emerald-500/10 text-emerald-400',
      rejected: 'bg-red-500/10 text-red-400',
      sent: 'bg-cyan-500/10 text-cyan-400',
    };
    return styles[status] || 'bg-slate-500/10 text-slate-400';
  };

  return (
    <DashboardLayout org={scoped}>
      <div className="max-w-7xl mx-auto space-y-5 lg:space-y-8">
        <PageHeader
          title="Devis"
          breadcrumbs={[
            { label: 'Tableau de bord', href: workspaceLink('/dashboard', scoped) },
            { label: 'Devis' },
          ]}
        />

        {scoped && <a className="text-sm text-cyan-200 underline" href="/dashboard/quotes">Afficher mes devis de toutes les entreprises</a>}
        {!loadError && !loading && <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-y border-slate-700/70 py-4 sm:grid-cols-4">
          {[
            ['Devis', stats.total],
            ['Montant total TTC', euro.format(stats.totalValue)],
            ['Montant accepté TTC', euro.format(stats.approvedValue)],
            ['Taux d’acceptation', stats.conversionRate + ' %'],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-300">{label}</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-white">{value}</dd>
            </div>
          ))}
        </dl>}

        <FilterBar
          searchValue={searchValue}
          onSearchChange={setSearchValue}
          searchPlaceholder="Rechercher..."
          statusFilter={statusFilter}
          onStatusChange={setStatusFilter}
          statusOptions={[
            { value: 'draft', label: 'Brouillon' }, { value: 'sent', label: 'Envoyé' },
            { value: 'accepted', label: 'Accepté' }, { value: 'rejected', label: 'Rejeté' },
            { value: 'expired', label: 'Expiré' },
          ]}
          onRefresh={loadEstimates}
        />

        {loadError ? <p role="alert" className="text-amber-200">Liste indisponible. Actualisez pour réessayer.</p> : loading ? (
          <div className="flex justify-center items-center py-16">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cyan-600"></div>
          </div>
        ) : filteredEstimates.length === 0 && estimates.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="Aucun devis"
            description="Créez un dossier de chantier pour préparer votre premier devis."
            action={{
              label: 'Créer un devis',
              onClick: () => router.push(workspaceLink('/project/new?mode=devis', scoped)),
            }}
          />
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="space-y-2.5 xl:hidden">
              {filteredEstimates.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-8">Aucun devis avec ces filtres</p>
              ) : (
                filteredEstimates.map((estimate) => (
                  <div key={estimate.id} className="space-y-3 rounded-xl border border-slate-700/40 bg-slate-800/50 p-3.5">
                    <a className="block" href={`/project/${estimate.project_id}?devis=${estimate.id}`}>
                      <div className="flex items-start justify-between mb-2">
                        <div className="min-w-0 flex-1 mr-3">
                          <p className="font-medium text-sm text-white truncate">{estimate.quote_title || estimate.projects?.title || 'Projet'}</p>
                          <p className="mt-0.5 truncate text-xs text-slate-400">{estimate.estimate_number || `#${estimate.id.slice(0, 8)}`}</p>
                        </div>
                        <span className={`inline-flex px-2 py-0.5 text-[10px] font-medium rounded-full ${getStatusStyle(estimate.quote_status)}`}>
                          {statusLabels[estimate.quote_status] ?? 'À vérifier'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-400">
                          {new Date(estimate.estimate_date ?? estimate.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}
                        </span>
                        <span className="text-sm font-bold text-white">
                          {euro.format(estimateTtcAfterDiscount(estimate))}
                        </span>
                      </div>
                    </a>
                    {duplicateAction(estimate, 'w-full')}
                  </div>
                ))
              )}
              {filteredEstimates.length > 0 && (
                <p className="text-center text-xs text-slate-400 pt-2">
                  {filteredEstimates.length} devis
                </p>
              )}
            </div>

            {/* Desktop Table View */}
            <div className="hidden xl:block bg-slate-800/40 border border-slate-700/40 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="relative w-full [&_th]:px-3 [&_td]:px-3 [&_th]:whitespace-nowrap">
                  <thead>
                    <tr className="bg-slate-900/60 border-b border-slate-700/40">
                      <th className="px-6 py-3.5 text-left text-xs font-semibold text-slate-400 uppercase tracking-wider">Devis</th>
                      <th className="px-6 py-3.5 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">Client</th>
                      <th className="px-6 py-3.5 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">Date</th>
                      <th className="px-6 py-3.5 text-left text-xs font-medium text-slate-400 uppercase tracking-wider">Validité</th>
                      <th className="px-6 py-3.5 text-right text-xs font-medium text-slate-400 uppercase tracking-wider">Montant TTC</th>
                      <th className="px-6 py-3.5 text-center text-xs font-medium text-slate-400 uppercase tracking-wider">Statut</th>
                      <th className="px-6 py-3.5 text-right text-xs font-medium text-slate-400 uppercase tracking-wider"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/40">
                    {filteredEstimates.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-6 py-10 text-center text-slate-400 text-sm">Aucun devis avec ces filtres</td>
                      </tr>
                    ) : (
                      filteredEstimates.map((estimate) => (
                        <tr key={estimate.id} className="hover:bg-slate-900/40 transition-colors">
                          <td className="min-w-[9rem] max-w-[18rem] py-3.5 [overflow-wrap:anywhere]">
                            <a className="block rounded py-1 text-sm font-semibold text-cyan-300 hover:underline focus-visible:outline focus-visible:outline-2" href={`/project/${estimate.project_id}?devis=${estimate.id}`}>{estimate.quote_title || estimate.estimate_number || `#${estimate.id.slice(0, 8)}`}</a>
                            {estimate.quote_title && estimate.estimate_number && <span title={estimate.estimate_number} className="block max-w-[12rem] truncate text-xs text-slate-400 2xl:max-w-[16rem]">{estimate.estimate_number}</span>}
                          </td>
                          <td className="min-w-[7rem] max-w-[18rem] py-3.5 [overflow-wrap:anywhere]"><span className="text-sm text-slate-300">{estimate.client_name || estimate.projects?.client_name || estimate.projects?.title || '—'}</span></td>
                          <td className="px-6 py-3.5 whitespace-nowrap"><span className="text-sm text-slate-400">{new Date(estimate.estimate_date ?? estimate.created_at).toLocaleDateString('fr-FR')}</span></td>
                          <td className="px-6 py-3.5 whitespace-nowrap"><span className="text-sm text-slate-400">{validUntil(estimate)}</span></td>
                          <td className="px-6 py-3.5 whitespace-nowrap text-right"><span className="text-sm font-semibold text-white">{euro.format(estimateTtcAfterDiscount(estimate))}</span></td>
                          <td className="px-6 py-3.5 whitespace-nowrap text-center">
                            <span className={`inline-flex px-2 py-1 text-xs font-medium rounded-full ${getStatusStyle(estimate.quote_status)}`}>{statusLabels[estimate.quote_status] ?? 'À vérifier'}</span>
                          </td>
                          <td className="px-6 py-3.5 whitespace-nowrap text-right">
                            <div className="flex items-center justify-end gap-1">
                              {duplicateAction(estimate)}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {filteredEstimates.length > 0 && (
                <div className="px-6 py-3.5 border-t border-slate-700/40 text-sm text-slate-400">
                  {filteredEstimates.length} devis au total
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
