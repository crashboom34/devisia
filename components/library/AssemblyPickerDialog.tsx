'use client';

import Link from 'next/link';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { BookMarked } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrencyEUR, type EstimateItem } from '@/lib/pricing/engine';
import { assemblyEconomics, assemblyToLine, LibraryError, listAssemblies, type QuoteAssembly } from '@/lib/quote-assemblies';
import { folded, workspaceLink } from '@/lib/workspace';

interface Props {
  organizationId: string;
  categoryName: string;
  onInsert: (line: EstimateItem) => void;
}

/** Insert a snapshot of a library assembly into one category of a draft quote. */
export default function AssemblyPickerDialog({ organizationId, categoryName, onInsert }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [assemblies, setAssemblies] = useState<QuoteAssembly[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('1');

  const visible = useMemo(() => {
    const needle = folded(query);
    return (assemblies ?? []).filter((item) => !needle || folded(`${item.name} ${item.description}`).includes(needle));
  }, [assemblies, query]);
  const selected = assemblies?.find((item) => item.id === selectedId) ?? null;
  const parsedQuantity = Number(quantity.replace(',', '.'));
  const validQuantity = Number.isFinite(parsedQuantity) && parsedQuantity > 0;

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setAssemblies(await listAssemblies(organizationId));
    } catch (caught) {
      setAssemblies([]);
      setError(caught instanceof LibraryError ? caught.message : 'La bibliothèque n’a pas pu être chargée.');
    } finally {
      setLoading(false);
    }
  }

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) return;
    setQuery('');
    setSelectedId(null);
    setQuantity('1');
    void load();
  }

  function insert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !validQuantity) return;
    onInsert(assemblyToLine(selected, parsedQuantity));
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="w-full min-h-11 border-dashed border-cyan-600/50 text-cyan-300">
          <BookMarked className="h-4 w-4 mr-2" aria-hidden="true" />Ajouter un ouvrage dans {categoryName}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Ajouter un ouvrage</DialogTitle>
          <DialogDescription>La ligne copie l’ouvrage tel qu’il est aujourd’hui. Le modifier plus tard ne changera pas ce devis.</DialogDescription>
        </DialogHeader>
        <form onSubmit={insert} className="space-y-4" aria-busy={loading}>
          <div className="space-y-2">
            <Label htmlFor={`${id}-search`}>Rechercher</Label>
            <Input id={`${id}-search`} type="search" value={query} onChange={(event) => setQuery(event.target.value)}
              maxLength={80} placeholder="Nom ou description" className="min-h-11 text-base" />
          </div>
          {loading && <p role="status" className="text-sm text-slate-400">Chargement de la bibliothèque…</p>}
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          {!loading && !error && assemblies?.length === 0 && (
            <p className="text-sm text-slate-400">Votre bibliothèque est vide. Enregistrez une ligne de devis comme ouvrage ou <Link className="underline" href={workspaceLink('/dashboard/bibliotheque', organizationId)}>créez-en un</Link>.</p>
          )}
          {!loading && visible.length > 0 && (
            <fieldset>
              <legend className="sr-only">Ouvrages</legend>
              <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {visible.map((item) => {
                  const complete = assemblyEconomics(item).complete;
                  return (
                    <li key={item.id}>
                      <label className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${selectedId === item.id ? 'border-cyan-500 bg-cyan-500/10' : 'border-slate-700/60'}`}>
                        <input type="radio" name={`${id}-assembly`} value={item.id} checked={selectedId === item.id}
                          onChange={() => setSelectedId(item.id)} className="mt-1 h-4 w-4 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words font-semibold">{item.name}</span>
                          {item.description && <span className="block break-words text-xs text-slate-400">{item.description}</span>}
                          <span className="mt-1 block text-xs text-slate-300">{formatCurrencyEUR(item.unit_price_ht)} HT / {item.unit} · TVA {item.tva_percent.toLocaleString('fr-FR')} %</span>
                          {!complete && <span className="mt-1 block text-xs text-amber-300">Coûts incomplets : la ligne sera insérée sans coût interne.</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
          {!loading && assemblies && assemblies.length > 0 && visible.length === 0 && (
            <p className="text-sm text-slate-400">Aucun ouvrage ne correspond à cette recherche.</p>
          )}
          <div className="space-y-2">
            <Label htmlFor={`${id}-quantity`}>Quantité{selected ? ` (${selected.unit})` : ''}</Label>
            <Input id={`${id}-quantity`} type="number" inputMode="decimal" min="0.01" step="0.01" value={quantity}
              onChange={(event) => setQuantity(event.target.value)} className="min-h-11 text-base" aria-invalid={!validQuantity} />
            {selected && validQuantity && (
              <p className="text-sm text-slate-300">Montant de la ligne : {formatCurrencyEUR(assemblyToLine(selected, parsedQuantity, 'preview').amount_ht)} HT</p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary" className="min-h-11" disabled={!selected || !validQuantity}>Insérer dans {categoryName}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
