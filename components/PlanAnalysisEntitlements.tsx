'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { usdInputToMicros, usdMicrosToInput } from '@/lib/ai-control-center';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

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

function maximumCostUsdMicros(featureKey: string): number {
  return featureKey === 'plan_visual_pdf' || featureKey === 'plan_visual_image'
    ? 40_000
    : 800_000;
}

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
    const remote = supplierFeatures.includes(right.feature_key);
    const visual = ['plan_visual_image', 'plan_visual_pdf'].includes(right.feature_key);
    const outputCap = Number(form.get('outputCap'));
    if (visual && (!Number.isSafeInteger(outputCap) || outputCap < 1 || outputCap > 1500)) {
      setMessage('Vérifiez le plafond de sortie visuelle.');
      return;
    }
    if (visual && form.get('enabled') === 'on' && outputCap < 1500) {
      setMessage('Le pilote nécessite 1 500 jetons de sortie. Aucune valeur n’a été modifiée.');
      return;
    }
    const cap = usdInputToMicros(String(form.get('maxCost') ?? ''));
    if (!configurable.includes(right.feature_key)) return;
    if (
      remote &&
      (cap === null || cap < 1 || cap > maximumCostUsdMicros(right.feature_key))
    ) return;
    if (remote && (!Number.isInteger(pages) || pages < 1 || pages > 100)) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('feature_entitlements').update({
        enabled: form.get('enabled') === 'on',
        limits: {
          ...right.limits,
          ...(visual ? { max_output_tokens: outputCap } : {}),
          ...(remote
            ? {
              max_pages_per_project_month: pages,
              max_cost_usd_micros: cap,
            }
            : {}),
        },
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
        <CardTitle>Analyse documentaire IA</CardTitle>
        <CardDescription>
          Activation distante séparée du droit commercial accordé à une
          entreprise. Aucune activation automatique : le modèle, le budget,
          l’arrêt d’urgence et le consentement restent contrôlés avant chaque
          analyse.
        </CardDescription>
      </CardHeader>
      <CardContent className='space-y-4'>
        <p className='text-sm text-muted-foreground'>
          Chaque lecture visuelle porte sur une page validée de 2 Mo maximum.
          Seuls un modèle et une tarification explicitement qualifiés par le
          centre IA peuvent être utilisés ; aucun basculement silencieux n’est
          permis. Le budget est réservé avant lecture. Une lecture déjà
          enregistrée pour cette version, cette page et cet utilisateur est
          réutilisée.
        </p>
        <p className='rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950'>
          Avant tout envoi, Devisia affiche l’estimation et le plafond puis
          exige un consentement explicite. Les requêtes utilisent store:false,
          mais les contrôles d’abus du fournisseur peuvent conserver les
          données jusqu’à 30 jours, hors exceptions contractuelles. Vérifiez
          les contrôles de données du projet avant tout plan professionnel.
        </p>
        <p className='text-sm text-muted-foreground'>
          Désactiver l’analyse distante ne coupe pas le moteur déterministe :
          l’OCR local reste disponible selon son propre droit.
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
            {['plan_visual_pdf', 'plan_visual_image'].includes(right.feature_key) && <label className='grid min-w-0 gap-1 text-sm'>
              Plafond de sortie visuelle (jetons)
              <input name='outputCap' type='number' inputMode='numeric' required min={1} max={1500}
                defaultValue={Number(right.limits.max_output_tokens) || ''}
                className='min-h-11 w-full rounded border bg-background px-2 py-1' />
              <span className='max-w-xs text-xs text-muted-foreground'>Pilote limité à l’entreprise autorisée côté serveur. Effort low, 10 000 jetons d’entrée et 1 500 en sortie, raisonnement compris. Toute limite inférieure bloque la lecture.</span>
            </label>}
            {supplierFeatures.includes(right.feature_key) && <label className='grid gap-1 text-sm'>
              Plafond par analyse (USD)
              <input
                name='maxCost'
                type='number'
                inputMode='decimal'
                required
                min='0.000001'
                max={maximumCostUsdMicros(right.feature_key) / 1_000_000}
                step='0.000001'
                defaultValue={usdMicrosToInput(Number(right.limits.max_cost_usd_micros))}
                className='rounded border bg-background px-2 py-1'
              />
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
