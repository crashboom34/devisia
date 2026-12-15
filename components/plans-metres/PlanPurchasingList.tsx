'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { PricingBasisInputs } from '@/lib/plans-metres/pricing-basis';
import {
  buildPurchaseList,
  type KnownPurchasePrice,
  type PurchaseMeasurement,
  type PurchasePriceInputs,
} from '@/lib/plans-metres/purchasing';

export interface PlanPurchasingListProps {
  /** Pass validated measurements only. The component never promotes candidates itself. */
  measurements: readonly PurchaseMeasurement[];
  /** Same artisan-owned inputs already used by PlanPricingBasis. */
  pricingInputs: PricingBasisInputs;
  /** Optional explicit prices. Missing entries remain visible and unpriced. */
  priceInputs?: PurchasePriceInputs;
  knownPrices?: KnownPurchasePrice[];
}

const quantityFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 });
const currencyFormatter = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const quantity = (value: number | null, unit: string) => value === null ? 'À renseigner' : `${quantityFormatter.format(value)} ${unit}`;
const currency = (cents: number | null) => cents === null ? '—' : currencyFormatter.format(cents / 100);

const statusLabels = {
  priced: 'Chiffré',
  missing_price: 'Prix manquant',
  invalid_price: 'Prix invalide',
  missing_purchase_quantity: 'Quantité à compléter',
  incompatible_price_basis: 'Base de prix incompatible',
} as const;

export function PlanPurchasingList({
  measurements,
  pricingInputs,
  priceInputs = {},
  knownPrices = [],
}: PlanPurchasingListProps) {
  const [manualPrices, setManualPrices] = useState<PurchasePriceInputs>({});
  const rows = buildPurchaseList(measurements, pricingInputs, { ...priceInputs, ...manualPrices });
  const pricedCount = rows.filter((row) => row.pricingStatus === 'priced').length;

  return <section aria-labelledby="plan-purchasing-title" className="space-y-4 rounded-xl border border-slate-700 bg-slate-950/45 p-3 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 id="plan-purchasing-title" className="text-sm font-semibold text-white">Liste d’approvisionnement</h3>
        <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-400">
          Vérifiez les besoins, les conditionnements et le prix d’achat par ouvrage.
        </p>
      </div>
      <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200">
        {pricedCount}/{rows.length} chiffré{pricedCount > 1 ? 's' : ''}
      </span>
    </div>

    {!rows.length && <p className="rounded-lg border border-dashed border-slate-700 p-4 text-sm text-slate-400">
      Validez et sélectionnez au moins un métré pour préparer les achats.
    </p>}

    <div className="space-y-3">
      {rows.map((row) => <article key={row.measurementId} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="text-sm font-medium text-slate-100">{row.label}</h4>
            {row.lot && <p className="text-xs text-slate-400">{row.lot}</p>}
          </div>
          <span className={row.pricingStatus === 'priced'
            ? 'rounded-full bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-200'
            : 'rounded-full bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200'}>
            {statusLabels[row.pricingStatus]}
          </span>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
          <div><dt className="text-slate-500">Travaux mesurés</dt><dd className="mt-1 font-mono tabular-nums text-slate-200">{quantity(row.workQuantity, row.unit)}</dd></div>
          <div><dt className="text-slate-500">Besoin avec pertes</dt><dd className="mt-1 font-mono tabular-nums text-slate-200">{quantity(row.requiredPurchaseQuantity, row.unit)}</dd></div>
          <div><dt className="text-slate-500">À commander</dt><dd className="mt-1 font-mono tabular-nums text-white">{quantity(row.orderQuantity, row.unit)}</dd></div>
          <div><dt className="text-slate-500">Conditionnements</dt><dd className="mt-1 font-mono tabular-nums text-slate-200">{row.packCount === null ? '—' : `${quantityFormatter.format(row.packCount)} × ${quantity(row.packSize, row.unit)}`}</dd></div>
          <div><dt className="text-slate-500">Prix HT</dt><dd className="mt-1 font-mono tabular-nums text-slate-200">{currency(row.unitPriceHtCents)}{row.unitPriceHtCents !== null ? row.priceBasis === 'pack' ? ' / conditionnement' : ` / ${row.unit}` : ''}</dd></div>
          <div><dt className="text-slate-500">Total HT</dt><dd className="mt-1 font-mono tabular-nums text-white">{currency(row.totalHtCents)}</dd></div>
        </dl>

        <div className="mt-3 grid gap-2 border-t border-slate-800 pt-3 text-xs sm:grid-cols-2">
          <p><span className="text-slate-500">Source du prix : </span><span className="text-slate-300">{row.priceProvenance?.label ?? 'Non renseignée'}</span>{row.priceProvenance?.reference ? <span className="text-slate-500"> · {row.priceProvenance.reference}</span> : null}</p>
          <p><span className="text-slate-500">Fournisseur : </span><span className="text-slate-300">{row.vendorProvenance?.name ?? 'Non renseigné'}</span>{row.vendorProvenance?.reference ? <span className="text-slate-500"> · {row.vendorProvenance.reference}</span> : null}</p>
        </div>
        <details className="mt-2 text-xs text-slate-300">
          <summary className="cursor-pointer">Saisir un prix d’achat</summary>
          {knownPrices.some((price) => price.unit.normalize('NFKC') === row.unit.normalize('NFKC')) && (
            <label className="mt-2 grid gap-1">
              Coût observé sur ce chantier
              <select className="rounded border border-slate-700 bg-slate-950 p-2" value="" onChange={(event) => {
                const choice = knownPrices.find((item) => item.id === event.target.value);
                if (choice) setManualPrices((current) => ({ ...current, [row.measurementId]: choice.price }));
              }}>
                <option value="">Choisir un coût à reprendre</option>
                {knownPrices.filter((price) => price.unit.normalize('NFKC') === row.unit.normalize('NFKC')).map((item) => (
                  <option key={item.id} value={item.id}>{item.label} · {currency(item.price.priceHtCents)} · {item.price.provenance.observedAt}</option>
                ))}
              </select>
            </label>
          )}
          <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const raw = String(fields.get('price') ?? '').trim().replace(',', '.');
            const price = /^\d{1,8}(?:\.\d{1,2})?$/.test(raw) ? Math.round(Number(raw) * 100) : NaN;
            const vendor = String(fields.get('vendor') ?? '').trim().slice(0, 100);
            if (Number.isSafeInteger(price)) setManualPrices((current) => ({ ...current, [row.measurementId]: {
              priceHtCents: price, basis: fields.get('basis') === 'pack' ? 'pack' : 'purchase_unit',
              provenance: { kind: 'manual', label: 'Saisie de l’artisan' },
              vendor: vendor ? { name: vendor } : undefined,
            } }));
          }}>
            <label className="grid gap-1">Prix HT (€)<Input className="w-28" name="price" inputMode="decimal" required pattern="[0-9]{1,8}([.,][0-9]{1,2})?" /></label>
            <label className="grid gap-1">Base du prix<select name="basis" className="rounded border border-slate-700 bg-slate-950 p-2">
              <option value="purchase_unit">Par {row.unit}</option>
              {row.packCount !== null && <option value="pack">Par conditionnement</option>}
            </select></label>
            <label className="grid gap-1">Fournisseur<Input className="w-32" name="vendor" maxLength={100} /></label>
            <Button type="submit" size="xs">Calculer l’achat</Button>
          </form>
        </details>
        {row.issues.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-300">
          {row.issues.map((issue, index) => <li key={`${issue}-${index}`}>{issue}</li>)}
        </ul>}
      </article>)}
    </div>
  </section>;
}

export default PlanPurchasingList;
