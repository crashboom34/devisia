'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  currentDossierVersions, readPlanDossier, reconcilePlanDossier, uniquePageFact,
  type DossierDocument, type DossierPage,
} from '@/lib/plans-metres/dossier';
import type { TakeoffMeasurement } from '@/lib/plans-metres/takeoff';

const quantityFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

interface Props {
  documents: DossierDocument[];
  onOpen: (page: DossierPage, factId?: string, measurementId?: string) => void;
  onReview: (pages: DossierPage[], blockedPages: Set<string>) => void;
}

export function PlanDossier({ documents, onOpen, onReview }: Props) {
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [excludedPages, setExcludedPages] = useState<Set<string>>(new Set());
  const [pages, setPages] = useState<DossierPage[]>([]);
  const [messages, setMessages] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; name: string }>();
  const [state, setState] = useState<'idle' | 'reading' | 'paused' | 'done'>('idle');
  const cache = useRef(new Map<string, DossierPage>());
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const versions = currentDossierVersions(documents);
  const pdfs = versions.filter(({ file }) => file.type === 'application/pdf');
  const selected = pdfs.filter(({ versionId }) => !excluded.has(versionId));
  const selectedIds = new Set(selected.map(({ versionId }) => versionId));
  const visiblePages = pages.filter(({ document }) => selectedIds.has(document.versionId));
  const { issues, blockedPages } = reconcilePlanDossier(visiblePages.filter(({ key }) => !excludedPages.has(key)));
  const byLot = new Map<string, Array<{ page: DossierPage; measurement: TakeoffMeasurement }>>();
  const byLevel = new Map<string, DossierPage[]>();
  for (const page of visiblePages) {
    const level = uniquePageFact(page, 'level') ?? 'Niveau non identifié';
    byLevel.set(level, [...(byLevel.get(level) ?? []), page]);
    if (blockedPages.has(page.key) || excludedPages.has(page.key)) continue;
    for (const measurement of page.analysis.measurements) {
      if (measurement.status !== 'proposed') continue;
      const entries = byLot.get(measurement.lot) ?? [];
      entries.push({ page, measurement });
      byLot.set(measurement.lot, entries);
    }
  }

  async function run() {
    if (request.current || !selected.length) return;
    const controller = new AbortController();
    request.current = controller;
    setState('reading');
    setMessages([]);
    setPages([]);
    try {
      const results = await readPlanDossier(selected, cache.current, controller.signal, setProgress,
        (message) => setMessages((current) => [...current, message]));
      controller.signal.throwIfAborted();
      reportReview(results, excludedPages);
      setPages(results);
      setState('done');
    } catch (error) {
      if (controller.signal.aborted) {
        setState('paused');
      } else {
        setMessages([error instanceof Error ? error.message : 'Analyse interrompue.']);
        setState('idle');
      }
    } finally {
      request.current = null;
    }
  }

  function reportReview(results: DossierPage[], ignored: Set<string>) {
    const active = results.filter(({ key }) => !ignored.has(key));
    const { blockedPages } = reconcilePlanDossier(active);
    for (const result of results) {
      if (ignored.has(result.key)) blockedPages.add(result.key);
    }
    onReview(results, blockedPages);
  }

  function selectPage(page: DossierPage, checked: boolean) {
    const next = new Set(excludedPages);
    if (checked) next.delete(page.key);
    else next.add(page.key);
    setExcludedPages(next);
    reportReview(visiblePages, next);
  }

  if (!pdfs.length) return null;

  return (
    <section aria-labelledby="plan-dossier-heading" className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="plan-dossier-heading" className="text-sm font-semibold text-white">Analyse du dossier</h2>
          <p className="text-xs text-slate-400">{selected.length} PDF sélectionné(s) · traitement sur cet appareil</p>
        </div>
        {state === 'reading'
          ? <Button type="button" size="sm" variant="outline" onClick={() => request.current?.abort()}>Interrompre</Button>
          : <Button type="button" size="sm" disabled={!selected.length} onClick={() => void run()}>
              {state === 'paused' ? 'Reprendre le dossier' : 'Analyser le dossier'}
            </Button>}
      </div>
      <details className="text-sm text-slate-300">
        <summary className="cursor-pointer">Choisir les PDF</summary>
        <fieldset className="mt-2 grid gap-2 sm:grid-cols-2" disabled={state === 'reading'}>
          {pdfs.map((document) => (
            <label key={document.versionId} className="flex items-start gap-2 break-all">
              <input type="checkbox" className="mt-1 accent-cyan-400" checked={selectedIds.has(document.versionId)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setExcluded((current) => {
                    const next = new Set(current);
                    if (checked) next.delete(document.versionId);
                    else next.add(document.versionId);
                    return next;
                  });
                  setPages([]);
                  setState('idle');
                }} />
              <span>{document.name} · v{document.version}</span>
            </label>
          ))}
        </fieldset>
      </details>
      {versions.some(({ file }) => file.type !== 'application/pdf') && (
        <p className="text-xs text-slate-400">Ouvrez chaque image pour lancer son OCR local.</p>
      )}
      {progress && state === 'reading' && (
        <div role="status" className="space-y-1 text-xs text-slate-300">
          <p>{progress.done} / {progress.total} pages · {progress.name}</p>
          <progress aria-label="Progression du dossier" value={progress.done} max={Math.max(1, progress.total)} className="w-full accent-cyan-400" />
        </div>
      )}
      {state === 'paused' && <p role="status" className="text-xs text-slate-300">Lecture interrompue. Les pages terminées seront réutilisées dans cette session.</p>}
      {messages.map((message, index) => <p role="status" key={index} className="break-words text-xs text-amber-200">{message}</p>)}
      {visiblePages.length > 0 && (
        <div className="space-y-3 text-sm text-slate-300">
          {issues.map((issue, index) => (
            <div key={index} className="space-y-1 rounded border border-amber-500/30 p-2 text-xs text-amber-100">
              <p>{issue.message}</p>
              {issue.facts ? issue.facts.map((fact) => {
                const page = issue.pages.find(({ document, page }) => document.versionId === fact.source.documentVersionId && page === fact.source.page);
                return page && <button key={fact.id} type="button" className="block text-left underline" onClick={() => onOpen(page, fact.id)}>
                  {page.document.name} · p. {page.page} · {fact.value} {fact.unit}
                </button>;
              }) : issue.pages.map((page) => pageLink(page, onOpen))}
            </div>
          ))}
          <details>
            <summary className="cursor-pointer">{visiblePages.length} pages lues · voir par niveau</summary>
            <p className="mt-2 text-xs text-slate-400">Décochez une page après avoir vérifié la source à retenir. Le plan reste consultable.</p>
            {Array.from(byLevel).map(([level, rows]) => (
              <div key={level} className="mt-2">
                <h3 className="font-medium uppercase">{level}</h3>
                {rows.map((page) => (
                  <div key={page.key} className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1 accent-cyan-400"
                      aria-label={`Retenir ${page.document.name}, page ${page.page}`}
                      checked={!excludedPages.has(page.key)} onChange={(event) => selectPage(page, event.currentTarget.checked)} />
                    {pageLink(page, onOpen, page.needsOcr ? 'OCR à lancer' : uniquePageFact(page, 'document_type') ?? 'Type non identifié')}
                  </div>
                ))}
              </div>
            ))}
          </details>
          {byLot.size > 0 && <details open>
            <summary className="cursor-pointer font-medium text-white">Propositions par lot</summary>
            <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from(byLot).map(([lot, rows]) => (
                <details key={lot} className="min-w-0 rounded border border-slate-800 p-2">
                  <summary className="cursor-pointer font-medium text-white">{lot} · {rows.length}</summary>
                  {rows.map(({ page, measurement }) => (
                    <button key={measurement.id} type="button" className="block w-full break-words py-1 text-left text-xs"
                      onClick={() => onOpen(page, undefined, measurement.id)}>
                      <span className="block text-cyan-100">{measurement.label} · {quantityFormat.format(measurement.quantity)} {measurement.unit}</span>
                      <span className="text-slate-400">{page.document.name} · v{page.document.version} · p. {page.page}</span>
                    </button>
                  ))}
                </details>
              ))}
            </div>
          </details>}
        </div>
      )}
    </section>
  );
}

function pageLink(page: DossierPage, onOpen: Props['onOpen'], detail?: string) {
  return <button key={page.key} type="button" className="block max-w-full break-words py-1 text-left text-xs underline decoration-slate-600 underline-offset-2"
    onClick={() => onOpen(page)}>
    {page.document.name} · v{page.document.version} · p. {page.page}{detail && ` · ${detail}`}
  </button>;
}
