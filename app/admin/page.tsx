'use client';

import { useEffect, useState } from 'react';
import { Activity, ArrowRight, BookOpen, Boxes, BriefcaseBusiness, Building2, ChevronRight, CircleDollarSign,
  Clock3, Cpu, CreditCard, Database, Eye, Gift, RefreshCw, Settings2, ShieldCheck, Users, type LucideIcon } from 'lucide-react';
import AdminPlanPreview from '@/components/AdminPlanPreview';
import { WorkspaceHeader } from '@/components/WorkspaceHeader';
import ScannerStatus from '@/components/admin/ScannerStatus';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { supabase } from '@/lib/supabase';
import { folded, pageRows } from '@/lib/workspace';

const panels = ['utilisateurs', 'services', 'simulation'] as const;
type Panel = typeof panels[number];
type Destination = [LucideIcon, string, string, string, boolean?];
const business: Destination[] = [
  [Building2, 'Entreprises', 'Droits par entreprise', '/admin/beta#entreprises', true],
  [Users, 'Utilisateurs', 'Comptes inscrits', '#utilisateurs', true],
  [CreditCard, 'Abonnements', 'Offres et souscriptions', '/admin/subscriptions'],
  [Boxes, 'Fonctionnalités', 'Matrice des offres', '/admin/beta#offres', true],
  [Gift, 'Avantages commerciaux', 'Campagnes et durées', '/admin/beta#avantages', true],
  [Clock3, 'Historique commercial', 'Décisions et motifs', '/admin/beta#historique', true],
  [Eye, 'Aperçu des offres', 'Comparer les expériences en lecture seule', '#simulation', true],
];
const technical: Destination[] = [
  [Cpu, 'Modèles IA', 'Catalogue et capacités', '/admin/ai#modeles', true],
  [Activity, 'Consommation', 'Usage et coûts estimés', '/admin/ai#consommation', true],
  [CircleDollarSign, 'Budgets', 'Plafonds et réservations', '/admin/ai#budgets', true],
  [ShieldCheck, 'Sécurité', 'Arrêt d’urgence et contrôles IA', '/admin/ai#securite', true],
  [Database, 'État des services', 'Application, base et scanner', '#services', true],
  [Settings2, 'Paramètres avancés', 'Configuration du système', '/admin/config', true],
  [BookOpen, 'Journal API', 'Consulter les appels historiques', '/admin/usage'],
];

export default function AdminDashboard() {
  const { loading, adminRole, user, error } = useAuthGuard({ requireAdmin: true });
  if (error) return <p role="alert" className="p-6">{error.message}</p>;
  if (loading || !adminRole || !user) return <p className="workspace min-h-screen p-6" role="status">Vérification de vos droits…</p>;
  return <Administration key={user.id} isSuper={adminRole === 'super_admin'} />;
}

