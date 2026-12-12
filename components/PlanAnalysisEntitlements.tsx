'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type Right = {
  id: string;
  tier_id: string;
  feature_key: string;
  enabled: boolean;
  limits: Record<string, unknown>;
  updated_at: string;
};
const labels: Record<string, string> = {
  plan_page_review: 'Extraits textuels', plan_visual_pdf: 'Lecture visuelle PDF', plan_visual_image: 'Lecture visuelle PNG / JPEG',
  plan_local_ocr: 'OCR local', plan_auto_takeoff: 'Propositions géométriques locales',
  plan_cross_review: 'Analyse croisée · étude', architectural_render: 'Rendu conceptuel · étude', plan_bim_import: 'Import BIM · étude',
};
const supplierFeatures = ['plan_page_review', 'plan_visual_pdf', 'plan_visual_image'];
const configurable = [...supplierFeatures, 'plan_auto_takeoff', 'plan_local_ocr'];
type Tier = { id: string; display_name: string };

export function PlanAnalysisEntitlements({ tiers }: { tiers: Tier[] }) {
  const [rights, setRights] = useState<Right[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void supabase.from('feature_entitlements').select(
      'id,tier_id,feature_key,enabled,limits,updated_at',
    )
      .in('feature_key', Object.keys(labels)).order('feature_key').then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage('Lecture des droits documentaires indisponible.');
        setRights(error ? [] : data ?? []);
      });
    return () => {
      active = false;
    };
  }, [revision]);

  async function save(form: FormData, right: Right) {
    const pages = Number(form.get('pages'));
    const vision = right.feature_key === 'plan_visual_pdf' || right.feature_key === 'plan_visual_image';
    const cap = Number(form.get('maxCost'));
    if (!configurable.includes(right.feature_key) || (vision && (!Number.isSafeInteger(cap) || cap < 1 || cap > 40000))) return;
    if (supplierFeatures.includes(right.feature_key) && (!Number.isInteger(pages) || pages < 1 || pages > 100)) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('feature_entitlements').update({
        enabled: form.get('enabled') === 'on',
        limits: { ...right.limits, ...(supplierFeatures.includes(right.feature_key) ? { max_pages_per_project_month: pages } : {}), ...(vision ? {max_cost_usd_micros: cap} : {}) },
      }).eq('id', right.id).eq('updated_at', right.updated_at).select('id')
        .single();
      setMessage(
        error
          ? 'Enregistrement refusé ou configuration modifiée. Relisez les valeurs.'
          : 'Droits documentaires enregistrés.',
      );
      setRevision((v) => v + 1);
    } finally {
      setBusy(false);
    }
  }
  if (!rights.length && !message) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Plans et métrés</CardTitle>
      </CardHeader>
      <CardContent className='space-y-4'>
        <p className='text-sm text-muted-foreground'>
          Chaque lecture visuelle porte sur une page de 2 Mo maximum. Starter utilise Luna, Business Terra ou Sol selon sa règle, et Pro Sol. Le centre IA réserve le budget avant lecture. Une lecture déjà enregistrée pour cette version, cette page et cet utilisateur est réutilisée.
        </p>
        {rights.filter(r => configurable.includes(r.feature_key)).map((right) => (
          <form
            key={right.id + right.updated_at}
            className='flex flex-wrap items-end gap-4'
            onSubmit={(event) => {
              event.preventDefault();
              void save(new FormData(event.currentTarget), right);
            }}
          >
            <label className='flex min-h-10 items-center gap-2'>
              <input
                type='checkbox'
                name='enabled'
                defaultChecked={right.enabled}
              />
              {tiers.find((t) => t.id === right.tier_id)?.display_name ??
                'Abonnement'} · {labels[right.feature_key]}
            </label>
            {supplierFeatures.includes(right.feature_key) && <label className='grid gap-1 text-sm'>
              Sélections par chantier et par mois
              <input
                required
                name='pages'
                className='rounded border bg-background px-2 py-1'
                type='number'
                min={1}
                max={100}
                defaultValue={Number(right.limits.max_pages_per_project_month)}
              />
            </label>}
            {['plan_visual_pdf', 'plan_visual_image'].includes(right.feature_key) && <label className='grid gap-1 text-sm'>
              Plafond par requête (millionièmes USD)
              <input name='maxCost' type='number' required min={1} max={40000} defaultValue={Number(right.limits.max_cost_usd_micros)} className='rounded border bg-background px-2 py-1' />
            </label>}
            <Button type='submit' variant='outline' disabled={busy}>
              Enregistrer
            </Button>
          </form>
        ))}
        <details className='text-sm'><summary>Services à l’étude</summary>
          <ul className='mt-2 space-y-1'>{Object.entries(labels).filter(([key]) => !configurable.includes(key)).map(([key,label]) =>
            <li key={key}>{label} · service fermé</li>)}</ul>
        </details>
        <p role='status' className='text-sm'>{message}</p>
      </CardContent>
    </Card>
  );
}
