'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type Right = {
  id: string;
  tier_id: string;
  enabled: boolean;
  limits: Record<string, unknown>;
  updated_at: string;
};
type Tier = { id: string; display_name: string };

export function PlanAnalysisEntitlements({ tiers }: { tiers: Tier[] }) {
  const [rights, setRights] = useState<Right[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void supabase.from('feature_entitlements').select(
      'id,tier_id,enabled,limits,updated_at',
    )
      .eq('feature_key', 'plan_page_review').then(({ data, error }) => {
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
    if (!Number.isInteger(pages) || pages < 1 || pages > 100) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('feature_entitlements').update({
        enabled: form.get('enabled') === 'on',
        limits: { ...right.limits, max_pages_per_project_month: pages },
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
        <CardTitle>Analyse des extraits de plans</CardTitle>
      </CardHeader>
      <CardContent className='space-y-4'>
        <p className='text-sm text-muted-foreground'>
          Chaque analyse porte sur une page sélectionnée. L’envoi des images et
          les rendus architecturaux restent fermés.
        </p>
        {rights.map((right) => (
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
                'Abonnement'}
            </label>
            <label className='grid gap-1 text-sm'>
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
            </label>
            <Button type='submit' variant='outline' disabled={busy}>
              Enregistrer
            </Button>
          </form>
        ))}
        <p role='status' className='text-sm'>{message}</p>
      </CardContent>
    </Card>
  );
}
