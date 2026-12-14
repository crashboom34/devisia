import Link from 'next/link';
import { BriefcaseBusiness, ChevronRight, Cpu, LayoutGrid, ShieldCheck } from 'lucide-react';

type Space = 'admin' | 'commercial' | 'ai';

export function WorkspaceHeader({ space, superAdmin = true }: { space: Space; superAdmin?: boolean }) {
  return (
    <nav aria-label="Espaces Devisia" className="work-nav">
      <Link href="/dashboard" prefetch={false} className="work-brand" aria-label="Devisia · Mon activité">
        <span aria-hidden="true" className="work-logo"><LayoutGrid size={18} /></span>
        <span>Devisia</span>
      </Link>
      <ChevronRight className="work-crumb" aria-hidden="true" size={16} />
      <Link href="/admin" prefetch={false} aria-current={space === 'admin' ? 'page' : undefined}>
        <ShieldCheck aria-hidden="true" size={17} />Administration
      </Link>
      {superAdmin && <div className="work-switch">
        <Link href="/admin/beta" prefetch={false} aria-current={space === 'commercial' ? 'page' : undefined}>
          <BriefcaseBusiness aria-hidden="true" size={16} />Commercial
        </Link>
        <Link href="/admin/ai" prefetch={false} aria-current={space === 'ai' ? 'page' : undefined}>
          <Cpu aria-hidden="true" size={16} />IA et technique
        </Link>
      </div>}
    </nav>
  );
}
