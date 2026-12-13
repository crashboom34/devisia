'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { workspaceLink } from '@/lib/workspace';
import { Menu, Plus } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { mainLinks, NavLinks } from './Sidebar';

export function MobileBottomNav({ admin = false, org }: { admin?: boolean; org?: string }) {
  const path = usePathname();
  const tabs = [mainLinks[0], mainLinks[1], { label: 'Créer', href: '/project/new', Icon: Plus }, mainLinks[2]];
  return (
    <nav aria-label="Navigation mobile" className="work-mobile lg:hidden">
      {tabs.map(({ href, label, Icon }) => (
        <Link key={href} href={href === '/project/new' ? workspaceLink('/project/new?mode=devis', org) : href} prefetch={false}
          aria-label={href === '/project/new' ? 'Nouveau devis' : undefined}
          aria-current={path === href || (href !== '/dashboard' && path.startsWith(href + '/')) ? 'page' : undefined}>
          <Icon aria-hidden="true" size={20} />{href === '/dashboard' ? 'Accueil' : label}
        </Link>
      ))}
      <Dialog>
        <DialogTrigger asChild><button type="button"><Menu size={20} aria-hidden="true" />Menu</button></DialogTrigger>
        <DialogContent className="workspace work-dialog">
          <DialogTitle>Menu</DialogTitle>
          <DialogDescription className="sr-only">Équipe, clients et gestion de votre compte</DialogDescription>
          <NavLinks admin={admin} mobile />
        </DialogContent>
      </Dialog>
    </nav>
  );
}
