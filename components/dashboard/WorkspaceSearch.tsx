'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { resultLabels, resultLink, type SearchHit } from '@/lib/workspace';
import { supabase } from '@/lib/supabase';

export function WorkspaceSearch({ org }: { org: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [results, setResults] = useState<{ query: string; rows: SearchHit[] | null }>();
  const [retry, setRetry] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const query = text.trim();
  const valid = query.length >= 2 && query.length <= 80;

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.altKey
        && !document.querySelector('[role="dialog"]')) {
        event.preventDefault();
        button.current?.click();
      }
    }
    window.addEventListener('keydown', keyboard);
    if (location.hash === '#recherche') button.current?.click();
    return () => window.removeEventListener('keydown', keyboard);
  }, []);

  useEffect(() => {
    if (!open || !valid) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc('search_workspace', {
          p_organization_id: org, p_query: query,
        }).abortSignal(controller.signal);
        if (error || !Array.isArray(data)) throw new Error();
        if (!controller.signal.aborted) setResults({ query, rows: data.filter(item => item && resultLink(item)) });
      } catch {
        if (!controller.signal.aborted) setResults({ query, rows: null });
      }
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [open, org, query, retry, valid]);

  const hits = results?.query === query ? results.rows : undefined;
  return (
    <Dialog open={open} onOpenChange={value => {
      setOpen(value);
      if (!value) {
        setText('');
        setResults(undefined);
        if (location.hash === '#recherche') history.replaceState(history.state, '', location.pathname + location.search);
      }
    }}>
      <DialogTrigger asChild>
        <button ref={button} className="work-search" aria-label="Recherche globale" aria-keyshortcuts="Control+k Meta+k">
          <Search size={17} aria-hidden="true" />
          <span>Rechercher un devis, un chantier, un client…</span>
          <kbd>Ctrl K</kbd>
        </button>
      </DialogTrigger>
      <DialogContent className="workspace work-dialog">
        <DialogTitle>Recherche globale</DialogTitle>
        <DialogDescription>Dans les dossiers et les clients de votre entreprise. Deux caractères minimum.</DialogDescription>
        <input type="search" className="work-input" aria-label="Rechercher dans mon activité" maxLength={80}
          placeholder="Nom, chantier ou numéro de devis" value={text}
          onChange={event => { setText(event.target.value); setResults(undefined); }} />
        <div aria-live="polite" className="text-sm text-muted-foreground">
          {valid && (hits === undefined ? 'Recherche en cours…' : hits === null
            ? <div role="alert">Recherche indisponible. <button className="work-link" onClick={() => {
              setResults(undefined); setRetry(value => value + 1);
            }}>Réessayer</button></div>
            : hits.length ? 'Jusqu’à 8 résultats par catégorie.' : 'Aucun résultat. Essayez un autre nom ou numéro.')}
        </div>
        {valid && hits && hits.length > 0 && <ul className="work-results">
          {hits.map(hit => <li key={hit.kind + hit.id}>
            <a href={resultLink(hit)!} className="work-row">
              <span className="work-type">{resultLabels[hit.kind]}</span>
              <span className="min-w-0 flex-1"><strong>{hit.title || 'Sans titre'}</strong>
                {hit.subtitle && <small>{hit.subtitle}</small>}</span>
              <ArrowUpRight aria-hidden="true" size={16} />
            </a>
          </li>)}
        </ul>}
      </DialogContent>
    </Dialog>
  );
}
