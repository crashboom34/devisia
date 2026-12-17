'use client';

import { useState } from 'react';
import { classifySheet, sheetKinds, workSchedule, type SheetIdentity } from '@/lib/plans-metres/sheet-review';
import { compareQuantityReference, quantityReviewRows } from '@/lib/plans-metres/quantity-review';
import type { DossierPage, DossierReconciliation } from '@/lib/plans-metres/dossier';

interface Props {
  pages: DossierPage[];
  review: DossierReconciliation;
  onIdentity: (page: DossierPage, identity: SheetIdentity) => void;
  onOpen: (page: DossierPage, factId?: string, measurementId?: string) => void;
}

const format = new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 3});
const keys = ['building', 'level', 'lot'] as const;
const titles = {building: 'Bâtiment', level: 'Niveau', lot: 'Lot'};

export function SheetReview({ pages, review, onIdentity, onOpen }: Props) {
  const [filters, setFilters] = useState({building: '', level: '', lot: ''});
  const [limit, setLimit] = useState(30);
  const [references, setReferences] = useState<Record<string, { quantity: string; source: string }>>({});
  const rows = workSchedule(pages, review).map(row => ({...row, lot: row.measurement.lot}));
  const quantityRows = quantityReviewRows(pages, review);
  const visibleQuantityRows = quantityRows.filter(row => keys.every(key => !filters[key] || filters[key] === row[key]));
  const visible = rows.filter(row => keys.every(k => !filters[k] || filters[k] === row[k]));
  const specs = pages.flatMap(page => (page.specifications ?? []).map(spec => ({ ...spec, page, ...classifySheet(page) })))
    .filter(row => keys.every(k => !filters[k] || filters[k] === row[k]));
  const sources = [...rows, ...specs];
  return <div className="min-w-0 space-y-3">
    <details open={pages.some(p => !p.identity)}>
      <summary className="cursor-pointer text-sm font-medium text-white">Identifier les planches · {pages.filter(p => p.identity).length}/{pages.length} confirmées</summary>
      <p className="my-2 text-xs text-slate-400">Vérifiez les indications du titre et du fichier. Modifiez la localisation pour recalculer les rapprochements de cette session.</p>
      <div className="max-h-96 space-y-2 overflow-auto">
        {pages.map(page => {
          const identity = classifySheet(page);
          return <form key={page.key} className="grid gap-2 rounded-md border border-slate-700 p-3 sm:grid-cols-2 xl:grid-cols-5"
            onSubmit={event => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const field = (key: string) => String(data.get(key) ?? '').trim().slice(0, 60);
              if (!field('building') || !field('kind')) return;
              onIdentity(page, {building: field('building'), level: field('level'), variant: field('variant'), kind: field('kind')});
            }}>
            <button type="button" className="col-span-full break-words text-left text-xs text-cyan-200 underline" onClick={() => onOpen(page)}>
              {page.document.name} · v{page.document.version} · p. {page.page}{page.identity ? ' · Identifiée' : ' · À confirmer'}
            </button>
            <div className="col-span-full flex flex-wrap items-center gap-2 text-xs">
              {page.analysis.facts.filter(f => f.type === 'scale' || f.type === 'room').slice(0, 12).map(f =>
                <button key={f.id} type="button" className="rounded border border-slate-600 px-2 py-1 text-slate-200"
                  onClick={() => onOpen(page, f.id)}>
                  {f.type === 'scale' ? 'Échelle proposée' : 'Repère'} · {f.value} · voir sur le plan
                </button>)}
              {page.analysis.measurements.length === 0 && <p className="text-amber-200">Aucun métré automatique fiable. Vérifiez une distance connue puis calibrez le plan.</p>}
            </div>
            {(['building', 'level', 'variant'] as const).map(key =>
              <label key={key} className="min-w-0 text-xs text-slate-300">{key === 'variant' ? 'Variante' : titles[key]}
                <input className="mt-1 block min-h-10 w-full rounded border border-slate-600 bg-slate-950 px-2 text-sm text-white"
                  name={key} required={key === 'building'} maxLength={60} defaultValue={identity[key]} placeholder={key === 'variant' ? 'Facultatif' : 'À préciser'} />
              </label>)}
            <label className="min-w-0 text-xs text-slate-300">Document
              <select name="kind" required className="mt-1 block min-h-10 w-full rounded border border-slate-600 bg-slate-950 px-2 text-sm text-white" defaultValue={identity.kind}>
                <option value="">Choisir</option>
                {[...sheetKinds, 'Autre'].map(kind => <option key={kind}>{kind}</option>)}
              </select>
            </label>
            <button className="min-h-10 self-end rounded border border-cyan-700 px-2 text-sm text-cyan-100 hover:bg-cyan-900" type="submit">{page.identity ? 'Actualiser' : 'Confirmer la planche'}</button>
          </form>;
        })}
      </div>
    </details>
    <h3 className="text-sm font-semibold text-slate-100">Tableau des ouvrages</h3>
    <p className="text-xs text-slate-400">Propositions locales avant validation. Ouvrez la source pour vérifier la cote, la formule et les hypothèses.</p>
    <div className="grid gap-2 sm:grid-cols-3">
      {keys.map(key => <label key={key} className="min-w-0 text-xs text-slate-300">{titles[key]}
        <select value={filters[key]} onChange={event => { setFilters({...filters, [key]: event.target.value}); setLimit(30); }}
          className="mt-1 block min-h-10 w-full rounded border border-slate-600 bg-slate-950 px-2 text-sm text-white">
          <option value="">Tous</option>
          {Array.from(new Set(sources.map(row => row[key]).filter(Boolean))).sort().map(item => <option key={item}>{item}</option>)}
        </select>
      </label>)}
    </div>
    <p aria-live="polite" className="text-xs text-slate-300">{visible.length} quantité(s) · {specs.length} mention(s) contractuelle(s) à vérifier</p>
    {visible.slice(0, limit).map(({measurement: m, page, building, level, variant, status}) =>
      <button key={page.key + m.id} type="button" onClick={() => onOpen(page, undefined, m.id)}
        className="grid w-full min-w-0 gap-1 border-b border-slate-700 py-2 text-left text-xs hover:bg-slate-800 sm:grid-cols-[1fr_auto]">
        <span className="break-words text-slate-100">{m.lot} · {m.label}</span>
        <span className="font-medium tabular-nums text-cyan-100">{format.format(m.quantity)} {m.unit} · {status}</span>
        <span className="break-words text-slate-400">{[building || 'Bâtiment à identifier', level, variant, page.document.name].filter(Boolean).join(' · ')} · v{page.document.version} · p. {page.page}</span>
        <span className="text-cyan-200 underline">Voir la source</span>
      </button>)}
    {visible.length > limit && <button type="button" className="p-2 text-sm underline" onClick={() => setLimit(limit + 30)}>Afficher la suite</button>}
    <details>
      <summary className="cursor-pointer text-sm font-medium text-white">Comparer à un relevé indépendant</summary>
      <p className="my-2 text-xs text-slate-400">Chaque ligne reste à vérifier. Le relevé sert uniquement à calculer un écart local : il ne valide ni le métré, ni le devis.</p>
      <div className="max-h-[32rem] space-y-2 overflow-auto">
        {visibleQuantityRows.map(row => {
          const sourcePage = pages.find(page => page.key === row.pageKey);
          const reference = references[row.key] ?? { quantity: '', source: '' };
          const referenceQuantity = Number(reference.quantity.replace(',', '.'));
          const comparison = row.quantity !== undefined && row.unit && Number.isFinite(referenceQuantity)
            ? compareQuantityReference(row.quantity, row.unit, { quantity: referenceQuantity, unit: row.unit, source: reference.source }) : undefined;
          return <article key={row.key} className="grid min-w-0 gap-2 rounded-md border border-slate-700 p-3 text-xs sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0 space-y-1">
              <p className="break-words font-medium text-slate-100">{row.lot} · {row.label}</p>
              <p className="break-words text-slate-400">{[row.building || 'Bâtiment à identifier', row.level, row.documentName].filter(Boolean).join(' · ')} · v{row.documentVersion} · p. {row.page}</p>
              <p className="text-slate-300">Origine · {row.evidence} · {row.validation}</p>
              {row.missingReason && <p className="text-amber-200">{row.missingReason}</p>}
              {sourcePage && row.source && <button type="button" className="text-cyan-200 underline" onClick={() => onOpen(sourcePage, undefined, row.source?.measurementId)}>Voir la source</button>}
            </div>
            {row.quantity !== undefined && row.unit && <div className="min-w-44 space-y-1">
              <p className="font-medium tabular-nums text-cyan-100">Moteur · {format.format(row.quantity)} {row.unit}</p>
              <label className="block text-slate-300">Relevé indépendant ({row.unit})
                <input aria-label={`Relevé indépendant pour ${row.label} · ${row.documentName} v${row.documentVersion}`}
                  value={reference.quantity} onChange={event => setReferences(current => ({ ...current, [row.key]: { ...reference, quantity: event.target.value } }))}
                  inputMode="decimal" className="mt-1 block min-h-10 w-full rounded border border-slate-600 bg-slate-950 px-2 text-sm text-white" />
              </label>
              <label className="block text-slate-300">Source et date du relevé
                <input aria-label={`Source du relevé pour ${row.label} · ${row.documentName} v${row.documentVersion}`}
                  value={reference.source} onChange={event => setReferences(current => ({ ...current, [row.key]: { ...reference, source: event.target.value } }))}
                  maxLength={160} className="mt-1 block min-h-10 w-full rounded border border-slate-600 bg-slate-950 px-2 text-sm text-white" />
              </label>
              {comparison && <p className="tabular-nums text-slate-200">Écart · {format.format(comparison.delta)} {row.unit} · {format.format(comparison.deltaPercent)} %</p>}
            </div>}
          </article>;
        })}
      </div>
    </details>
    {specs.length > 0 && <details>
      <summary className="cursor-pointer">Prestations à rapprocher du descriptif</summary>
      {specs.slice(0, 60).map(({page, lot, text, bounds}, index) =>
        <button key={page.key + index} type="button" className="block break-words py-2 text-left text-xs" onClick={() => onOpen(page)}>
          {lot} · {text} · {page.document.name} v{page.document.version} p. {page.page} · zone {Math.round(bounds.x*100)} %, {Math.round(bounds.y*100)} %
        </button>)}
    </details>}
  </div>;
}
