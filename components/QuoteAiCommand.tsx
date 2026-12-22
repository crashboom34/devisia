'use client';

// "Modifier avec l'IA" (V2.1): command, preview and confirmation. Nothing is
// saved here: the confirmed proposal is placed in the manual editor and saved by
// its revision-guarded update. Specification: docs/ai/COMMANDE-IA-DEVIS-V21.md
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Loader2, Mic, Sparkles } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import VoiceRecorder from '@/components/VoiceRecorder';
import { supabase } from '@/lib/supabase';
import { recalculateManualEstimate } from '@/lib/manual-estimate';
import { calculateLineAmounts, formatCurrencyEUR, type EstimateCategory } from '@/lib/pricing/engine';
import { quoteMarginSummary, type QuoteMarginSummary } from '@/lib/quote-margin';
import {
  applyQuoteOperations,
  completeOperation,
  pendingFields,
  QUOTE_COMMAND_MAX_CHARS,
  QUOTE_COMMAND_VAT_RATES,
  QuoteCommandError,
  type AppliedQuoteCommand,
  type CommandCategory,
  type LineSnapshot,
  type ParsedQuoteCommand,
  type QuoteChange,
  type QuoteOperation,
} from '@/supabase/functions/_shared/quote-command';

const EXAMPLES = [
  'Ajoute 25 m² de peinture à 32 € HT, retire la fourniture du carrelage, augmente la pose de 8 % et applique 5 % de remise',
  'Passe la pose du carrelage à 30 m²',
  'Baisse de 10 % tous les postes de plomberie',
];

export interface QuoteAiCommandEstimate {
  id: string;
  revision: number;
  categories: EstimateCategory[];
  discount_percent?: number;
  /** Fixed TTC discount, kept only while no percentage applies. */
  discount_amount?: number;
}

interface Props {
  estimate: QuoteAiCommandEstimate;
  /** Commercial right to internal costs (`cost_engine_basic`), as for the margin panel. */
  showMargin: boolean;
  onApply: (result: { categories: EstimateCategory[]; discountPercent: number }) => void;
  className?: string;
}

interface Proposal extends ParsedQuoteCommand {
  revision: number;
}

type PendingValues = Record<number, { unitPriceHt?: string; tvaPercent?: string }>;

function lineLabel(snapshot?: LineSnapshot): string {
  if (!snapshot) return '';
  const { amount_ht: amountHt } = calculateLineAmounts(snapshot);
  return `${snapshot.quantity.toLocaleString('fr-FR')} ${snapshot.unit} × ${formatCurrencyEUR(snapshot.unit_price_ht)} · TVA ${snapshot.tva_percent} % = ${formatCurrencyEUR(amountHt)} HT`;
}

function changeTitle(change: QuoteChange): string {
  switch (change.type) {
    case 'add_line': return `Ajout · ${change.after?.poste} (${change.category})`;
    case 'remove_line': return `Retrait · ${change.before?.poste}`;
    case 'update_line': return `Modification · ${change.after?.poste}`;
    case 'adjust_price': return `Prix ajusté · ${change.after?.poste}`;
    case 'move_line': return `Déplacement · ${change.after?.poste} vers ${change.after?.category}`;
    case 'set_discount': return `Remise globale · ${change.discountBefore ?? 0} % → ${change.discountAfter} %`;
    case 'category_added': return `Nouvelle catégorie · ${change.category}`;
    case 'category_removed': return `Catégorie vide retirée · ${change.category}`;
  }
}

/** Names a line reference (L2.3) after the quote it was proposed for. */
function lineName(categories: EstimateCategory[], ref: string): string {
  const match = /^L(\d+)\.(\d+)$/.exec(ref);
  const item = match ? categories[Number(match[1]) - 1]?.items[Number(match[2]) - 1] : undefined;
  return item ? `« ${item.poste} »` : ref;
}

function categoryName(categories: EstimateCategory[], target: { ref: string } | { newName: string }): string {
  if ('newName' in target) return `« ${target.newName} » (nouvelle catégorie)`;
  const match = /^C(\d+)$/.exec(target.ref);
  const category = match ? categories[Number(match[1]) - 1] : undefined;
  return category ? `« ${category.name} »` : target.ref;
}

