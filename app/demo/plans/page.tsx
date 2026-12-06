import dynamic from 'next/dynamic';
import { notFound } from 'next/navigation';

const PlansMetresWorkspace = dynamic(() => import('@/components/plans-metres/PlansMetresWorkspace'));

export default function PlansMetresDemoPage() {
  if (process.env.VERCEL_ENV === 'production') notFound();
  return (
    <main className="min-h-screen bg-brand-dark px-3 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1500px]">
        <div className="mb-6">
          <p className="text-sm font-medium text-cyan-300">Devizia V1.3.3 · démonstration synthétique</p>
          <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">Des plans au devis</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-400">Analysez les documents, contrôlez les sources, puis réutilisez les informations validées pour affiner et chiffrer le chantier.</p>
        </div>
        <PlansMetresWorkspace
          projectId="demo-plans-local"
          mode="demo"
          initialSampleUrl="/plans-corpus/atelier-cote.pdf"
          additionalSampleUrl="/plans-takeoff-corpus/maison-plain-pied.pdf"
        />
      </div>
    </main>
  );
}
