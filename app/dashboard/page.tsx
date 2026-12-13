'use client';

import { useMemo, useState } from 'react';
import { ArrowRight, Building2, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, FilePenLine,
  FolderOpen, FolderPlus, Plus, RefreshCw, Send, Settings2, Star } from 'lucide-react';
import { Sidebar, WorkspaceBrand } from '@/components/Sidebar';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import UserMenu from '@/components/UserMenu';
import { StatusBadge } from '@/components/ui/status-badge';
import AdminPlanSimulator from '@/components/AdminPlanSimulator';
import { WorkspaceActions } from '@/components/dashboard/WorkspaceActions';
import { WorkspaceSearch } from '@/components/dashboard/WorkspaceSearch';
import { useWorkspace } from '@/components/dashboard/useWorkspace';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { calculateDashboardEstimateMetrics } from '@/lib/dashboard-metrics';
import { filterProjects, projectLink, workspaceLink, type ProjectFilter, type QuoteSummary } from '@/lib/workspace';

const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const when = (date: string) => Number.isFinite(Date.parse(date)) ? shortDate.format(new Date(date)) : '';
const quoteLink = (quote: QuoteSummary) => projectLink(quote.project_id) + '?devis=' + encodeURIComponent(quote.id);

export default function DashboardPage() {
  const { user, loading, error } = useAuthGuard();
  if (error) return <p role="alert" className="p-6">{error.message}</p>;
  if (loading || !user) return <p className="workspace min-h-screen p-6" role="status">Ouverture de votre espace…</p>;
  return <Activity key={user.id} userId={user.id} />;
}

