'use client';

import { useEffect, useMemo, useState } from 'react';
import { Radar, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { radarFingerprint, runQuoteRadar, type RadarFinding, type RadarInput, type RadarSeverity } from '@/lib/quote-radar';

type FindingStatus = 'open' | 'done' | 'not_applicable';

interface StoredRun {
  fingerprint: string;
  ranAt: string;
  findings: RadarFinding[];
  statuses: Record<string, FindingStatus>;
}

const SEVERITY_LABEL: Record<RadarSeverity, string> = { haute: 'haute', moyenne: 'moyenne', info: 'information' };
const SEVERITY_STYLE: Record<RadarSeverity, string> = {
  haute: 'border-red-500/40 bg-red-500/10 text-red-200',
  moyenne: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  info: 'border-slate-600 bg-slate-700/30 text-slate-200',
};

function storageKey(estimateId: string, revision: number) {
  return `devisia:radar:${estimateId}:${revision}`;
}

function readRun(key: string): StoredRun | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredRun;
    return typeof parsed?.fingerprint === 'string' && Array.isArray(parsed.findings) && parsed.statuses && typeof parsed.statuses === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeRun(key: string, run: StoredRun) {
  try { window.localStorage.setItem(key, JSON.stringify(run)); } catch { /* storage full or disabled: keep in memory */ }
}

/** On-demand omission check of a quote. Suggestions only: nothing is changed in the quote. */
export default function QuoteRadarPanel({ estimateId, revision, input }: { estimateId: string; revision: number; input: RadarInput }) {
  const key = storageKey(estimateId, revision);
  const fingerprint = useMemo(() => radarFingerprint(input), [input]);
  const [run, setRun] = useState<StoredRun | null>(null);

  useEffect(() => { setRun(readRun(key)); }, [key]);

  const stale = run !== null && run.fingerprint !== fingerprint;

  function launch() {
    const findings = runQuoteRadar(input);
    // Keep the decisions on findings that survive an unrelated change.
    const statuses: Record<string, FindingStatus> = {};
    for (const finding of findings) {
      const previous = run?.statuses[finding.id];
      if (previous && previous !== 'open') statuses[finding.id] = previous;
    }
    const next = { fingerprint, ranAt: new Date().toISOString(), findings, statuses };
    setRun(next);
    writeRun(key, next);
  }

  function mark(finding: RadarFinding, status: FindingStatus) {
    if (!run) return;
    const next = { ...run, statuses: { ...run.statuses, [finding.id]: status } };
    setRun(next);
    writeRun(key, next);
  }

  const open = run ? run.findings.filter((finding) => (run.statuses[finding.id] ?? 'open') === 'open') : [];
  const closed = run ? run.findings.filter((finding) => (run.statuses[finding.id] ?? 'open') !== 'open') : [];

  return (
    <section aria-labelledby="quote-radar-title" className="rounded-lg border border-gray-800 bg-brand-darkLight p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="quote-radar-title" className="flex items-center gap-2 text-sm font-semibold text-white">
          <Radar className="h-4 w-4 text-cyan-400" aria-hidden="true" />Radar anti-oubli
        </h3>
        <Button type="button" variant={run && !stale ? 'outline' : 'primary'} size="sm" className="min-h-11" onClick={launch}>
          {run ? <><RotateCcw className="h-4 w-4" aria-hidden="true" />Relancer le contrôle</> : 'Contrôler avant envoi'}
        </Button>
      </div>
      <p className="text-xs text-gray-500">Contrôles automatiques et indicatifs. Aucune correction n’est appliquée au devis et ce contrôle ne garantit pas la conformité réglementaire.</p>
      {stale && <p role="status" className="text-sm text-amber-300">Le devis a changé depuis le dernier contrôle. Relancez-le pour mettre les points à jour.</p>}
      {run && (
        <div aria-live="polite" className="space-y-3">
          <p className="text-sm text-gray-300">
            {run.findings.length === 0 ? 'Aucun point détecté.' : `${open.length} point${open.length > 1 ? 's' : ''} à examiner${closed.length ? `, ${closed.length} traité${closed.length > 1 ? 's' : ''} ou non applicable${closed.length > 1 ? 's' : ''}` : ''}.`}
          </p>
          {open.length > 0 && (
            <ul className="space-y-2">
              {open.map((finding) => (
                <li key={finding.id} className={`rounded-lg border p-3 text-sm ${SEVERITY_STYLE[finding.severity]}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-semibold">{finding.title}</p>
                    <span className="text-xs">Gravité {SEVERITY_LABEL[finding.severity]}{finding.categoryName ? ` · ${finding.categoryName}` : ''}</span>
                  </div>
                  <p className="mt-1 break-words text-gray-300">{finding.reason}</p>
                  <p className="mt-1 break-words text-gray-400">À faire : {finding.action}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" className="min-h-11" aria-label={`Marquer traité : ${finding.title}`} onClick={() => mark(finding, 'done')}>Traité</Button>
                    <Button type="button" variant="ghost" size="sm" className="min-h-11" aria-label={`Marquer non applicable : ${finding.title}`} onClick={() => mark(finding, 'not_applicable')}>Non applicable</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {closed.length > 0 && (
            <details className="text-sm text-gray-400">
              <summary className="cursor-pointer py-2">Points traités ou non applicables ({closed.length})</summary>
              <ul className="space-y-1">
                {closed.map((finding) => (
                  <li key={finding.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-words">{finding.title} — {run.statuses[finding.id] === 'done' ? 'traité' : 'non applicable'}</span>
                    <Button type="button" variant="ghost" size="sm" className="min-h-11" aria-label={`Rouvrir : ${finding.title}`} onClick={() => mark(finding, 'open')}>Rouvrir</Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