function operationLabel(operation: QuoteOperation, categories: EstimateCategory[]): string {
  const name = (ref: string) => lineName(categories, ref);
  switch (operation.type) {
    case 'add_line': return `Ajouter « ${operation.poste} » (${operation.quantity} ${operation.unit}) dans ${categoryName(categories, operation.category)}`;
    case 'remove_line': return `Retirer ${name(operation.line)}`;
    case 'update_line': return `Modifier ${name(operation.line)}`;
    case 'adjust_price': return `${operation.percent > 0 ? 'Augmenter' : 'Baisser'} de ${Math.abs(operation.percent)} % le prix de ${operation.lines.map(name).join(', ')}`;
    case 'move_line': return `Déplacer ${name(operation.line)} vers ${categoryName(categories, operation.category)}`;
    case 'set_discount': return `Remise globale de ${operation.percent} %`;
  }
}

function parseDecimal(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

/** Same rule as the margin panel: after discount, and never a partial figure. */
function marginLabel(summary: QuoteMarginSummary): string {
  if (summary.status === 'empty') return '—';
  if (summary.margin === null) return 'Non calculable';
  const rate = summary.markRate === null ? '' : ` (${(summary.markRate * 100).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %)`;
  return `${formatCurrencyEUR(summary.margin)}${rate}`;
}

export default function QuoteAiCommand({ estimate, showMargin, onApply, className }: Props) {
  const [open, setOpen] = useState(false);
  const [command, setCommand] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [values, setValues] = useState<PendingValues>({});
  const [dictating, setDictating] = useState(false);
  const inFlight = useRef(false);
  const discount = estimate.discount_percent ?? 0;

  function reset() {
    setProposal(null);
    setSelected(new Set());
    setValues({});
    setError(null);
  }

  function changeOpen(next: boolean) {
    if (inFlight.current) return;
    if (!next) {
      reset();
      setCommand('');
      setDictating(false);
    }
    setOpen(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = command.trim();
    if (inFlight.current || text.length < 3) return;
    inFlight.current = true;
    setPending(true);
    reset();
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!session || !supabaseUrl) throw new Error('Reconnectez-vous pour utiliser la modification par IA.');
      let response: Response;
      try {
        response = await fetch(`${supabaseUrl}/functions/v1/edit-estimate-command`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ estimateId: estimate.id, revision: estimate.revision, command: text, requestId: crypto.randomUUID() }),
        });
      } catch {
        throw new Error('Connexion au service IA impossible. Votre devis n’a pas été modifié.');
      }
      const body = await response.json().catch(() => ({})) as Record<string, unknown>;
      if (!response.ok || body.success !== true) {
        const reference = typeof body.correlationId === 'string' ? ` Référence : ${body.correlationId}.` : '';
        throw new Error(`${typeof body.error === 'string' ? body.error : 'La proposition n’a pas pu être obtenue.'}${reference}`);
      }
      if (body.revision !== estimate.revision || !Array.isArray(body.operations)) {
        throw new Error('Ce devis a changé depuis son affichage. Rechargez la page.');
      }
      const next = body as unknown as Proposal;
      setProposal(next);
      setSelected(new Set(next.operations.map((_, index) => index)));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'La proposition n’a pas pu être obtenue.');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const preview = useMemo(() => {
    if (!proposal) return null;
    const missing: number[] = [];
    // References designate positions in the revision the proposal was made for.
    if (proposal.revision !== estimate.revision) {
      return { applied: null, missing, invalid: 'Ce devis a changé depuis la proposition. Relancez la commande.' };
    }
    let invalid: string | null = null;
    const operations: QuoteOperation[] = [];
    proposal.operations.forEach((operation, index) => {
      if (!selected.has(index)) return;
      let current = operation;
      const entry = values[index] ?? {};
      try {
        current = completeOperation(current, {
          unitPriceHt: parseDecimal(entry.unitPriceHt),
          tvaPercent: parseDecimal(entry.tvaPercent),
        });
      } catch (caught) {
        invalid = caught instanceof Error ? caught.message : 'Valeur invalide.';
      }
      if (pendingFields(current).length) missing.push(index);
      operations.push(current);
    });
    if (invalid || missing.length || !operations.length) return { applied: null, missing, invalid };
    try {
      const applied: AppliedQuoteCommand = applyQuoteOperations(
        estimate.categories as CommandCategory[], discount, operations, { newKey: () => `new-${crypto.randomUUID()}` },
      );
      const fixedDiscount = estimate.discount_amount ?? 0;
      const before = recalculateManualEstimate({ categories: estimate.categories, discount_percent: discount, discount_amount: fixedDiscount }, estimate.categories);
      const keepFixed = discount === 0 && applied.discountPercent === 0;
      const after = recalculateManualEstimate(
        { categories: applied.categories as EstimateCategory[], discount_percent: applied.discountPercent, discount_amount: keepFixed ? fixedDiscount : 0 },
        applied.categories as EstimateCategory[],
      );
      return {
        applied, missing, invalid, before, after,
        marginBefore: quoteMarginSummary(before), marginAfter: quoteMarginSummary(after),
      };
    } catch (caught) {
      return { applied: null, missing, invalid: caught instanceof QuoteCommandError ? caught.message : 'Proposition inapplicable.' };
    }
  }, [proposal, selected, values, estimate.categories, estimate.discount_amount, estimate.revision, discount]);

  function toggle(index: number, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(index); else next.delete(index);
      return next;
    });
  }

  function confirm() {
    if (!preview?.applied || !('after' in preview) || !preview.after) return;
    onApply({ categories: preview.after.categories, discountPercent: preview.applied.discountPercent });
    changeOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className={className}>
          <Sparkles className="h-4 w-4 mr-2" aria-hidden="true" />Modifier avec l’IA
        </Button>
      </DialogTrigger>
      <DialogContent onInteractOutside={(event) => { if (command.trim() || proposal) event.preventDefault(); }} className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Modifier avec l’IA</DialogTitle>
          <DialogDescription>
            Écrivez ou dictez vos modifications. Vous relisez la proposition avant de la placer dans le brouillon ; rien n’est enregistré sans votre confirmation.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-3">
          <Textarea value={command} onChange={(event) => setCommand(event.target.value.slice(0, QUOTE_COMMAND_MAX_CHARS))}
            rows={3} maxLength={QUOTE_COMMAND_MAX_CHARS} aria-label="Commande de modification du devis"
            placeholder="Ex. Ajoute 25 m² de peinture à 32 € HT et applique 5 % de remise"
            className="w-full bg-brand-darkLight border-gray-700 text-white placeholder:text-gray-500" />
          <Button type="button" variant="outline" size="sm" aria-expanded={dictating} onClick={() => setDictating((current) => !current)} className="min-h-11">
            <Mic className="h-4 w-4 mr-2" aria-hidden="true" />{dictating ? 'Masquer la dictée' : 'Dicter la commande'}
          </Button>
          {dictating && (
            <VoiceRecorder value={command} onChange={(text) => setCommand(text.slice(0, QUOTE_COMMAND_MAX_CHARS))}
              placeholder="Dictez vos modifications, puis validez le texte." ariaLabel="Texte dicté de la commande" />
          )}
          <div className="flex flex-wrap gap-2" aria-label="Exemples de commandes">
            {EXAMPLES.map((example) => (
              <button key={example} type="button" onClick={() => setCommand(example)}
                className="min-h-11 rounded-full border border-gray-700 px-3 py-1 text-left text-xs text-gray-300 hover:border-cyan-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">
                {example}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-gray-500">{command.trim().length} / {QUOTE_COMMAND_MAX_CHARS}</span>
            <Button type="submit" disabled={pending || command.trim().length < 3} className="min-h-11">
              {pending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4 mr-2" aria-hidden="true" />}
              {pending ? 'Analyse…' : 'Proposer les modifications'}
            </Button>
          </div>
        </form>

        <div aria-live="polite" className="space-y-3">
          {error && <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
          {proposal && (
            <section className="space-y-3" aria-label="Proposition de l’IA">
              {proposal.summary && <p className="text-sm text-gray-200">{proposal.summary}</p>}
              {proposal.clarifications.length > 0 && (
                <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>
                  <p className="font-medium">À préciser :</p>
                  <ul className="list-disc pl-5">{proposal.clarifications.map((entry) => <li key={entry}>{entry}</li>)}</ul>
                </AlertDescription></Alert>
              )}
              {proposal.rejected.length > 0 && (
                <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertDescription>
                  {proposal.rejected.length} opération(s) écartée(s) par le contrôle :
                  {' '}{proposal.rejected.map((entry) => entry.reason).join(' ; ')}.
                </AlertDescription></Alert>
              )}
              {proposal.operations.length === 0 && <p className="text-sm text-gray-400">Aucune opération applicable. Reformulez la demande.</p>}
              <ul className="space-y-2">
                {proposal.operations.map((operation, index) => {
                  const fields = pendingFields(operation);
                  const id = `quote-ai-operation-${index}`;
                  return (
                    <li key={id} className="rounded-lg border border-gray-800 p-3">
                      <div className="flex items-start gap-3">
                        <Checkbox id={id} checked={selected.has(index)} onCheckedChange={(checked) => toggle(index, checked === true)} className="mt-1" />
                        <Label htmlFor={id} className="flex-1 text-sm leading-5 text-white">
                          {operationLabel(operation, estimate.categories)}
                          {operation.reason && <span className="block text-xs font-normal text-gray-400">{operation.reason}</span>}
                        </Label>
                      </div>
                      {fields.length > 0 && selected.has(index) && (
                        <div className="mt-2 grid grid-cols-2 gap-2 pl-7">
                          {fields.includes('unitPriceHt') && (
                            <div><Label htmlFor={`${id}-price`} className="text-xs text-amber-300">Prix unitaire HT à compléter (€)</Label>
                              <Input id={`${id}-price`} inputMode="decimal" value={values[index]?.unitPriceHt ?? ''}
                                onChange={(event) => setValues((current) => ({ ...current, [index]: { ...current[index], unitPriceHt: event.target.value } }))} /></div>
                          )}
                          {fields.includes('tvaPercent') && (
                            <div><Label htmlFor={`${id}-vat`} className="text-xs text-amber-300">TVA à compléter (%)</Label>
                              <select id={`${id}-vat`} value={values[index]?.tvaPercent ?? ''}
                                onChange={(event) => setValues((current) => ({ ...current, [index]: { ...current[index], tvaPercent: event.target.value } }))}
                                className="h-11 w-full rounded-md border border-gray-700 bg-brand-dark px-2 text-sm text-white">
                                <option value="">Choisir</option>
                                {QUOTE_COMMAND_VAT_RATES.map((rate) => <option key={rate} value={String(rate)}>{rate} %</option>)}
                              </select></div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              {preview?.invalid && <p className="text-sm text-red-300">{preview.invalid}</p>}
              {preview?.missing.length ? <p className="text-sm text-amber-300">Complétez les valeurs signalées pour voir l’aperçu.</p> : null}
              {preview?.applied && 'after' in preview && preview.after && preview.before && (
                <div className="space-y-3 rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-3">
                  <h3 className="text-sm font-semibold text-white">Aperçu avant / après</h3>
                  <ul className="space-y-2 text-xs">
                    {preview.applied.changes.map((change, index) => (
                      <li key={`${change.type}-${index}`} className="text-gray-300">
                        <p className="font-medium text-white">{changeTitle(change)}</p>
                        {change.before && <p className="text-gray-500 line-through">{lineLabel(change.before)}</p>}
                        {change.after && <p>{lineLabel(change.after)}</p>}
                        {change.internalCostsToReview && <p className="text-amber-300">Coûts internes de cette ligne recalculés selon la quantité, à revoir.</p>}
                      </li>
                    ))}
                  </ul>
                  <table className="w-full text-xs">
                    <thead><tr className="text-gray-400"><th className="text-left font-normal"><span className="sr-only">Montant</span></th><th className="text-right font-normal">Avant</th><th className="text-right font-normal">Après</th></tr></thead>
                    <tbody className="text-gray-200">
                      <tr><td>Total HT</td><td className="text-right">{formatCurrencyEUR(preview.before.total_ht)}</td><td className="text-right">{formatCurrencyEUR(preview.after.total_ht)}</td></tr>
                      <tr><td>TVA</td><td className="text-right">{formatCurrencyEUR(preview.before.total_tva)}</td><td className="text-right">{formatCurrencyEUR(preview.after.total_tva)}</td></tr>
                      <tr><td>Remise</td><td className="text-right">{formatCurrencyEUR(preview.before.discount_amount)}</td><td className="text-right">{formatCurrencyEUR(preview.after.discount_amount)}</td></tr>
                      <tr className="font-semibold text-white"><td>Total TTC</td><td className="text-right">{formatCurrencyEUR(preview.before.total_ttc - preview.before.discount_amount)}</td><td className="text-right">{formatCurrencyEUR(preview.after.total_ttc - preview.after.discount_amount)}</td></tr>
                      {showMargin && (
                        <tr><td>Marge prévisionnelle HT</td>
                          <td className="text-right">{marginLabel(preview.marginBefore)}</td>
                          <td className="text-right">{marginLabel(preview.marginAfter)}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => changeOpen(false)} className="min-h-11">Annuler</Button>
          <Button type="button" onClick={confirm} disabled={!preview?.applied} className="min-h-11">
            Appliquer au brouillon
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
