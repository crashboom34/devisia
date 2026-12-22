'use client';

import { useId, useState, type FormEvent } from 'react';
import { BookmarkPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { formatCurrencyEUR, type EstimateItem } from '@/lib/pricing/engine';
import { lineToAssemblyDraft, type QuoteAssemblyDraft } from '@/lib/quote-assemblies';
import AssemblyEditorDialog from './AssemblyEditorDialog';

interface Props {
  organizationId: string;
  categoryName: string;
  items: EstimateItem[];
}

/** Pick one line of a category, then prefill a new library assembly from it. The quote is not changed. */
export default function SaveLineAsAssemblyDialog({ organizationId, categoryName, items }: Props) {
  const id = useId();
  const candidates = items.map((item, index) => ({ item, index })).filter(({ item }) => item.poste.trim());
  const [choosing, setChoosing] = useState(false);
  const [lineIndex, setLineIndex] = useState('');
  const [editing, setEditing] = useState(false);
  const [initial, setInitial] = useState<Partial<QuoteAssemblyDraft>>();
  const [laborHint, setLaborHint] = useState<number | null>(null);

  function changeChoosing(next: boolean) {
    if (next) setLineIndex(candidates[0] ? String(candidates[0].index) : '');
    setChoosing(next);
  }

  function proceed(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const item = items[Number(lineIndex)];
    if (!item) return;
    const { laborCostPerUnitHint, ...draft } = lineToAssemblyDraft(item);
    setInitial(draft);
    setLaborHint(laborCostPerUnitHint);
    setChoosing(false);
    setEditing(true);
  }

  if (candidates.length === 0) return null;
  return (
    <>
      <Dialog open={choosing} onOpenChange={changeChoosing}>
        <DialogTrigger asChild>
          <Button type="button" variant="ghost" className="w-full min-h-11 text-slate-300">
            <BookmarkPlus className="h-4 w-4 mr-2" aria-hidden="true" />Enregistrer une ligne comme ouvrage
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl">
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>Enregistrer comme ouvrage</DialogTitle>
            <DialogDescription>La ligne reste inchangée dans le devis. Vous vérifierez l’ouvrage avant de l’ajouter.</DialogDescription>
          </DialogHeader>
          <form onSubmit={proceed} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor={`${id}-line`}>Ligne de « {categoryName} »</Label>
              <select id={`${id}-line`} value={lineIndex} onChange={(event) => setLineIndex(event.target.value)}
                className="h-11 w-full rounded-md border border-input bg-background px-3 text-base">
                {candidates.map(({ item, index }) => (
                  <option key={item.cost_line_key ?? index} value={index}>
                    {item.poste.trim().slice(0, 60)} — {formatCurrencyEUR(item.unit_price_ht)} / {item.unit}
                  </option>
                ))}
              </select>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setChoosing(false)}>Annuler</Button>
              <Button type="submit" variant="primary" className="min-h-11" disabled={lineIndex === ''}>Continuer</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AssemblyEditorDialog organizationId={organizationId} open={editing} onOpenChange={setEditing}
        initial={initial} laborHint={laborHint} onSaved={() => undefined} />
    </>
  );
}
