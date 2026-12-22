'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrencyEUR } from '@/lib/pricing/engine';
import {
  assemblyEconomics, LibraryError, saveAssembly, VAT_RATES,
  type QuoteAssembly, type QuoteAssemblyDraft,
} from '@/lib/quote-assemblies';

interface Fields {
  name: string; description: string; unit: string; price: string; vat: string;
  material: string; minutes: string; hourly: string; source: string; observedOn: string;
}

function toFields(draft?: Partial<QuoteAssemblyDraft>): Fields {
  const text = (value: number | null | undefined) => value === null || value === undefined ? '' : String(value);
  return {
    name: draft?.name ?? '', description: draft?.description ?? '', unit: draft?.unit ?? 'u',
    price: text(draft?.unit_price_ht), vat: String(draft?.tva_percent ?? 20),
    material: text(draft?.material_cost), minutes: text(draft?.labor_minutes), hourly: text(draft?.hourly_cost),
    source: draft?.price_source ?? '', observedOn: draft?.price_observed_on ?? '',
  };
}

/** Empty means unknown. A typed value must be a finite, non-negative number. */
function amount(value: string): number | null | 'invalid' {
  const trimmed = value.trim().replace(',', '.');
  if (!trimmed) return null;
  const number = Number(trimmed);
  return Number.isFinite(number) && number >= 0 ? number : 'invalid';
}

function toDraft(fields: Fields): QuoteAssemblyDraft | string {
  const price = amount(fields.price);
  const material = amount(fields.material);
  const minutes = amount(fields.minutes);
  const hourly = amount(fields.hourly);
  if (!fields.name.trim()) return 'Donnez un nom à l’ouvrage.';
  if (!fields.unit.trim()) return 'Indiquez l’unité de vente.';
  if (price === null || price === 'invalid') return 'Indiquez un prix de vente HT positif ou nul.';
  if (material === 'invalid' || minutes === 'invalid' || hourly === 'invalid') return 'Les coûts doivent être des nombres positifs, ou rester vides s’ils sont inconnus.';
  const today = new Date().toISOString().slice(0, 10);
  if (fields.observedOn && fields.observedOn > today) return 'La date du prix ne peut pas être dans le futur.';
  return {
    name: fields.name.trim(), description: fields.description.trim(), unit: fields.unit.trim(),
    unit_price_ht: price, tva_percent: Number(fields.vat),
    material_cost: material, labor_minutes: minutes, hourly_cost: hourly,
    price_source: fields.source.trim() || null, price_observed_on: fields.observedOn || null,
  };
}

