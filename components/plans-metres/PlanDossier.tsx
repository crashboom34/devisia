'use client';

import { useEffect, useRef, useState } from 'react';
import { SheetReview } from './SheetReview';
import { Button } from '@/components/ui/button';
import {
  currentDossierVersions, readPlanDossier, reconcilePlanDossier, uniquePageFact,
  type DossierDocument, type DossierHeightSuggestion, type DossierPage, type DossierReconciliation,
} from '@/lib/plans-metres/dossier';
import {
  clearPersistentDossierPages, dossierPersistenceScope, loadPersistentDossierPages, savePersistentDossierPages,
  type DossierPersistence,
} from '@/lib/plans-metres/dossier-cache';
import type { TakeoffMeasurement } from '@/lib/plans-metres/takeoff';

const quantityFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

interface Props {
  documents: DossierDocument[];
  localOcr?: boolean;
  onOpen: (page: DossierPage, factId?: string, measurementId?: string) => void;
  onReview: (pages: DossierPage[], blockedPages: Set<string>, reconciliation: DossierReconciliation) => void;
  onUseHeightSuggestion?: (suggestion: DossierHeightSuggestion) => void;
  persistence?: DossierPersistence;
}

export function PlanDossier({ documents, onOpen, onReview, onUseHeightSuggestion, persistence, localOcr = false }: Props) {
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [excludedPages, setExcludedPages] = useState<Set<string>>(new Set());
  const [pages, setPages] = useState<DossierPage[]>([]);
  const [messages, setMessages] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; name: string }>();
  const [state, setState] = useState<'idle' | 'reading' | 'paused' | 'done'>('idle');
  const cache = useRef(new Map<string, DossierPage>());
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const versions = currentDossierVersions(documents).map(latest =>
    documents.find(d => d.id === latest.id && d.versionId === choices[latest.id]) ?? latest);
  const pdfs = versions.filter(({ file }) => file.type === 'application/pdf');
  const selected = pdfs.filter(({ versionId }) => !excluded.has(versionId));
  const selectedIds = new Set(selected.map(({ versionId }) => versionId));
  const visiblePages = pages.filter(({ document }) => selectedIds.has(document.versionId));
  const reconciliation = reconcilePlanDossier(visiblePages.filter(({ key }) => !excludedPages.has(key)));
  const { issues, blockedPages, blockedMeasurementIds, heightSuggestions } = reconciliation;
  const byLot = new Map<string, Array<{ page: DossierPage; measurement: TakeoffMeasurement }>>();
  const byLevel = new Map<string, DossierPage[]>();
  for (const page of visiblePages) {
    const level = uniquePageFact(page, 'level') ?? 'Niveau non identifié';
    byLevel.set(level, [...(byLevel.get(level) ?? []), page]);
    if (blockedPages.has(page.key) || excludedPages.has(page.key)) continue;
    for (const measurement of page.analysis.measurements) {
      if (measurement.status !== 'proposed' || blockedMeasurementIds.has(measurement.id)) continue;
      const entries = byLot.get(measurement.lot) ?? [];
      entries.push({ page, measurement });
      byLot.set(measurement.lot, entries);
    }
  }

  async function run(retry = false) {
    if (request.current || !selected.length) return;
    const controller = new AbortController();
    request.current = controller;
    setState('reading');
    setMessages([]);
    const errors = new Set<string>();
    if (!retry) setPages([]);
    try {
      if (dossierPersistenceScope(persistence)) {
        try {
          const restored = await loadPersistentDossierPages(persistence, selected);
          restored.forEach((page, key) => cache.current.set(key, page));
          if (restored.size) setMessages([`${restored.size} page(s) reprise(s) depuis le cache privé de ce navigateur.`]);
        } catch (error) {
          setMessages([error instanceof Error ? error.message : 'La reprise privée est indisponible.']);
        }
      }
      const results = await readPlanDossier(selected, cache.current, controller.signal, setProgress,
        (message) => setMessages((current) => [...current, message]),
        { localOcr, onFailure: (id) => errors.add(id) });
      setFailed(errors);
      controller.signal.throwIfAborted();
      if (dossierPersistenceScope(persistence)) {
        try {
          await savePersistentDossierPages(persistence, results);
        } catch (error) {
          setMessages((current) => [...current, error instanceof Error ? error.message : 'La reprise privée n’a pas été enregistrée.']);
        }
      }
      reportReview(results, excludedPages);
      setPages(results);
      setState('done');
    } catch (error) {
      if (controller.signal.aborted) {
        if (dossierPersistenceScope(persistence)) {
          const completed = Array.from(cache.current.values()).filter(({ document }) => selectedIds.has(document.versionId));
          try {
            await savePersistentDossierPages(persistence, completed);
          } catch {
            setMessages((current) => [...current, 'La reprise privée n’a pas pu être enregistrée.']);
          }
        }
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
    const next = reconcilePlanDossier(active);
    for (const result of results) {
      if (ignored.has(result.key)) next.blockedPages.add(result.key);
    }
    onReview(results, next.blockedPages, next);
  }

  async function clearPrivateResume() {
    try {
      await clearPersistentDossierPages(persistence);
      setMessages((current) => [...current, 'Reprise privée effacée pour ce dossier.']);
    } catch (error) {
      setMessages((current) => [...current, error instanceof Error ? error.message : 'La reprise privée n’a pas pu être effacée.']);
    }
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
          {dossierPersistenceScope(persistence) && (
            <p className="text-xs text-slate-500">Reprise privée consentie · extraction seule · effacement disponible</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {dossierPersistenceScope(persistence) && state !== 'reading' && (
            <Button type="button" size="sm" variant="ghost" onClick={() => void clearPrivateResume()}>Effacer la reprise</Button>
          )}
          {state === 'reading'
            ? <Button type="button" size="sm" variant="outline" onClick={() => request.current?.abort()}>Interrompre</Button>
            : <Button type="button" size="sm" disabled={!selected.length} onClick={() => void run()}>
                {state === 'paused' ? 'Reprendre le dossier' : 'Analyser le dossier'}
              </Button>}
        </div>
      </div>
      <details className="text-sm text-slate-300">
        <summary className="cursor-pointer">Choisir les PDF</summary>
        <fieldset className="mt-2 grid gap-2 sm:grid-cols-2" disabled={state === 'reading'}>
          {pdfs.map((document) => (
            <div key={document.versionId} className="min-w-0">
            <label className="flex items-start gap-2 break-all">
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
            {documents.filter(d => d.id === document.id && d.file.type === 'application/pdf').length > 1 &&
              <select aria-label={'Version de ' + document.name} value={document.versionId}
                className="my-1 min-h-10 max-w-full rounded border border-slate-600 bg-slate-950 px-2"
                onChange={event => {
                  setChoices({...choices, [document.id]: event.target.value});
                  setPages([]);
                  setState('idle');
                }}>
                {documents.filter(d => d.id === document.id && d.file.type === 'application/pdf').map(d =>
                  <option key={d.versionId} value={d.versionId}>Version {d.version}</option>)}
              </select>}
            </div>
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
      {state === 'paused' && <p role="status" className="text-xs text-slate-300">
        Lecture interrompue. Les pages terminées seront réutilisées {dossierPersistenceScope(persistence) ? 'sur ce navigateur privé' : 'dans cette session'}.
      </p>}
      {state === 'done' && failed.size > 0 && <Button type="button" size="sm" variant="outline" onClick={() => void run(true)}>
        Reprendre les pages en erreur · {failed.size} document(s)
      </Button>}
      {messages.map((message, index) => <p role="status" key={index} className="break-words text-xs text-amber-200">{message}</p>)}
      {visiblePages.length > 0 && (
        <div className="space-y-3 text-sm text-slate-300">
          <SheetReview pages={visiblePages.filter(p => !excludedPages.has(p.key))} review={reconciliation}
            onOpen={onOpen} onIdentity={(source, identity) => {
              const updated = pages.map(p => p.key === source.key ? { ...p, identity } : p);
              cache.current.set(source.key, { ...source, identity });
              setPages(updated);
              reportReview(updated, excludedPages);
            }} />
          {issues.map((issue, index) => (
            <div key={index} className="space-y-1 rounded border border-amber-500/30 p-2 text-xs text-amber-100">
              <p>{issue.message}</p>
              {issue.facts ? issue.facts.map((fact) => {
                const page = issue.pages.find(({ document, page }) => document.versionId === fact.source.documentVersionId && page === fact.source.page);
                return page && <button key={`${page.key}:${fact.id}`} type="button" className="block text-left underline" onClick={() => onOpen(page, fact.id)}>
                  {page.document.name} · p. {page.page} · {fact.value} {fact.unit}
                </button>;
              }) : issue.pages.map((page) => pageLink(page, onOpen))}
            </div>
          ))}
          {heightSuggestions.length > 0 && (
            <details open>
              <summary className="cursor-pointer font-medium text-white">Hauteurs trouvées dans d’autres plans · {heightSuggestions.length}</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {heightSuggestions.map((suggestion) => (
                  <article key={suggestion.id} className="rounded border border-cyan-500/30 p-2 text-xs">
                    <p className="font-medium text-cyan-100">{suggestion.room} · {suggestion.level}</p>
                    <p>{quantityFormat.format(suggestion.areaSource.measurement.quantity)} m² × {quantityFormat.format(suggestion.heightMeters)} m = {quantityFormat.format(suggestion.projectedVolumeM3)} m³ proposé</p>
                    <p className="mt-1 text-slate-400">Deux sources séparées, à contrôler avant validation.</p>
                    <button type="button" className="block underline" onClick={() => onOpen(
                      suggestion.areaSource.page, undefined, suggestion.areaSource.measurement.id,
                    )}>Surface · {suggestion.areaSource.page.document.name} · p. {suggestion.areaSource.page.page}</button>
                    {suggestion.heightSources.map(({ page, fact }) => (
                      <button key={`${page.key}:${fact.id}`} type="button" className="block underline" onClick={() => onOpen(page, fact.id)}>
                        Hauteur · {page.document.name} · p. {page.page} · {fact.value} {fact.unit}
                      </button>
                    ))}
                    {onUseHeightSuggestion && (
                      <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => onUseHeightSuggestion(suggestion)}>
                        Utiliser après contrôle
                      </Button>
                    )}
                  </article>
                ))}
              </div>
            </details>
          )}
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