function Administration({ isSuper }: { isSuper: boolean }) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [stats, setStats] = useState<number[] | null>();
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    function showPanel() {
      const match = panels.find(item => '#' + item === location.hash);
      setPanel(match && isSuper ? match : null);
    }
    showPanel();
    window.addEventListener('hashchange', showPanel);
    return () => window.removeEventListener('hashchange', showPanel);
  }, [isSuper]);
  useEffect(() => {
    if (panel) document.getElementById(panel)?.focus();
  }, [panel]);
  useEffect(() => {
    let current = true;
    setStats(undefined);
    async function read() {
      const [profiles, active, logs, costs] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('user_subscriptions').select('id', { count: 'exact', head: true }).eq('status', 'active'),
        supabase.from('api_usage_logs').select('id', { count: 'exact', head: true }),
        pageRows<{cost: number | string | null}>((lo, hi) => supabase.from('api_usage_logs').select('cost').order('id').range(lo, hi)),
      ]);
      if ([profiles,active,logs].some(x => x.error || x.count == null) || (logs.count !== costs.length)) throw new Error();
      const sum = costs.reduce((total, row) => total + Number(row.cost ?? 0), 0);
      if (current) setStats([profiles.count!,active.count!,logs.count!,sum]);
    }
    void read().catch(() => { if (current) setStats(null); });
    return () => { current = false; };
  }, [refresh]);

  return <div className="workspace work-admin">
    <div className="work-wrap"><WorkspaceHeader space="admin" superAdmin={isSuper} /></div>
    <main className="work-wrap">
      <div className="work-heading">
        <div>
          <h1>{isSuper ? 'Super Administration' : 'Dashboard Administrateur'}</h1>
          <p>Accès et indicateurs de votre périmètre</p>
        </div>
        <button type="button" className="work-secondary" onClick={() => setRefresh(x => x + 1)}>
          <RefreshCw size={16} aria-hidden="true" />Actualiser
        </button>
      </div>
      {stats ? <dl className="admin-summary">
        {['Utilisateurs', 'Abonnements actifs', 'Appels API historiques', 'Coût API historique'].map((title, i) =>
          <div key={title}><dt>{title}</dt><dd>{Number.isFinite(stats[i]) ? stats[i].toLocaleString('fr-FR',
            i === 3 ? { style: 'currency', currency: 'USD', maximumFractionDigits: 4 } : {}) : 'Indisponible'}</dd></div>)}
      </dl> : stats === null ? <p role="alert" className="work-warning">Les indicateurs n’ont pas pu être vérifiés. Les autres accès restent disponibles.</p>
        : <p role="status">Chargement des indicateurs…</p>}
      <div className="admin-columns">
        {([['Administration commerciale', BriefcaseBusiness, business, '/admin/beta', 'Ouvrir le centre commercial'],
          ['IA et technique', Cpu, technical, '/admin/ai', 'Ouvrir le centre IA']] as const).map(([label,Icon,links,url,cta]) =>
          <section className="work-panel" key={label}>
            <div className="admin-title"><Icon size={20} aria-hidden="true" /><h2>{label}</h2></div>
            <ul>{links.map(([Item, name, note, href, privileged]) =>
              (!privileged || isSuper) && <li key={href}>
                <a className="work-row" href={href} aria-current={href === '#' + panel ? 'location' : undefined}>
                  <Item size={18} aria-hidden="true" />
                  <span className="min-w-0 flex-1"><strong>{name}</strong><small>{note}</small></span>
                  <ChevronRight size={17} aria-hidden="true" />
                </a>
              </li>)}</ul>
            {isSuper && <a className="work-link" href={url}>{cta}<ArrowRight size={15} aria-hidden="true" /></a>}
          </section>)}
      </div>
      {panel && <section id={panel} tabIndex={-1} className="admin-detail">
        <div className="work-section-head">
          <h2>{panel === 'services' ? 'État des services' : panel === 'utilisateurs' ? 'Utilisateurs' : 'Aperçu des offres'}</h2>
          <a className="work-link" href="#accueil" onClick={() => window.scrollTo(0,0)}>Fermer le détail</a>
        </div>
        {panel === 'utilisateurs' && isSuper && <Accounts key={refresh} />}
        {panel === 'services' && isSuper && <ServiceChecks key={refresh} />}
        {panel === 'simulation' && isSuper && <AdminPlanPreview />}
      </section>}
    </main>
  </div>;
}

function Accounts() {
  const [items, setItems] = useState<Array<{id:string; full_name:string|null; company_name:string|null; created_at:string}> | null>();
  const [query, setQuery] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void pageRows<{id:string; full_name:string|null; company_name:string|null; created_at:string}>((lo, hi) =>
      supabase.from('profiles').select('id,full_name,company_name,created_at').order('created_at', { ascending:false }).order('id')
        .range(lo,hi).abortSignal(controller.signal))
      .then(rows => { if (!controller.signal.aborted) setItems(rows); })
      .catch(() => { if (!controller.signal.aborted) setItems(null); });
    return () => controller.abort();
  }, []);
  const rows = items?.filter(row => folded([row.full_name,row.company_name].join(' ')).includes(folded(query)));
  if (!rows) return items === null ? <p role="alert">Lecture des comptes indisponible.</p> : <p role="status">Lecture des comptes…</p>;
  return <div className="work-panel">
    <input type="search" className="work-input" value={query} aria-label="Filtrer les utilisateurs"
      placeholder="Nom ou entreprise" onChange={event => setQuery(event.target.value)} />
    <ul className="work-results">
      {rows.map(item => <li className="work-row" key={item.id}>
        <span className="min-w-0 flex-1"><strong>{item.full_name || 'Nom à renseigner'}</strong>
          <small>{item.company_name || 'Entreprise à renseigner'}</small></span>
        <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString('fr-FR')}</time>
      </li>)}
    </ul>
    {!rows.length && <p className="work-state">Aucun utilisateur correspondant.</p>}
  </div>;
}

function ServiceChecks() {
  const [checks, setChecks] = useState<boolean[]>();
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 9000);
    let active = true;
    void Promise.allSettled([
      fetch('/health', { cache:'no-store', redirect:'error', signal:controller.signal }).then(r => r.ok),
      supabase.from('profiles').select('id',{ head:true, count:'exact' }).abortSignal(controller.signal).then(r => !r.error),
    ]).then(results => { if (active) setChecks(results.map(r => r.status === 'fulfilled' && r.value)); });
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, []);
  return <div className="space-y-4">
    <div className="work-panel">{['Application · page de santé','Base · lecture protégée'].map((title,i) =>
      <div key={title} className="work-row justify-between">{title}
        <strong>{checks ? checks[i] ? 'Joignable' : 'Non vérifié' : 'Vérification…'}</strong></div>)}
    </div>
    <ScannerStatus />
  </div>;
}