function percent(value: number | null) {
  return value === null ? '—' : `${(value * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
}

interface Props {
  organizationId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Editing an existing assembly, with its version for the optimistic check. */
  existing?: QuoteAssembly;
  /** Prefill for a new assembly, e.g. from a quote line. */
  initial?: Partial<QuoteAssemblyDraft>;
  /** Labour cost per unit read from the source line, shown as a hint only. */
  laborHint?: number | null;
  onSaved: (assembly: QuoteAssembly) => void;
}

export default function AssemblyEditorDialog({ organizationId, open, onOpenChange, existing, initial, laborHint, onSaved }: Props) {
  const id = useId();
  const inFlight = useRef(false);
  const [fields, setFields] = useState<Fields>(() => toFields(existing ?? initial));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);

  const source = existing ?? initial;
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setFields(toFields(source)); setError(null); }
  }

  const draft = toDraft(fields);
  const economics = typeof draft === 'string' ? null : assemblyEconomics(draft);
  const set = (key: keyof Fields) => (event: { target: { value: string } }) => setFields((current) => ({ ...current, [key]: event.target.value }));

  function changeOpen(next: boolean) {
    if (inFlight.current) return;
    onOpenChange(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    if (typeof draft === 'string') { setError(draft); return; }
    inFlight.current = true;
    setPending(true);
    setError(null);
    let saved: QuoteAssembly | null = null;
    try {
      saved = await saveAssembly(organizationId, draft, existing);
    } catch (caught) {
      setError(caught instanceof LibraryError ? caught.message : 'La bibliothèque n’a pas pu être mise à jour. Réessayez.');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
    if (!saved) return;
    toast.success(existing ? 'Ouvrage mis à jour.' : 'Ouvrage ajouté à la bibliothèque.');
    onSaved(saved);
    onOpenChange(false);
  }

  const field = 'min-h-11 text-base';
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent onInteractOutside={(event) => event.preventDefault()} className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{existing ? 'Modifier l’ouvrage' : 'Nouvel ouvrage'}</DialogTitle>
          <DialogDescription>Les coûts internes restent dans Devisia. Ils ne figurent jamais sur le devis client.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" aria-busy={pending} noValidate>
          <div className="space-y-2">
            <Label htmlFor={`${id}-name`}>Nom de l’ouvrage</Label>
            <Input id={`${id}-name`} value={fields.name} onChange={set('name')} maxLength={160} required disabled={pending} className={field} />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-description`}>Description technique</Label>
            <Input id={`${id}-description`} value={fields.description} onChange={set('description')} maxLength={2000} disabled={pending} className={field} />
          </div>
          <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Vente</legend>
            <div className="space-y-2">
              <Label htmlFor={`${id}-unit`}>Unité</Label>
              <Input id={`${id}-unit`} value={fields.unit} onChange={set('unit')} maxLength={20} required disabled={pending} className={field} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-price`}>Prix HT par unité (€)</Label>
              <Input id={`${id}-price`} type="number" inputMode="decimal" min="0" step="0.01" value={fields.price} onChange={set('price')} required disabled={pending} className={field} />
            </div>
            <div className="col-span-2 space-y-2 sm:col-span-1">
              <Label htmlFor={`${id}-vat`}>TVA</Label>
              <select id={`${id}-vat`} value={fields.vat} onChange={set('vat')} disabled={pending}
                className="h-11 w-full rounded-md border border-input bg-background px-3 text-base">
                {VAT_RATES.map((rate) => <option key={rate} value={rate}>{rate.toLocaleString('fr-FR')} %</option>)}
              </select>
            </div>
          </fieldset>
          <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <legend className="mb-1 text-sm font-semibold">Coûts internes par unité</legend>
            <p className="col-span-2 -mt-1 text-xs text-slate-400 sm:col-span-3">Laissez vide ce que vous ne connaissez pas : aucune marge ne sera affichée tant qu’un coût manque.</p>
            <div className="space-y-2">
              <Label htmlFor={`${id}-material`}>Matériaux (€)</Label>
              <Input id={`${id}-material`} type="number" inputMode="decimal" min="0" step="0.01" value={fields.material} onChange={set('material')} disabled={pending} className={field} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-minutes`}>Temps (minutes)</Label>
              <Input id={`${id}-minutes`} type="number" inputMode="decimal" min="0" step="1" value={fields.minutes} onChange={set('minutes')} disabled={pending} className={field} />
            </div>
            <div className="col-span-2 space-y-2 sm:col-span-1">
              <Label htmlFor={`${id}-hourly`}>Coût horaire (€/h)</Label>
              <Input id={`${id}-hourly`} type="number" inputMode="decimal" min="0" step="0.01" value={fields.hourly} onChange={set('hourly')} disabled={pending} className={field} />
            </div>
            {laborHint !== undefined && laborHint !== null && (
              <p className="col-span-2 text-xs text-slate-400 sm:col-span-3">La ligne d’origine portait {formatCurrencyEUR(laborHint)} de main-d’œuvre par unité. Décrivez-la en temps et en coût horaire.</p>
            )}
          </fieldset>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`${id}-source`}>Source du prix</Label>
              <Input id={`${id}-source`} value={fields.source} onChange={set('source')} maxLength={160} placeholder="Ex. facture fournisseur" disabled={pending} className={field} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-observed`}>Date du prix</Label>
              <Input id={`${id}-observed`} type="date" value={fields.observedOn} onChange={set('observedOn')} disabled={pending} className={field} />
            </div>
          </div>
          <dl aria-live="polite" className="grid grid-cols-2 gap-2 rounded-lg border border-slate-700/50 p-3 text-sm sm:grid-cols-4">
            {economics?.complete ? <>
              <div><dt className="text-slate-400">Coût</dt><dd>{formatCurrencyEUR(economics.costPerUnit ?? 0)}</dd></div>
              <div><dt className="text-slate-400">Marge</dt><dd className={(economics.marginPerUnit ?? 0) < 0 ? 'text-red-300' : ''}>{formatCurrencyEUR(economics.marginPerUnit ?? 0)}</dd></div>
              <div><dt className="text-slate-400">Taux de marque</dt><dd>{percent(economics.markRate)}</dd></div>
              <div><dt className="text-slate-400">Taux de marge</dt><dd>{percent(economics.marginRate)}</dd></div>
            </> : <p className="col-span-2 text-amber-300 sm:col-span-4">Coûts incomplets : la marge ne sera pas calculée.</p>}
          </dl>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={() => changeOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary" className="min-h-11" disabled={pending}>
              {pending ? 'Enregistrement…' : existing ? 'Enregistrer' : 'Ajouter à la bibliothèque'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
