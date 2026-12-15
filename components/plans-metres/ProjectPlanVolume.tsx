'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PlanVolumeView } from './PlanVolumeView';
import { PLAN_VOLUME_LEVEL_WORK, projectPageVolumeScene } from '@/lib/plans-metres/knowledge-workflow';
import type { KnowledgeDraft, KnowledgeFact } from '@/lib/plans-metres/project-knowledge';
import type { PlanMeasurement } from '@/lib/plans-metres/types';

interface Props {
  versionId: string;
  page: number;
  sourceLabel: string;
  facts: KnowledgeFact[];
  measurements: PlanMeasurement[];
  saving: boolean;
  selectedMeasurementId?: string;
  onSave: (draft: KnowledgeDraft, previousId?: string) => Promise<unknown>;
  onSelect: (id: string) => void;
}

export function ProjectPlanVolume({ versionId, page, sourceLabel, facts, measurements, saving, selectedMeasurementId, onSave, onSelect }: Props) {
  const existing = facts.filter((fact) => fact.kind === 'annotation' && fact.work === PLAN_VOLUME_LEVEL_WORK
    && fact.source_version_id === versionId && fact.source_page === page && fact.status === 'validated' && fact.source_available);
  const reference = existing.length === 1 ? existing[0] : undefined;
  const [error, setError] = useState('');
  const scene = projectPageVolumeScene(measurements, { versionId, page, sourceLabel }, facts);
  return <section aria-label="Repère volumique de la planche" className="space-y-3 rounded-xl border border-slate-700 p-4">
    <h3 className="font-semibold text-white">Volumétrie de la planche</h3>
    <p className="text-sm text-slate-400">{sourceLabel}. Confirmez le nom et l’altitude du niveau. Seules les pièces dont la surface et le volume géométriques ont été validés sur cette planche seront affichées.</p>
    {existing.length > 1 ? <p role="alert" className="text-sm text-amber-200">Plusieurs repères sont enregistrés pour cette planche. Résolvez le conflit dans les informations du chantier.</p>
      : <form key={reference?.id} className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const level = String(values.get('level') ?? '').trim();
        const raw = String(values.get('elevation') ?? '').trim().replace(',', '.');
        if (!level || !/^-?\d+(?:\.\d{1,3})?$/.test(raw) || Math.abs(Number(raw)) > 10_000) {
          setError('Renseignez le niveau et une altitude en mètres, avec au plus trois décimales.');
          return;
        }
        setError('');
        void onSave({
          kind: 'annotation', work: PLAN_VOLUME_LEVEL_WORK, label: PLAN_VOLUME_LEVEL_WORK,
          value: String(Number(raw)), level, status: 'validated', method: 'artisan',
          sourceVersionId: versionId, sourcePage: page,
        }, reference?.id);
      }}>
        <div className="space-y-1">
          <Label htmlFor="plan-volume-level-name">Niveau confirmé</Label>
          <Input id="plan-volume-level-name" name="level" maxLength={60} defaultValue={reference?.level ?? ''} readOnly={Boolean(reference)} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="plan-volume-level-elevation">Altitude confirmée (m)</Label>
          <Input id="plan-volume-level-elevation" name="elevation" inputMode="decimal" defaultValue={String(reference?.value ?? '')} required />
        </div>
        <Button type="submit" disabled={saving}>{reference ? 'Corriger l’altitude' : 'Valider le repère'}</Button>
      </form>}
    {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
    {reference && <PlanVolumeView scene={scene} selectedMeasurementId={selectedMeasurementId} onSelectMeasurement={onSelect} />}
  </section>;
}
