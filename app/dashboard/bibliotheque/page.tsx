'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, BookMarked, Pencil, Plus, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { DashboardLayout } from '@/components/DashboardLayout';
import { PageHeader } from '@/components/dashboard/PageHeader';
import AssemblyEditorDialog from '@/components/library/AssemblyEditorDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { getOrganizationEntitlements, hasEntitlement } from '@/lib/entitlements';
import { formatCurrencyEUR } from '@/lib/pricing/engine';
import { archiveAssembly, assemblyEconomics, LibraryError, listAssemblies, type QuoteAssembly } from '@/lib/quote-assemblies';
import { supabase } from '@/lib/supabase';
import { folded, organizationFilter, workspaceLink } from '@/lib/workspace';

function percent(value: number | null) {
  return value === null ? '—' : `${(value * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
}

export default function LibraryPage() {
  const { user, loading: authLoading } = useAuthGuard();
  const [organizationId, setOrganizationId] = useState('');
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [assemblies, setAssemblies] = useState<QuoteAssembly[]>([]);
  const [query, setQuery] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<QuoteAssembly | undefined>();
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const requested = organizationFilter(new URLSearchParams(location.search));
    let membershipQuery = supabase.from('organization_members').select('organization_id')
      .eq('user_id', user.id).in('role', ['owner', 'admin']);
    if (requested) membershipQuery = membershipQuery.eq('organization_id', requested);
    const membership = await membershipQuery.limit(1).maybeSingle();
    if (membership.error) throw membership.error;
    const orgId = membership.data?.organization_id || '';
    setOrganizationId(orgId);
    if (!orgId) { setAllowed(false); return; }
    const access = await getOrganizationEntitlements(orgId);
    const canUse = hasEntitlement(access.entitlements, 'library_assemblies');
    setAllowed(canUse);
    if (canUse) setAssemblies(await listAssemblies(orgId));
  }, [user]);

  useEffect(() => {
    if (authLoading || !user) return;
    load()
      .catch((caught) => {
        setAssemblies([]);
        setAllowed(caught instanceof LibraryError && caught.code === '42501' ? false : null);
        toast.error(caught instanceof LibraryError ? caught.message : 'Chargement de la bibliothèque impossible');
      })
      .finally(() => setLoading(false));
  }, [authLoading, user, load]);

  const visible = useMemo(() => {
    const needle = folded(query);
    return assemblies.filter((item) => !needle || folded(`${item.name} ${item.description}`).includes(needle));
  }, [assemblies, query]);
  const incomplete = assemblies.filter((item) => !assemblyEconomics(item).complete).length;

  function openEditor(assembly?: QuoteAssembly) {
    setEditing(assembly);
    setEditorOpen(true);
  }

  function saved(assembly: QuoteAssembly) {
    setAssemblies((current) => {
      const others = current.filter((item) => item.id !== assembly.id);
      return [...others, assembly].sort((left, right) => left.name.localeCompare(right.name, 'fr'));
    });
  }

  async function archive(assembly: QuoteAssembly) {
    if (archivingId) return;
    if (!window.confirm(`Archiver « ${assembly.name} » ? Les devis existants ne changent pas.`)) return;
    setArchivingId(assembly.id);
    try {
      await archiveAssembly(organizationId, assembly);
      setAssemblies((current) => current.filter((item) => item.id !== assembly.id));
      toast.success('Ouvrage archivé.');
    } catch (caught) {
      toast.error(caught instanceof LibraryError ? caught.message : 'L’ouvrage n’a pas pu être archivé.');
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <DashboardLayout org={organizationId || undefined}>
      <div className="max-w-6xl mx-auto space-y-5 min-w-0">
        <PageHeader title="Bibliothèque d’ouvrages"
          subtitle="Vos ouvrages types, prêts à insérer dans un devis. Les coûts internes ne figurent jamais sur le devis client."
          breadcrumbs={[{ label: 'Tableau de bord', href: workspaceLink('/dashboard', organizationId || undefined) }, { label: 'Bibliothèque' }]} />
        {loading ? <div role="status" className="py-16 text-center text-slate-400">Chargement…</div>
          : allowed === false ? (
            <Card className="bg-slate-800/40 border-slate-700/40"><CardContent className="p-8 text-center">
              <ShieldAlert className="h-10 w-10 text-amber-400 mx-auto mb-3" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-white">Bibliothèque non disponible</h2>
              <p className="mt-2 text-sm text-slate-400">Elle est réservée aux administrateurs des entreprises pour lesquelles elle a été ouverte.</p>
            </CardContent></Card>
          ) : allowed === null ? (
            <p role="alert" className="py-16 text-center text-red-300">La bibliothèque n’a pas pu être chargée. Rechargez la page.</p>
          ) : (<>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-2">
                <Label htmlFor="library-search">Rechercher un ouvrage</Label>
                <Input id="library-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)}
                  maxLength={80} placeholder="Nom ou description" className="min-h-11 text-base" />
              </div>
              <Button type="button" variant="primary" className="min-h-11" onClick={() => openEditor()}>
                <Plus className="h-4 w-4" aria-hidden="true" />Nouvel ouvrage
              </Button>
            </div>
            <p className="text-sm text-slate-400">
              {assemblies.length} ouvrage{assemblies.length > 1 ? 's' : ''} actif{assemblies.length > 1 ? 's' : ''}
              {incomplete > 0 && <span className="text-amber-300"> · {incomplete} aux coûts incomplets, sans marge calculée</span>}
            </p>
            {assemblies.length === 0 ? (
              <Card className="bg-slate-800/40 border-slate-700/40"><CardContent className="p-8 text-center">
                <BookMarked className="h-10 w-10 text-cyan-400 mx-auto mb-3" aria-hidden="true" />
                <h2 className="text-lg font-semibold text-white">Aucun ouvrage pour l’instant</h2>
                <p className="mt-2 text-sm text-slate-400">Créez-en un ici, ou enregistrez une ligne d’un devis brouillon depuis son mode modification.</p>
              </CardContent></Card>
            ) : visible.length === 0 ? <p className="text-sm text-slate-400">Aucun ouvrage ne correspond à cette recherche.</p> : (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {visible.map((item) => {
                  const economics = assemblyEconomics(item);
                  return (
                    <li key={item.id} className="rounded-xl border border-slate-700/40 bg-slate-900/30 p-4 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="break-words font-semibold text-white">{item.name}</h2>
                          {item.description && <p className="mt-1 break-words text-xs text-slate-400">{item.description}</p>}
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label={`Modifier ${item.name}`} onClick={() => openEditor(item)}><Pencil className="h-4 w-4" /></Button>
                          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 text-red-300" aria-label={`Archiver ${item.name}`} disabled={archivingId === item.id} onClick={() => archive(item)}><Archive className="h-4 w-4" /></Button>
                        </div>
                      </div>
                      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                        <div><dt className="text-xs text-slate-500">Prix de vente</dt><dd className="text-slate-200">{formatCurrencyEUR(item.unit_price_ht)} HT / {item.unit}</dd></div>
                        <div><dt className="text-xs text-slate-500">TVA</dt><dd className="text-slate-200">{item.tva_percent.toLocaleString('fr-FR')} %</dd></div>
                        <div><dt className="text-xs text-slate-500">Coût / {item.unit}</dt><dd className="text-slate-200">{economics.complete ? formatCurrencyEUR(economics.costPerUnit ?? 0) : 'Incomplet'}</dd></div>
                        <div><dt className="text-xs text-slate-500">Taux de marque</dt><dd className={(economics.marginPerUnit ?? 0) < 0 ? 'text-red-300' : 'font-semibold text-cyan-300'}>{percent(economics.markRate)}</dd></div>
                      </dl>
                      {(item.price_source || item.price_observed_on) && (
                        <p className="mt-2 text-xs text-slate-500">Prix : {[item.price_source, item.price_observed_on && new Date(`${item.price_observed_on}T00:00:00`).toLocaleDateString('fr-FR')].filter(Boolean).join(' · ')}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>)}
        {organizationId && <AssemblyEditorDialog organizationId={organizationId} open={editorOpen} onOpenChange={setEditorOpen}
          existing={editing} onSaved={saved} />}
      </div>
    </DashboardLayout>
  );
}
