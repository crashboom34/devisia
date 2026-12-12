'use client';

import dynamic from 'next/dynamic';
import { Loader2 } from 'lucide-react';

// The project screen depends on the browser session (localStorage, see hooks/use-auth-guard.ts): the
// server could only render its loading state. Rendering it in the browser only keeps its module graph
// out of the server bundle, whose evaluation on each new Workers isolate exceeded the Workers Free
// CPU budget (docs/operations/DEVIZIA_CLOUDFLARE_FREE.md § 5).
function ProjectLoading() {
  return (
    <div role="status" aria-live="polite" className="min-h-screen bg-brand-dark flex items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-brand-green" aria-hidden="true" />
      <span className="sr-only">Chargement du chantier…</span>
    </div>
  );
}

const ProjectDetailClient = dynamic(() => import('./ProjectDetailClient'), { ssr: false, loading: ProjectLoading });

export default function ProjectDetailLoader(props: { projectId: string; focusedQuoteId?: string }) {
  return <ProjectDetailClient {...props} />;
}
