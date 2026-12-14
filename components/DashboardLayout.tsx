'use client';

import { Sidebar } from './Sidebar';
import { MobileBottomNav } from './MobileBottomNav';
import UserMenu from './UserMenu';
import { Button } from './ui/button';
import Link from 'next/link';
import { FileText } from 'lucide-react';
import { workspaceDestination } from '@/lib/workspace';

interface DashboardLayoutProps {
  children: React.ReactNode;
  showNewQuoteButton?: boolean;
  org?: string;
  organization?: string;
}

export function DashboardLayout({ children, showNewQuoteButton = true, org, organization }: DashboardLayoutProps) {
  return (
    <div className="min-h-screen bg-[#020617] flex">
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-md bg-cyan-600 px-4 py-2 text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Aller au contenu
      </a>
      <Sidebar org={org} organization={organization} />

      <div className="flex-1 min-w-0 lg:ml-64 flex flex-col min-h-screen">
        <header className="bg-slate-900/98 backdrop-blur-xl border-b border-slate-800/50 sticky top-0 z-30">
          <div className="px-4 sm:px-6 lg:px-8 h-14 lg:h-16 flex items-center justify-between">
            <Link href={workspaceDestination('/dashboard', org)} className="flex items-center gap-2.5 lg:hidden">
              <div className="p-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-600">
                <FileText className="h-4 w-4 text-white" />
              </div>
              <span className="text-lg font-bold text-white">Devisia</span>
            </Link>

            <div className="hidden lg:block flex-1" />

            <div className="flex items-center gap-2.5">
              {showNewQuoteButton && (
                <Link href={workspaceDestination('/project/new', org)} className="hidden sm:block">
                  <Button variant="primary" size="sm">
                    Nouveau Devis
                  </Button>
                </Link>
              )}
              <UserMenu />
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 px-3 min-[380px]:px-4 sm:px-6 lg:px-8 py-5 lg:py-8 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8">
          {children}
        </main>

        <MobileBottomNav org={org} />
      </div>
    </div>
  );
}