function Activity({ userId }: { userId: string }) {
  const { view, refresh, setRequested, requested, error, save, saveError, saving } = useWorkspace(userId);
  const scope = view?.scope;
  const org = scope?.organization_id;
  const organization = scope?.organizations.find(o => o.id === org)?.name;
  const [filter, setFilter] = useState<ProjectFilter>('recent');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const canPin = !!scope?.enabled.includes('workspace_favorites');
  const activeFilter = filter === 'favorites' && !canPin ? 'recent' : filter;
  const projects = useMemo(() => view ? filterProjects(view.projects, activeFilter, view.scope.favorites, query) : [],
    [view, activeFilter, query]);
  const metrics = useMemo(() => calculateDashboardEstimateMetrics(view?.quotes ?? []), [view?.quotes]);
  const draft = view?.quotes.find(item => item.quote_status === 'draft');
  const sent = view?.quotes.find(item => item.quote_status === 'sent');
  const plan = view?.plan;
  function changeOrg(id: string) {
    setFilter('recent'); setQuery(''); setExpanded(false); setRequested(id);
  }

  return (
    <div className="workspace work-home">
      <a href="#main-content" className="work-skip">Aller au contenu</a>
      <Sidebar admin={!!view?.admin} organization={organization} org={org} />
      <div className="min-w-0 lg:ml-64">
        <header className="work-top">
          <div className="work-wrap">
            <div className="lg:hidden"><WorkspaceBrand org={org} /></div>
            {scope?.enabled.includes('workspace_search') && org && <WorkspaceSearch key={org} org={org} />}
            <div className="work-account">
              <button type="button" className="work-icon" aria-label="Actualiser le tableau de bord" disabled={saving || (!view && !error)}
                onClick={refresh}><RefreshCw size={17} aria-hidden="true" /></button>
              <UserMenu />
            </div>
          </div>
        </header>
        <main className="work-wrap work-body" id="main-content" tabIndex={-1}>
          <div className="work-heading">
            <div>
              <h1>Mon activité</h1>
              {scope && scope.organizations.length > 1 ? <label className="work-company">
                <Building2 size={17} aria-hidden="true" />
                <select className="work-select" value={org} title={organization}
                  aria-label="Entreprise affichée" disabled={saving} onChange={event => changeOrg(event.target.value)}>
                  {scope.organizations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label> : <p>{organization ? organization + ' · ' : ''}Mes dossiers et devis</p>}
            </div>
            {org && <div className="work-cta">
              <a className="work-secondary" href={workspaceLink('/project/new', org)}><FolderPlus size={17} aria-hidden="true" />Nouveau chantier</a>
              <a className="work-primary" href={workspaceLink('/project/new?mode=devis', org)}><Plus size={19} aria-hidden="true" />Créer un devis</a>
            </div>}
          </div>
          {error ? <div role="alert" className="work-panel work-state">
            <CircleAlert aria-hidden="true" />Impossible de charger votre activité.
            <button type="button" className="work-link" onClick={refresh}>Réessayer</button>
            {requested !== null && <button className="work-link" onClick={() => setRequested(null)}>Revenir à mon entreprise</button>}
          </div> : !view || !scope ? <div role="status" className="work-panel work-state">Chargement des dossiers et des devis…</div> : <>
            <section aria-label="Indicateurs des devis" className="work-metrics">
              {[
                { label: 'Brouillons', key: 'draft', count: metrics.drafts, Icon: FilePenLine },
                { label: 'Envoyés', key: 'sent', count: metrics.sent, Icon: Send },
                { label: 'Acceptés', key: 'accepted', count: metrics.accepted, Icon: CheckCircle2 },
              ].map(({ label, key, count, Icon }) => (
                <a key={key} href={workspaceLink('/dashboard/quotes?statut=' + key, org)} data-state={key}>
                  <span><Icon size={16} aria-hidden="true" />{label}</span>
                  <strong>{count}</strong>
                  <ChevronRight className="work-go" size={16} aria-hidden="true" />
                </a>
              ))}
              <div><span>Devis acceptés TTC</span>
                <strong>{currency.format(metrics.acceptedValueCents / 100)}</strong>
                <small>Encaissements non suivis</small>
              </div>
            </section>
            <div className="work-columns">
              <section className="work-panel work-projects" aria-labelledby="latest-title">
                <div className="work-section-head">
                  <h2 id="latest-title">Chantiers récents</h2>
                  <select className="work-select" value={activeFilter} aria-label="Filtrer les chantiers" onChange={event => {
                    setFilter(event.target.value as ProjectFilter); setExpanded(false);
                  }}>
                    <option value="recent">Tous</option>
                    {canPin && <option value="favorites">Favoris</option>}
                    <option value="current">En cours</option>
                    <option value="completed">Terminés</option>
                    <option value="archived">Archivés</option>
                  </select>
                </div>
                {view.projects.length > 0 && <input type="search" className="work-input" aria-label="Filtrer mes dossiers par nom"
                  placeholder="Chantier ou client" value={query} maxLength={80}
                  onChange={event => { setExpanded(false); setQuery(event.target.value); }} />}
                {saveError && <p className="work-warning" role="alert">{saveError}</p>}
                {!projects.length ? <div className="work-state">
                  <FolderOpen aria-hidden="true" size={26} />
                  <p>{!view.projects.length ? 'Aucun dossier de chantier.' : activeFilter === 'favorites' && !query
                    ? 'Sélectionnez l’étoile d’un chantier pour le retrouver ici.' : 'Aucun chantier pour ce filtre.'}</p>
                  {!view.projects.length ? <a className="work-link" href={workspaceLink('/project/new', org)}>Créer mon premier chantier</a>
                    : <button className="work-link" onClick={() => { setQuery(''); setFilter('recent'); }}>Afficher tous les dossiers</button>}
                </div> : <ul>
                  {(expanded ? projects : projects.slice(0, 5)).map(p => {
                    const pinned = canPin && scope.favorites.includes(p.id);
                    return <li key={p.id} className="work-project">
                      {canPin && <button className="work-icon" type="button" disabled={saving} aria-pressed={pinned}
                        aria-label={(pinned ? 'Retirer des favoris · ' : 'Ajouter aux favoris · ') + p.title}
                        onClick={() => void save({ project: p.id, pinned: !pinned })}>
                        <Star fill={pinned ? 'currentColor' : 'none'} size={18} aria-hidden="true" />
                      </button>}
                      <a className="work-row" href={projectLink(p.id)}>
                        <span className="min-w-0 flex-1"><strong>{p.title}</strong>
                          <small>{[p.client_name, when(p.updated_at || p.created_at)].filter(Boolean).join(' · ')}</small>
                        </span>
                        <StatusBadge status={p.status} />
                        <ChevronRight size={16} aria-hidden="true" />
                      </a>
                    </li>;
                  })}
                </ul>}
                {projects.length > 5 && <button className="work-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                  {expanded ? 'Voir les cinq plus récents' : 'Afficher les ' + projects.length + ' dossiers'} <ChevronDown size={16} aria-hidden="true" />
                </button>}
              </section>

              <div className="work-today">
                <section className="work-panel work-priorities" aria-labelledby="priorities-title">
                  <div className="work-section-head"><h2 id="priorities-title">À suivre</h2>
                    <a className="work-link" href={workspaceLink('/dashboard/quotes', org)}>Mes devis ({metrics.total})</a>
                  </div>
                  {[draft, sent].map((quote, index) => {
                    if (!quote) return null;
                    const project = view.projects.find(item => item.id === quote.project_id);
                    return <a key={quote.id} className="work-priority" href={quoteLink(quote)}>
                      <div className="work-type">{index === 0 ? 'Reprendre le brouillon' : 'Suivre le devis envoyé'}
                        <ArrowRight size={17} aria-hidden="true" /></div>
                      <strong>{quote.quote_title || project?.title || quote.estimate_number || 'Devis'}</strong>
                      <small>{[quote.estimate_number, quote.client_name, when(quote.created_at)].filter(Boolean).join(' · ')}</small>
                    </a>;
                  })}
                  {!draft && !sent && <div className="work-state"><CheckCircle2 size={24} aria-hidden="true" />
                    <p>{metrics.total ? 'Aucun devis en attente.' : 'Aucun devis pour le moment.'}</p>
                    <a className="work-link" href={workspaceLink('/project/new?mode=devis', org)}>Préparer un devis</a>
                  </div>}
                </section>
                <WorkspaceActions key={scope.organization_id} scope={scope} projects={view.projects} saving={saving} saveError={saveError}
                  onSave={actions => save({ actions })} />
              </div>
            </div>
            <div className="work-plan">
              <div>
                <span>Abonnement</span><strong>{plan?.tier_name || 'Formule indisponible'}</strong>
                {plan && <span>{plan.limit === -1 ? 'Chantiers illimités' :
                  plan.used + ' / ' + plan.limit + ' chantiers ce mois · ' + (plan.has_reached_limit ? 'Limite atteinte' : plan.remaining + ' disponibles')}</span>}
                <a href="/pricing" className="work-link">Voir les formules <ChevronRight size={14} aria-hidden="true" /></a>
              </div>
              {view.admin && <button type="button" className="work-link" aria-expanded={showPlan} onClick={() => setShowPlan(!showPlan)}>
                <Settings2 size={16} aria-hidden="true" />Simuler une offre
              </button>}
            </div>
            {view.admin && showPlan && <AdminPlanSimulator userId={userId} />}
          </>}
        </main>
      </div>
      <MobileBottomNav admin={!!view?.admin} org={org} />
    </div>
  );
}
