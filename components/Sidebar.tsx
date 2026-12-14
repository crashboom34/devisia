'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { workspaceDestination } from '@/lib/workspace';
import { BriefcaseBusiness, Building2, ContactRound, CreditCard, FilePlus2, FileText,
  LayoutDashboard, LayoutGrid, Receipt, Settings, ShieldCheck, UsersRound } from 'lucide-react';

export const mainLinks = [
  { label: 'Mon activité', href: '/dashboard', Icon: LayoutDashboard },
  { label: 'Devis', href: '/dashboard/quotes', Icon: FileText },
  { label: 'Chantiers', href: '/dashboard/jobs', Icon: BriefcaseBusiness },
  { label: 'Clients', href: '/dashboard/clients', Icon: ContactRound },
  { label: 'Équipe', href: '/dashboard/team', Icon: UsersRound },
  { label: 'Factures', href: '/dashboard/invoices', Icon: Receipt, badge: 'À venir' },
];
export const personalLinks = [
  { label: 'Paramètres', href: '/settings/parametres', Icon: Settings },
  { label: 'Abonnement', href: '/pricing', Icon: CreditCard },
];
export const adminLinks = [
  { label: 'Administration', href: '/admin', Icon: ShieldCheck },
];
export function WorkspaceBrand({ org }: { org?: string }) {
  return <Link href={workspaceDestination('/dashboard', org)} prefetch={false} aria-label="Devisia · Accueil" className="work-brand">
    <span className="work-logo"><LayoutGrid aria-hidden="true" size={19} /></span>Devisia
  </Link>;
}
export function NavLinks({ admin, mobile = false, org }: { admin: boolean; mobile?: boolean; org?: string }) {
  const path = usePathname();
  function render(entries: typeof mainLinks) {
    return entries.map(({ href, label, badge, Icon }) => {
      const current = path === href || (href !== '/dashboard' && path.startsWith(href + '/'));
      return <Link key={href} href={workspaceDestination(href, org)} prefetch={false} aria-current={current ? 'page' : undefined}>
        <Icon size={18} aria-hidden="true" /><span>{label}</span>
        {badge && <small>{badge}</small>}
      </Link>;
    });
  }
  return <div className="work-navlist">
    <div>{render(mobile ? mainLinks.slice(3) : mainLinks)}</div>
    <div><p>Mon compte</p>{render(personalLinks)}</div>
    {admin && <div><p>Gestion</p>{render(adminLinks)}</div>}
  </div>;
}
export function Sidebar({ admin = false, organization, org }: { admin?: boolean; organization?: string; org?: string }) {
  return (
    <aside className="work-sidebar hidden lg:flex">
      <WorkspaceBrand org={org} />
      <nav aria-label="Navigation principale">
        <NavLinks admin={admin} org={org} />
        <Link prefetch={false} className="work-new" href={workspaceDestination('/project/new', org)}><FilePlus2 aria-hidden="true" size={17} />Créer un devis</Link>
      </nav>
      {organization && <div className="work-org"><Building2 size={17} aria-hidden="true" />
        <span><small>Entreprise</small><strong>{organization}</strong></span></div>}
    </aside>
  );
}
