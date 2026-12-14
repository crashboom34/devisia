'use client';

import BetaAccessPanel from '@/components/admin/BetaAccessPanel';
import { WorkspaceHeader } from '@/components/WorkspaceHeader';
import { useAuthGuard } from '@/hooks/use-auth-guard';

export default function BetaAccessPage() {
  const { adminRole, error, loading } = useAuthGuard({ requireSuperAdmin: true });
  if (error) return <p role="alert" className="p-6">{error.message}</p>;
  if (loading || adminRole !== 'super_admin') {
    return <p role="status" className="workspace min-h-screen p-6">Vérification de vos droits…</p>;
  }
  return <div className="workspace work-commercial">
    <div className="work-wrap"><WorkspaceHeader space="commercial" /></div>
    <main className="work-wrap space-y-5 pt-6 sm:pt-8">
      <div className="work-heading"><h1>Centre commercial</h1></div>
      <BetaAccessPanel />
    </main>
  </div>;
}
