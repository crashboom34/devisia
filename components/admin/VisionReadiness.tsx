'use client';

import { useEffect, useId, useState } from 'react';
import type { SimulationReading } from '@/lib/vision/simulation-reading';
import { ChevronDown, CircleDollarSign, Eye, LockKeyhole, ShieldCheck } from 'lucide-react';
import { referenceCost, referenceModels, visionOperations, type ReferenceModel } from '@/lib/vision/rules';
import { Chip, surfaceClass } from './CommercialControls';

type VisionReadinessProps = {
  center: 'commercial' | 'ai';
};

const featureLabels = {
  plan_vision: 'Vision sur plans',
  architectural_render: 'Rendu d’architecture distant',
} as const;

const references = Object.keys(referenceModels) as ReferenceModel[];

function formatReferenceCost(microUsd: number) {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 4,
    maximumFractionDigits: 6,
  }).format(microUsd / 1_000_000);
}

function SimulationControl() {
  const [reading, setReading] = useState<SimulationReading | null | undefined>();
  useEffect(() => {
    const request = new AbortController();
    void import('@/lib/vision/project-api')
      .then(module => module.readSimulationControl(request.signal))
      .catch(() => null)
      .then(result => { if (!request.signal.aborted) setReading(result); });
    return () => request.abort();
  }, []);
  if (reading === undefined) return <p role="status">Lecture des compteurs de simulation…</p>;
  if (!reading) return <p role="status">Compteurs indisponibles. Aucun accès supplémentaire accordé.</p>;
  const mode = reading.simulationEnabled && reading.visionAvailable
    ? ({ closed: 'fermée', beta: 'bêta restreinte', commercial: 'selon les droits' } as const)[reading.visionMode]
    : 'fermée';
  return <section aria-label="Suivi de simulation" className="space-y-2 rounded-lg border border-border p-3 text-sm">
    <h3 className="font-semibold">Simulation locale · {mode}</h3>
    <p>Par chantier et par mois · {reading.limitPerProject} variantes · {formatReferenceCost(reading.budgetPerProjectMicros)} simulés</p>
    <p>Tous les chantiers ce mois · {reading.totalVariants} variante{reading.totalVariants > 1 ? 's' : ''}
      {' · '}{formatReferenceCost(reading.totalSimulatedMicros)} simulés</p>
    <p className="text-muted-foreground">IA Vision arrêtée · Rendu distant fermé · Aucun débit fournisseur</p>
  </section>;
}

export default function VisionReadiness({ center }: VisionReadinessProps) {
  const [images, setImages] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const imageCountId = useId();
  const commercial = center === 'commercial';

  return (
    <details className={`${surfaceClass} group overflow-hidden`} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden sm:px-5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-cyan-400/25 bg-cyan-400/10 text-cyan-200">
          <Eye className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
            Devisia Vision
            <Chip><LockKeyhole className="h-3 w-3" aria-hidden="true" /> Rendu distant fermé</Chip>
          </span>
          <span className="mt-0.5 block text-xs leading-5 text-muted-foreground sm:text-sm">
            {commercial ? 'Préparation des droits et quotas, sans accord automatique.' : 'Fournisseur simulé, sans appel ni débit.'}
          </span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>

      <div className="space-y-4 border-t border-border px-4 py-4 sm:px-5">
        <div className="flex items-start gap-2 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2.5 text-sm text-amber-100">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="min-w-0 [overflow-wrap:anywhere]">
            La comparaison locale utilise des plans fictifs. L’analyse par IA et le rendu distant restent fermés.
            Cet aperçu ne modifie aucun droit, routage, plafond ou fournisseur.
          </p>
        </div>

        {expanded && process.env.NODE_ENV !== 'production' &&
          process.env.NEXT_PUBLIC_VISION_SIMULATION_ENABLED === 'true' && <SimulationControl/>}
        <div className="grid gap-3 md:grid-cols-2">
          {visionOperations.map(operation => (
            <div key={operation.key} className="min-w-0 rounded-lg border border-border bg-muted/30 p-3">
              <p className="text-sm font-semibold text-foreground">{operation.label}</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{operation.purpose}</p>
              <p className="mt-2 text-xs font-medium text-cyan-200">{featureLabels[operation.feature]}</p>
            </div>
          ))}
        </div>

        {commercial ? <CommercialReadiness /> : <AiReadiness images={images} imageCountId={imageCountId} onImagesChange={setImages} />}
      </div>
    </details>
  );
}

function CommercialReadiness() {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-foreground">Conditions avant toute ouverture</h3>
      <ul className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-3">
        <li className="rounded-lg border border-border p-3">L’offre ou un avantage explicite doit accorder la capacité concernée.</li>
        <li className="rounded-lg border border-border p-3">Un quota adapté doit être défini et rester disponible pour l’entreprise.</li>
        <li className="rounded-lg border border-border p-3">Une suspension globale ou un refus d’entreprise conserve toujours la priorité.</li>
      </ul>
      <p className="text-xs leading-5 text-muted-foreground">Les périodes, révocations et historiques continuent d’être gérés par les contrôles commerciaux existants.</p>
    </div>
  );
}

function AiReadiness({
  images,
  imageCountId,
  onImagesChange,
}: {
  images: number;
  imageCountId: string;
  onImagesChange: (images: number) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <label className="text-sm font-medium text-foreground" htmlFor={imageCountId}>Images comparées</label>
          <p className="text-xs text-muted-foreground">Simulation locale bornée de une à quatre sorties.</p>
        </div>
        <select
          id={imageCountId}
          className="min-h-[44px] w-full rounded-md border border-input bg-background px-3 text-sm [color-scheme:dark] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-40"
          value={images}
          onChange={event => onImagesChange(Math.min(4, Math.max(1, Number(event.target.value))))}
        >
          {[1, 2, 3, 4].map(count => <option key={count} value={count}>{count} image{count > 1 ? 's' : ''}</option>)}
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full table-fixed text-left text-sm [overflow-wrap:anywhere]">
          <caption className="sr-only">Comparaison indicative des coûts de génération d’images</caption>
          <thead className="bg-muted/45 text-xs text-muted-foreground">
            <tr><th className="w-[56%] px-2 py-2 font-medium sm:px-3">Référence</th><th className="px-2 py-2 text-right font-medium sm:px-3">Coût simulé</th></tr>
          </thead>
          <tbody>
            {references.map(key => (
              <tr key={key} className="border-t border-border">
                <th scope="row" className="px-2 py-2.5 font-medium text-foreground sm:px-3">
                  {referenceModels[key].label}
                  <span className="mt-1 block font-mono text-xs font-normal text-muted-foreground">{referenceModels[key].id}</span>
                </th>
                <td className="px-2 py-2.5 text-right font-mono text-xs text-foreground sm:px-3 sm:text-sm">{formatReferenceCost(referenceCost(key, images))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
        <CircleDollarSign className="mt-0.5 h-4 w-4 shrink-0 text-cyan-200" aria-hidden="true" />
        <p>
          Hypothèse indicative par demande avec 500 jetons de texte, 1 536 jetons d’image en entrée,
          824 jetons de sortie pour les références OpenAI ou 1 120 pour Gemini, sans raisonnement hors images ni cache.
          Cette comparaison n’est ni un tarif contractuel ni un plafond réel. Une autorisation distincte et un plafond FinOps validé restent requis avant tout fournisseur réel.
        </p>
      </div>
    </div>
  );
}
