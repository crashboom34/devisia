'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

interface Receipt {
  id: string;
  page: number;
  reviewed_at: string;
  observation_count: number;
  question_count: number;
}

export default function PlanAnalysisHistory({ projectId, versionId, revision }: {
  projectId: string;
  versionId: string;
  revision?: unknown;
}) {
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setReceipts([]);
    setFailed(false);
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('list_plan_page_reviews', {
          p_project: projectId, p_version: versionId,
        });
        if (error) throw error;
        if (current) setReceipts(data ?? []);
      } catch {
        if (current) setFailed(true);
      }
    })();
    return () => { current = false; };
  }, [projectId, versionId, revision]);
  if (failed) return <p className="text-xs text-slate-400">Historique des analyses indisponible.</p>;
  if (!receipts.length) return null;
  return <details className="rounded-md border border-slate-800 p-3 text-xs">
    <summary className="cursor-pointer">Mes analyses de cette version ({receipts.length})</summary>
    <ul className="mt-2 space-y-2 text-slate-300">{receipts.map((row) =>
      <li key={row.id}>Page {row.page} · {new Date(row.reviewed_at).toLocaleString('fr-FR')} · {row.observation_count} observation(s) · {row.question_count} question(s)</li>)}</ul>
  </details>;
}
