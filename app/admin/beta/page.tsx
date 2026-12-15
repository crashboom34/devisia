'use client';

import Link from 'next/link';
import { ArrowLeft, BriefcaseBusiness } from 'lucide-react';
import BetaAccessPanel from '@/components/admin/BetaAccessPanel';
import { Button } from '@/components/ui/button';
import { useAuthGuard } from '@/hooks/use-auth-guard';

export default function BetaAccessPage() {
  const { adminRole, error, loading } = useAuthGuard({ requireSuperAdmin: true });

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-4 sm:space-y-6 sm:px-6 sm:py-8">
      <header className="space-y-4">
        <Button asChild variant="ghost" className="-ml-3 w-fit gap-2">
          <Link href="/admin"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Administration</Link>
        </Button>
        <div className="flex items-center gap-3 rounded-xl border border-cyan-400/20 bg-gradient-to-br from-cyan-400/10 via-card to-card px-4 py-5 sm:gap-4 sm:px-6 sm:py-6">
          <span className="rounded-lg border border-cyan-400/25 bg-cyan-400/10 p-2.5 text-cyan-200 sm:p-3">
            <BriefcaseBusiness className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Centre commercial</h1>
        </div>
      </header>
      {loading && <p role="status" className="text-sm text-muted-foreground">Vérification de vos droits…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
      {!loading && adminRole === 'super_admin' && <BetaAccessPanel />}
    </main>
  );
}
