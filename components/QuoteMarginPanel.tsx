'use client';

import { AlertTriangle, TrendingUp } from 'lucide-react';
import { formatCurrencyEUR } from '@/lib/pricing/engine';
import type { QuoteMarginSummary } from '@/lib/quote-margin';

function percent(value: number | null) {
  return value === null ? '—' : `${(value * 100).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

const VISIBLE_MISSING = 5;

/** Internal forecast margin of a quote. Never rendered in the client view. */
export default function QuoteMarginPanel({ summary, editing = false }: { summary: QuoteMarginSummary; editing?: boolean }) {
  if (summary.status === 'empty') return null;
  const negative = (summary.margin ?? 0) < 0;
  return (
    <section aria-labelledby="quote-margin-title" aria-live="polite"
      className="rounded-lg border border-gray-800 bg-brand-darkLight p-3 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="quote-margin-title" className="flex items-center gap-2 text-sm font-semibold text-white">
          <TrendingUp className="h-4 w-4 text-cyan-400" aria-hidden="true" />Marge prévisionnelle
        </h3>
        <p className="text-xs text-gray-500">Interne · {editing ? 'mise à jour pendant la modification' : 'coûts prévus du devis'}</p>
      </div>
      {summary.status === 'complete' ? (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          <div><dt className="text-xs text-gray-500">Ventes HT{summary.discountHt > 0 ? ' après remise' : ''}</dt><dd className="text-gray-200">{formatCurrencyEUR(summary.netSalesHt)}</dd></div>
          <div><dt className="text-xs text-gray-500">Coûts prévus</dt><dd className="text-gray-200">{formatCurrencyEUR(summary.knownCost)}</dd></div>
          <div><dt className="text-xs text-gray-500">Marge</dt><dd className={`font-semibold ${negative ? 'text-red-300' : 'text-brand-green'}`}>{formatCurrencyEUR(summary.margin ?? 0)}</dd></div>
          <div><dt className="text-xs text-gray-500">Taux de marque</dt><dd className={negative ? 'text-red-300' : 'text-gray-200'}>{percent(summary.markRate)}</dd></div>
          <div><dt className="text-xs text-gray-500">Taux de marge</dt><dd className={negative ? 'text-red-300' : 'text-gray-200'}>{percent(summary.marginRate)}</dd></div>
        </dl>
      ) : (
        <div className="space-y-2 text-sm">
          <p className="flex items-start gap-2 text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Marge non calculable : {summary.missing.length} ligne{summary.missing.length > 1 ? 's' : ''} sans coût, pour {formatCurrencyEUR(summary.uncoveredHt)} HT.</span>
          </p>
          <ul className="space-y-1 text-xs text-gray-400">
            {summary.missing.slice(0, VISIBLE_MISSING).map((line) => (
              <li key={`${line.categoryIndex}-${line.itemIndex}`} className="break-words">
                {line.categoryName} · {line.poste.trim() || 'Ligne sans intitulé'} — {formatCurrencyEUR(line.amountHt)} HT
              </li>
            ))}
            {summary.missing.length > VISIBLE_MISSING && <li>et {summary.missing.length - VISIBLE_MISSING} autre{summary.missing.length - VISIBLE_MISSING > 1 ? 's' : ''}</li>}
          </ul>
          <p className="text-xs text-gray-500">Coûts connus : {formatCurrencyEUR(summary.knownCost)} sur {summary.costedLines} ligne{summary.costedLines > 1 ? 's' : ''}. Renseignez les matériaux et la main-d’œuvre manquants dans la vue Rentabilité.</p>
        </div>
      )}
      {summary.discountHt > 0 && <p className="text-xs text-gray-500">Remise de {formatCurrencyEUR(summary.discountHt)} HT déduite des ventes ; les coûts ne sont pas réduits.</p>}
    </section>
  );
}
