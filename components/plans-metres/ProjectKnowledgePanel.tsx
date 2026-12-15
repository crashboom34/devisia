'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { currentKnowledgeFacts, knowledgeMethodLabels, type KnowledgeDraft, type KnowledgeFact } from '@/lib/plans-metres/project-knowledge';

interface Props {
  facts: KnowledgeFact[];
  disabled?: boolean;
  onSave: (draft: KnowledgeDraft, previousId?: string) => Promise<boolean>;
  onSource: (fact: KnowledgeFact) => void;
}

const editable = {
  project_surface: ['Surface totale des travaux', 'm²'],
  ceiling_height: ['Hauteur sous plafond générale', 'm'],
  levels: ['Nombre de niveaux', 'u'],
  room_count: ['Nombre de pièces', 'u'],
  window_count: ['Nombre de fenêtres', 'u'],
} as const;

export function ProjectKnowledgePanel({ facts, disabled, onSave, onSource }: Props) {
  const [kind, setKind] = useState<keyof typeof editable>('project_surface');
  const [value, setValue] = useState('');
  const [editing, setEditing] = useState<KnowledgeFact>();
  const current = currentKnowledgeFacts(facts);
  const counts = current.filter((fact) => fact.status === 'validated').length;
  const corrections = facts.length - current.length;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const raw = value.trim().replace(',', '.');
    const parsed = editing && typeof editing.value === 'string' ? value.trim() : Number(raw);
    if (!raw || typeof parsed === 'number' && (!Number.isFinite(parsed) || parsed < 0)) return;
    const [label, unit] = editable[kind];
    const written = await onSave({
      kind: editing?.kind ?? kind, label: editing?.label ?? label, value: parsed,
      unit: editing ? editing.unit ?? undefined : unit, method: 'artisan', status: 'validated',
    }, editing?.id);
    if (written) {
      setValue('');
      setEditing(undefined);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/30 p-4" aria-labelledby="knowledge-facts-heading">
      <div>
        <h2 id="knowledge-facts-heading" className="text-sm font-semibold text-white">Informations du chantier</h2>
        <p className="mt-1 text-xs text-slate-400">{counts} information(s) validée(s). L’affinage utilise les informations de portée projet lorsqu’elles concordent.</p>
      </div>
      {current.length > 0 && <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {current.map((fact) => (
          <li key={fact.id} data-testid="knowledge-fact" className="min-w-0 space-y-1 rounded border border-slate-800 p-2 text-xs">
            <p className="break-words font-medium text-slate-100">{fact.label} · {fact.value} {fact.unit === 'u' ? '' : fact.unit}</p>
            <p className="text-slate-400">{knowledgeMethodLabels[fact.method]} · {fact.status === 'validated' ? 'Validée' : fact.status === 'observed' ? 'À confirmer' : 'Écartée'} · v{fact.revision}</p>
            {fact.document_name && <button type="button" disabled={!fact.source_available} onClick={() => onSource(fact)}
              className="block break-words text-left text-cyan-200 underline disabled:text-slate-500">
              {fact.document_name} · p. {fact.source_page} · document v{fact.document_revision}
            </button>}
            {fact.status !== 'rejected' && fact.source_available && (
              <Button type="button" variant="ghost" size="xs" disabled={disabled}
                onClick={() => { setEditing(fact); setValue(String(fact.value)); }}>
                Corriger {fact.label}
              </Button>
            )}
          </li>
        ))}
      </ul>}
      {corrections > 0 && <details className="text-xs text-slate-400">
        <summary className="cursor-pointer">Historique des corrections</summary>
        <ul className="mt-1 space-y-1">{facts.filter((fact) => !current.some(({ id }) => id === fact.id)).map((fact) => (
          <li key={fact.id}>{fact.label} · {fact.value} {fact.unit} · v{fact.revision}</li>
        ))}</ul>
      </details>}
      <details open={editing ? true : undefined} className="text-xs text-slate-300">
        <summary className="cursor-pointer">{editing ? 'Corriger une information' : 'Renseigner une information globale'}</summary>
        <form onSubmit={submit} className="mt-2 flex flex-wrap items-end gap-2">
          {!editing && <label className="grid gap-1">
            Information globale
            <select className="rounded border border-slate-700 bg-slate-950 p-2" value={kind}
              onChange={(event) => setKind(event.target.value as keyof typeof editable)}>
              {Object.entries(editable).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>}
          <label className="grid gap-1">
            {editing ? 'Nouvelle valeur · ' + editing.label : 'Valeur (' + editable[kind][1] + ')'}
            <Input required maxLength={500} value={value} inputMode={typeof editing?.value === 'string' ? 'text' : 'decimal'}
              onChange={(event) => setValue(event.target.value)} />
          </label>
          <Button size="sm" type="submit" disabled={disabled || !value.trim()}>Enregistrer la valeur validée</Button>
          {editing && <Button size="sm" type="button" variant="ghost" onClick={() => { setEditing(undefined); setValue(''); }}>Annuler</Button>}
        </form>
      </details>
    </section>
  );
}
