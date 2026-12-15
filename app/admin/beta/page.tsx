'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import BetaAccessPanel from '@/components/admin/BetaAccessPanel';
import { Button } from '@/components/ui/button';
import { useAuthGuard } from '@/hooks/use-auth-guard';

export default function BetaAccessPage() {
  const { adminRole, error, loading } = useAuthGuard({ requireSuperAdmin: true });

  return (
    <main className="container mx-auto max-w-5xl space-y-6 px-4 py-6 sm:py-10">
      <header className="space-y-3">
        <Button asChild variant="ghost" className="-ml-3 w-fit gap-2">
          <Link href="/admin"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Administration</Link>
        </Button>
        <h1 className="text-3xl font-semibold tracking-tight">Accès bêta</h1>
      </header>
      {loading && <p role="status" className="text-sm text-muted-foreground">Vérification de vos droits…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
      {!loading && adminRole === 'super_admin' && <BetaAccessPanel />}
    </main>
  );
}
