'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  calculatePricingBasis,
  setPricingBasisInput,
  type PricingBasisInputField,
  type PricingBasisInputs,
} from '@/lib/plans-metres/pricing-basis';

export interface PlanPricingBasisMeasurement {
  id: string;
  label: string;
  quantity: number;
  unit: string;
}

export interface PlanPricingBasisProps {
  measurements: readonly PlanPricingBasisMeasurement[];
  pricingInputs: PricingBasisInputs;
  onPricingInputsChange: (next: PricingBasisInputs) => void;
  disabled?: boolean;
}

const formatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 });
const format = (value: number) => formatter.format(value);

export function PlanPricingBasis({
  measurements,
  pricingInputs,
  onPricingInputsChange,
  disabled = false,
}: PlanPricingBasisProps) {
  const update = (measurementId: string, field: PricingBasisInputField, raw: string) => {
    if (!raw.trim()) {
      onPricingInputsChange(setPricingBasisInput(pricingInputs, measurementId, field, undefined));
      return;
    }
    const value = Number(raw.replace(',', '.'));
    if (Number.isFinite(value)) onPricingInputsChange(setPricingBasisInput(pricingInputs, measurementId, field, value));
  };

  return <section aria-labelledby="plan-pricing-basis-title" className="space-y-4 rounded-xl border border-slate-700 bg-slate-950/45 p-3 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 id="plan-pricing-basis-title" className="text-sm font-semibold text-white">Base de préchiffrage</h3>
        <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-400">
          Renseignez vos pertes, conditionnements et rendements. Ces valeurs viennent de l’artisan et restent modifiables avant la proposition.
        </p>
      </div>
      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-200">Sans prix</span>
    </div>

    {!measurements.length && <p className="rounded-lg border border-dashed border-slate-700 p-4 text-sm text-slate-400">
      Sélectionnez au moins un métré validé pour préparer les quantités d’achat et les heures.
    </p>}

    <div className="space-y-3">
      {measurements.map((measurement) => {
        const values = pricingInputs[measurement.id] ?? {};
        const result = calculatePricingBasis(measurement.quantity, values);
        const issue = (field: PricingBasisInputField) => result.issues.find((item) => item.field === field);
        const fields: Array<{ field: PricingBasisInputField; label: string; suffix: string; placeholder: string }> = [
          { field: 'wastePercent', label: 'Pertes (%)', suffix: '%', placeholder: '0 admis' },
          { field: 'packSize', label: `Conditionnement (${measurement.unit})`, suffix: measurement.unit, placeholder: 'Facultatif' },
          { field: 'unitsPerHour', label: `Rendement (${measurement.unit}/h)`, suffix: `${measurement.unit}/h`, placeholder: 'Facultatif' },
        ];
        return <article key={measurement.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-sm font-medium text-slate-100">{measurement.label}</h4>
            <p className="font-mono text-sm tabular-nums text-cyan-200">{format(measurement.quantity)} {measurement.unit}</p>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {fields.map(({ field, label, suffix, placeholder }) => {
              const id = `pricing-${measurement.id}-${field}`;
              const fieldIssue = issue(field);
              return <div key={field} className="space-y-1.5">
                <Label htmlFor={id} className="text-xs text-slate-300">{label}</Label>
                <div className="relative">
                  <Input
                    id={id}
                    type="number"
                    inputMode="decimal"
                    min={field === 'wastePercent' ? 0 : 0.000001}
                    max={field === 'wastePercent' ? 100 : 1_000_000}
                    step="0.000001"
                    value={values[field] ?? ''}
                    onChange={(event) => update(measurement.id, field, event.target.value)}
                    placeholder={placeholder}
                    disabled={disabled}
                    aria-invalid={fieldIssue?.severity === 'error'}
                    aria-describedby={fieldIssue ? `${id}-issue` : undefined}
                    className="bg-slate-950 pr-14 text-white"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[10px] text-slate-500">{suffix}</span>
                </div>
                {fieldIssue && <p id={`${id}-issue`} className={fieldIssue.severity === 'error' ? 'text-xs text-rose-300' : 'text-xs text-amber-300'}>
                  {fieldIssue.message}
                </p>}
              </div>;
            })}
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-800 pt-3 text-xs sm:grid-cols-5">
            <div><dt className="text-slate-500">Avec pertes</dt><dd className="mt-1 font-mono tabular-nums text-slate-200">{result.quantityWithWaste === null ? 'À renseigner' : `${format(result.quantityWithWaste)} ${measurement.unit}`}</dd></div>
            <div><dt className="text-slate-500">À acheter</dt><dd className="mt-1 font-mono tabular-nums text-white">{result.purchaseQuantity === null ? 'À renseigner' : `${format(result.purchaseQuantity)} ${measurement.unit}`}</dd></div>
            <div><dt className="text-slate-500">Conditionnements</dt><dd className="mt-1 font-mono tabular-nums text-slate-200">{result.packCount === null ? '—' : format(result.packCount)}</dd></div>
            <div><dt className="text-slate-500">Temps estimé</dt><dd className="mt-1 font-mono tabular-nums text-white">{result.laborHours === null ? 'À renseigner' : `${format(result.laborHours)} h`}</dd></div>
            <div className="col-span-2 sm:col-span-1"><dt className="text-slate-500">Calcul</dt><dd className="mt-1 text-slate-300">Quantité mesurée, sans prix</dd></div>
          </dl>
        </article>;
      })}
    </div>
  </section>;
}

export default PlanPricingBasis;
