'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BriefcaseBusiness, ChevronRight, ShieldAlert } from 'lucide-react';
import { DashboardLayout } from '@/components/DashboardLayout';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/dashboard/PageHeader';
import { EmptyState } from '@/components/dashboard/EmptyState';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { resolveWorkspace } from '@/components/dashboard/useWorkspace';
import { workspaceLink } from '@/lib/workspace';
import { formatCurrencyEUR } from '@/lib/pricing/engine';
import { costCoverageNotice, reliableMarginCents, type CostCoverage } from '@/lib/internal-costs';
import { supabase } from '@/lib/supabase';

interface JobRow {
  id: string;
  name: string;
  client_name: string | null;
  status: 'planned' | 'active' | 'paused' | 'completed' | 'cancelled';
  sold_total_ht_cents: number;
  created_at: string;
  internal_costs_visible: boolean;
}

/** Internal figures of a job, returned only to the people allowed to see them. */
interface JobBudget {
  id: string;
  initial_budget_cents: number;
  coverage?: CostCoverage | null;
  job_budget_snapshots: Array<{
    sold_total_ht_cents: number;
    material_cents: number;
    labor_cents: number;
    subcontract_cents: number;
    equipment_cents: number;
    other_cents: number;
  }>;
}

export default function JobsPage() {
  const { user, loading: authLoading } = useAuthGuard();
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [budgets, setBudgets] = useState<Map<string, JobBudget>>(new Map());
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [org, setOrg] = useState<string>();
  useEffect(() => {
    if (authLoading || !user) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setLoadError(false);
    setJobs([]);
    void resolveWorkspace(signal).then(async (scope) => {
      if (signal.aborted) return;
      setOrg(scope.org);
      const canUseJobs = scope.enabled.includes('job_management');
      setAllowed(canUseJobs);
      if (!canUseJobs) return;
      const result = await supabase.rpc('list_organization_jobs', { p_organization_id: scope.org }).abortSignal(signal);
      if (result.error) throw result.error;
      const rows = (result.data || []) as JobRow[];
      const loaded = new Map<string, JobBudget>();
      if (rows.some((job) => job.internal_costs_visible)) {
        const [budgetResult, coverageResult] = await Promise.all([
          supabase.from('jobs')
            .select('id, initial_budget_cents, job_budget_snapshots(sold_total_ht_cents, material_cents, labor_cents, subcontract_cents, equipment_cents, other_cents)')
            .eq('organization_id', scope.org).eq('job_budget_snapshots.version', 1).abortSignal(signal),
          supabase.rpc('list_job_cost_coverage', { p_organization_id: scope.org }).abortSignal(signal),
        ]);
        if (budgetResult.error) throw budgetResult.error;
        if (coverageResult.error) throw coverageResult.error;
        const coverages = new Map(((coverageResult.data || []) as Array<{ job_id: string; cost_coverage: CostCoverage | null }>)
          .map((entry) => [entry.job_id, entry.cost_coverage]));
        for (const budget of (budgetResult.data || []) as JobBudget[]) loaded.set(budget.id, { ...budget, coverage: coverages.get(budget.id) });
      }
      if (!signal.aborted) { setBudgets(loaded); setJobs(rows); }
    }).catch(() => { if (!signal.aborted) setLoadError(true); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [authLoading, user]);

  return (
    <DashboardLayout org={org}>
      <div className="max-w-7xl mx-auto space-y-6">
        <PageHeader title="Chantiers" subtitle="Du budget accepté aux coûts réellement engagés." breadcrumbs={[{ label: 'Tableau de bord', href: workspaceLink('/dashboard', org) }, { label: 'Chantiers' }]} />

        {loadError ? (
          <div role="alert" className="py-16 text-center text-slate-400">Les chantiers sont indisponibles.</div>
        ) : !loading && allowed === false ? (
          <Card className="bg-slate-800/40 border-slate-700/40">
            <CardContent className="p-8 text-center">
              <ShieldAlert className="h-10 w-10 text-amber-400 mx-auto mb-3" />
              <h2 className="text-lg font-semibold text-white">Suivi chantier disponible avec Business</h2>
              <p className="text-sm text-slate-400 mt-2">Starter conserve la création de devis et le calcul de coûts de base.</p>
              <Link href="/pricing" className="inline-block mt-4 text-cyan-400 hover:text-cyan-300">Comparer les offres</Link>
            </CardContent>
          </Card>
        ) : loading ? (
          <div className="py-16 text-center text-slate-400">Chargement des chantiers…</div>
        ) : jobs.length === 0 ? (
          <EmptyState icon={BriefcaseBusiness} title="Aucun chantier" description="Acceptez un devis pour figer son budget initial et créer le chantier." />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {jobs.map((job) => {
              const internal = budgets.get(job.id);
              const budget = internal?.job_budget_snapshots[0];
              const costs = budget && [budget.material_cents, budget.labor_cents, budget.subcontract_cents, budget.equipment_cents, budget.other_cents];
              const initialBudget = costs?.reduce((total, amount) => total + amount, 0);
              const validBaseline = budget && Number.isSafeInteger(budget.sold_total_ht_cents) && budget.sold_total_ht_cents === job.sold_total_ht_cents
                && costs?.every((amount) => Number.isSafeInteger(amount) && amount >= 0)
                && Number.isSafeInteger(initialBudget) && initialBudget === internal?.initial_budget_cents;
              const baselineMissing = job.internal_costs_visible && !validBaseline;
              const plannedMargin = internal && validBaseline ? reliableMarginCents(budget.sold_total_ht_cents - internal.initial_budget_cents, internal.coverage) : null;
              return (
                <Link key={job.id} href={`/dashboard/jobs/${job.id}`} className="min-w-0">
                  <Card className="h-full min-w-0 bg-slate-800/50 border-slate-700/40 hover:border-cyan-500/40 transition-colors">
                    <CardContent className="p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="font-semibold text-white truncate">{job.name}</h2>
                          <p className="text-xs text-slate-500 mt-1">{job.client_name || 'Client à préciser'}</p>
                        </div>
                        <span className="text-[11px] rounded-full bg-cyan-500/10 text-cyan-300 px-2 py-1">{job.status}</span>
                      </div>
                      {baselineMissing ? <p className="text-sm text-amber-300">Référence budgétaire indisponible.</p> : <div className="grid grid-cols-2 gap-3 text-sm">
                        <div><p className="text-slate-500 text-xs">Vendu initial HT</p><p className="text-white font-semibold">{formatCurrencyEUR(job.sold_total_ht_cents / 100)}</p></div>
                        {job.internal_costs_visible && <div><p className="text-slate-500 text-xs">Marge initiale</p>{plannedMargin === null
                          ? <p className="text-amber-300 font-semibold" title={costCoverageNotice(internal?.coverage) ?? undefined}>Non calculable</p>
                          : <p className={plannedMargin >= 0 ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>{formatCurrencyEUR(plannedMargin / 100)}</p>}</div>}
                      </div>}
                      <div className="flex items-center justify-between text-xs text-slate-500"><span>{new Date(job.created_at).toLocaleDateString('fr-FR')}</span><span className="flex items-center gap-1 text-cyan-400">Ouvrir <ChevronRight className="h-3.5 w-3.5" /></span></div>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
