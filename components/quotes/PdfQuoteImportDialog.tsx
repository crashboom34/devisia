'use client';

import { useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrencyEUR, roundCents } from '@/lib/pricing/engine';
import {
  analyzeQuoteRows, buildImportPayload, createImportedQuote, groupPdfRows, importLineCheck, PdfImportError, reconcileImportTotal, VAT_RATES,
  type ImportCategory, type ImportLine, type ImportSource,
} from '@/lib/quote-pdf-import';

interface Props {
  projectId: string;
  onImported: (estimateId: string) => void;
}

type Stage = 'choose' | 'reading' | 'review' | 'saving';
type NumericField = 'quantity' | 'unitPriceHt';

const formatNumber = (value: number) => (Number.isFinite(value) ? String(value).replace('.', ',') : '');
const parseNumber = (value: string) => {
  const normalized = value.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  return normalized === '' ? Number.NaN : Number(normalized);
};
const vatLabel = (rate: number) => `${rate.toLocaleString('fr-FR')} %`;

/** Reprendre un ancien devis PDF : lecture locale, relecture ligne par ligne, création d'un brouillon. */
export default function PdfQuoteImportDialog({ projectId, onImported }: Props) {
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage>('choose');
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<ImportCategory[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [source, setSource] = useState<ImportSource | null>(null);
  const [discountDetected, setDiscountDetected] = useState(false);
  const [title, setTitle] = useState('');
  const [defaultVat, setDefaultVat] = useState<number | null>(null);
  const [importId, setImportId] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const payload = useMemo(() => buildImportPayload(categories, defaultVat), [categories, defaultVat]);
  const lines = categories.flatMap((category) => category.lines);
  const included = lines.filter((line) => line.included);
  const toCheck = included.filter((line) => ['deduite', 'ecart'].includes(importLineCheck(line))).length;
  const needsDefaultVat = included.some((line) => line.vatPercent === null);
  const reconciliation = reconcileImportTotal(payload.totals.ht, source?.documentTotalHt ?? null);
  const titleError = title.trim() === '' ? 'Le titre est obligatoire.' : title.trim().length > 160 ? 'Le titre dépasse 160 caractères.' : null;

  function reset() {
    setStage('choose');
    setError(null);
    setCategories([]);
    setDrafts({});
    setSource(null);
    setDiscountDetected(false);
    setTitle('');
    setDefaultVat(null);
    setImportId('');
    setSubmitted(false);
    if (fileInput.current) fileInput.current.value = '';
  }

  function changeOpen(next: boolean) {
    if (stage === 'saving') return;
    setOpen(next);
    if (next) reset();
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setStage('reading');
    setError(null);
    try {
      const { readQuotePdf } = await import('@/lib/quote-pdf-text');
      const extracted = await readQuotePdf(file);
      const analysis = analyzeQuoteRows(groupPdfRows(extracted.items));
      if (analysis.categories.length === 0) throw new PdfImportError('Aucune ligne chiffrée n’a été reconnue dans ce PDF.');
      const nextDrafts: Record<string, string> = {};
      for (const line of analysis.categories.flatMap((category) => category.lines)) {
        nextDrafts[`${line.key}:quantity`] = formatNumber(line.quantity);
        nextDrafts[`${line.key}:unitPriceHt`] = formatNumber(line.unitPriceHt);
      }
      setCategories(analysis.categories);
      setDrafts(nextDrafts);
      setSource({ fileName: file.name.slice(0, 200), pageCount: extracted.pageCount, sha256: extracted.sha256, documentTotalHt: analysis.documentTotalHt });
      setDiscountDetected(analysis.discountDetected);
      setDefaultVat(analysis.vatRates.length === 1 ? analysis.vatRates[0] : null);
      setTitle(`Reprise – ${file.name.replace(/\.pdf$/i, '')}`.slice(0, 160));
      setImportId(crypto.randomUUID());
      setStage('review');
    } catch (caught) {
      setError(caught instanceof PdfImportError ? caught.message : 'Ce PDF n’a pas pu être lu.');
      setStage('choose');
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  function updateLine(key: string, patch: Partial<ImportLine>) {
    setCategories((current) => current.map((category) => ({
      ...category,
      lines: category.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    })));
  }

  function updateNumber(key: string, field: NumericField, value: string) {
    setDrafts((current) => ({ ...current, [`${key}:${field}`]: value }));
    updateLine(key, { [field]: parseNumber(value), edited: true } as Partial<ImportLine>);
  }

  async function submit() {
    setSubmitted(true);
    if (!source || titleError || payload.errors.length > 0) return;
    setStage('saving');
    setError(null);
    try {
      const estimateId = await createImportedQuote({ projectId, importId, title: title.trim(), categories: payload.categories, source });
      setStage('review');
      setOpen(false);
      onImported(estimateId);
    } catch (caught) {
      setError(caught instanceof PdfImportError ? caught.message : 'L’import n’a pas pu être enregistré.');
      setStage('review');
    }
  }

  const reviewing = stage === 'review' || stage === 'saving';

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="min-h-11 border-cyan-600/50 text-cyan-200">
          <FileUp className="mr-2 h-4 w-4" aria-hidden="true" />Importer un devis PDF
        </Button>
      </DialogTrigger>
      <DialogContent onInteractOutside={(event) => { if (reviewing) event.preventDefault(); }} className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto rounded-xl p-4 sm:p-6">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Importer un ancien devis PDF</DialogTitle>
          <DialogDescription>
            Le texte du PDF est lu sur cet appareil : le fichier n’est pas envoyé. Relisez chaque ligne avant de créer le devis brouillon.
          </DialogDescription>
        </DialogHeader>

        {!reviewing && (
          <div className="space-y-3" aria-busy={stage === 'reading'}>
            <Label htmlFor={`${id}-file`}>Fichier PDF</Label>
            <Input id={`${id}-file`} ref={fileInput} type="file" accept="application/pdf,.pdf" onChange={chooseFile}
              disabled={stage === 'reading'} className="min-h-11 text-base" />
            <p className="text-sm text-slate-400">PDF de 20 pages et 10 Mo au plus. Les devis scannés ne sont pas pris en charge.</p>
            {stage === 'reading' && <p role="status" className="text-sm text-slate-300">Lecture du PDF…</p>}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          </div>
        )}

        {reviewing && source && (
          <div className="space-y-4">
            <p role="status" className="text-sm text-slate-300">
              {lines.length} ligne{lines.length > 1 ? 's' : ''} reconnue{lines.length > 1 ? 's' : ''} dans {categories.length} lot{categories.length > 1 ? 's' : ''} de « {source.fileName} »
              {toCheck > 0 ? ` · ${toCheck} à vérifier` : ''}.
            </p>
            {discountDetected && (
              <p className="flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                Une remise figure sur le PDF. Elle n’est pas reprise : ajoutez-la dans le devis après sa création.
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
              <div className="space-y-1">
                <Label htmlFor={`${id}-title`}>Titre du devis</Label>
                <Input id={`${id}-title`} value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)}
                  className="min-h-11 text-base" aria-invalid={submitted && titleError !== null} />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${id}-vat`}>TVA par défaut</Label>
                <select id={`${id}-vat`} value={defaultVat ?? ''} onChange={(event) => setDefaultVat(event.target.value === '' ? null : Number(event.target.value))}
                  className="h-11 min-h-11 w-full rounded-md border border-slate-700 bg-slate-900 px-3 text-base text-white"
                  aria-invalid={submitted && needsDefaultVat && defaultVat === null}>
                  <option value="">Choisir</option>
                  {VAT_RATES.map((rate) => <option key={rate} value={rate}>{vatLabel(rate)}</option>)}
                </select>
              </div>
            </div>

            {categories.map((category, categoryIndex) => (
              <section key={category.key} aria-labelledby={`${id}-${category.key}`} className="space-y-2 rounded-lg border border-slate-700/60 p-3">
                <h3 id={`${id}-${category.key}`} className="sr-only">Lot {categoryIndex + 1}</h3>
                <Label htmlFor={`${id}-${category.key}-name`} className="text-xs text-slate-400">Lot {categoryIndex + 1}</Label>
                <Input id={`${id}-${category.key}-name`} value={category.name} maxLength={160}
                  onChange={(event) => setCategories((current) => current.map((item) => (item.key === category.key ? { ...item, name: event.target.value } : item)))}
                  className="min-h-11 text-base font-semibold" />
                <ol className="space-y-2">
                  {category.lines.map((line, lineIndex) => {
                    const label = `lot ${categoryIndex + 1}, ligne ${lineIndex + 1}`;
                    const prefix = `${id}-${line.key}`;
                    return (
                      <li key={line.key} className={`space-y-2 rounded-md border p-2 ${line.included ? 'border-slate-700/60' : 'border-dashed border-slate-800 opacity-60'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <label className="flex min-h-11 items-center gap-2 text-sm">
                            <input type="checkbox" checked={line.included} className="h-5 w-5"
                              onChange={(event) => updateLine(line.key, { included: event.target.checked })} />
                            Importer la ligne {lineIndex + 1}
                          </label>
                          <span className="pt-3 text-xs text-slate-500">Page {line.page}</span>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`${prefix}-poste`} className="sr-only">Désignation, {label}</Label>
                          <Input id={`${prefix}-poste`} value={line.poste} maxLength={300} disabled={!line.included}
                            onChange={(event) => updateLine(line.key, { poste: event.target.value })} className="min-h-11 text-base" />
                          {line.description && <p className="break-words text-xs text-slate-400">{line.description}</p>}
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div className="space-y-1">
                            <Label htmlFor={`${prefix}-quantity`} className="text-xs text-slate-400">Quantité</Label>
                            <Input id={`${prefix}-quantity`} inputMode="decimal" value={drafts[`${line.key}:quantity`] ?? ''} disabled={!line.included}
                              aria-label={`Quantité, ${label}`}
                              onChange={(event) => updateNumber(line.key, 'quantity', event.target.value)} className="min-h-11 text-base" />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`${prefix}-unit`} className="text-xs text-slate-400">Unité</Label>
                            <Input id={`${prefix}-unit`} value={line.unit} maxLength={20} disabled={!line.included}
                              aria-label={`Unité, ${label}`}
                              onChange={(event) => updateLine(line.key, { unit: event.target.value })} className="min-h-11 text-base" />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`${prefix}-price`} className="text-xs text-slate-400">PU HT</Label>
                            <Input id={`${prefix}-price`} inputMode="decimal" value={drafts[`${line.key}:unitPriceHt`] ?? ''} disabled={!line.included}
                              aria-label={`Prix unitaire HT, ${label}`}
                              onChange={(event) => updateNumber(line.key, 'unitPriceHt', event.target.value)} className="min-h-11 text-base" />
                          </div>
                        </div>
                        <LineStatus line={line} />
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}

            <div className="space-y-1 rounded-lg border border-slate-700/60 p-3 text-sm" aria-live="polite">
              <p className="text-white">Total recalculé : {formatCurrencyEUR(payload.totals.ht)} HT · {formatCurrencyEUR(payload.totals.ttc)} TTC</p>
              {reconciliation.status === 'concordant' && (
                <p className="flex items-center gap-2 text-emerald-300"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Concorde avec le total HT imprimé sur le PDF.</p>
              )}
              {reconciliation.status === 'ecart' && source.documentTotalHt !== null && (
                <p className="flex items-center gap-2 text-amber-300"><AlertTriangle className="h-4 w-4" aria-hidden="true" />
                  Écart de {formatCurrencyEUR(reconciliation.difference)} avec le total HT imprimé ({formatCurrencyEUR(source.documentTotalHt)}). Vérifiez les lignes exclues ou manquantes.
                </p>
              )}
              {reconciliation.status === 'absent' && <p className="text-slate-400">Aucun total HT n’a été repéré sur le PDF pour le contrôle.</p>}
            </div>

            {submitted && (titleError || payload.errors.length > 0) && (
              <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-red-300">
                {titleError && <li>{titleError}</li>}
                {payload.errors.slice(0, 8).map((message) => <li key={message}>{message}</li>)}
                {payload.errors.length > 8 && <li>{payload.errors.length - 8} autre(s) erreur(s).</li>}
              </ul>
            )}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          </div>
        )}

        <DialogFooter className="gap-2">
          {reviewing && (
            <Button type="button" variant="outline" className="min-h-11" onClick={reset} disabled={stage === 'saving'}>Choisir un autre PDF</Button>
          )}
          <Button type="button" variant="outline" className="min-h-11" onClick={() => changeOpen(false)} disabled={stage === 'saving'}>Annuler</Button>
          {reviewing && (
            <Button type="button" variant="primary" className="min-h-11" onClick={submit} disabled={stage === 'saving' || included.length === 0}>
              {stage === 'saving' ? 'Création…' : 'Créer le devis brouillon'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LineStatus({ line }: { line: ImportLine }) {
  const check = importLineCheck(line);
  if (check === 'modifiee') {
    const amount = line.quantity * line.unitPriceHt;
    return <p className="flex items-center gap-1 text-xs text-cyan-200"><Pencil className="h-3 w-3" aria-hidden="true" />Corrigée par vous{Number.isFinite(amount) ? ` : ${formatCurrencyEUR(roundCents(amount))}` : ''} · le PDF indique {formatCurrencyEUR(line.readTotalHt)}.</p>;
  }
  if (check === 'verifiee') {
    return <p className="flex items-center gap-1 text-xs text-emerald-300"><CheckCircle2 className="h-3 w-3" aria-hidden="true" />Contrôlée : quantité × prix = {formatCurrencyEUR(line.readTotalHt)}</p>;
  }
  if (check === 'deduite') {
    return <p className="flex items-center gap-1 text-xs text-amber-300"><AlertTriangle className="h-3 w-3" aria-hidden="true" />À vérifier : seul le montant {formatCurrencyEUR(line.readTotalHt)} est imprimé, quantité supposée à 1.</p>;
  }
  return <p className="flex items-center gap-1 text-xs text-amber-300"><AlertTriangle className="h-3 w-3" aria-hidden="true" />À vérifier : le PDF indique {formatCurrencyEUR(line.readTotalHt)}, quantité × prix ne donne pas ce total.</p>;
}
