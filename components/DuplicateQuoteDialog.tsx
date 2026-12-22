'use client';
import { openProject } from '@/lib/project-navigation';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';

interface DuplicateQuoteDialogProps {
  estimateId: string;
  projectId: string;
  projectTitle?: string;
  quoteTitle?: string | null;
  clientName?: string | null;
  className?: string;
}

interface TargetProject {
  id: string;
  title: string | null;
  client_name: string | null;
  client_address: string | null;
}

const PROJECT_LIMIT = 200;
const selectClass = 'h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base [color-scheme:dark] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export function duplicateErrorMessage(code: string | undefined, otherProject: boolean): string {
  if (code === '42501') {
    return otherProject
      ? 'Vous n’avez pas les droits pour dupliquer ce devis vers ce projet.'
      : 'Vous n’avez pas les droits pour dupliquer ce devis.';
  }
  if (code === '23514') return 'Les montants ou les coûts du devis source doivent être vérifiés avant la duplication.';
  if (code === '23505') return 'Cette demande a déjà été utilisée. Vérifiez la liste des devis avant de recommencer.';
  if (otherProject && (code === 'PGRST202' || code === '42883')) {
    return 'La copie vers un autre projet n’est pas encore disponible. Dupliquez dans le même projet.';
  }
  return 'La duplication n’a pas pu être confirmée. Réessayez avec le même titre.';
}

export default function DuplicateQuoteDialog({
  estimateId, projectId, projectTitle, quoteTitle, clientName, className,
}: DuplicateQuoteDialogProps) {
  const titleId = useId();
  const targetId = useId();
  const inFlight = useRef(false);
  const copyId = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState(projectId);
  const [projects, setProjects] = useState<TargetProject[]>([]);
  const [projectsState, setProjectsState] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setProjectsState('loading');
    (async () => {
      // RLS keeps the list inside the caller's organizations; the source
      // organization narrows it further for users of several companies.
      const { data: source, error: sourceError } = await supabase
        .from('estimates').select('organization_id').eq('id', estimateId).maybeSingle();
      if (sourceError || !source?.organization_id) throw sourceError ?? new Error('source');
      const { data, error: listError } = await supabase
        .from('projects').select('id, title, client_name, client_address')
        .eq('organization_id', source.organization_id)
        .order('created_at', { ascending: false })
        .limit(PROJECT_LIMIT);
      if (listError) throw listError;
      if (!cancelled) {
        setProjects((data ?? []) as TargetProject[]);
        setProjectsState('ready');
      }
    })().catch(() => { if (!cancelled) setProjectsState('failed'); });
    return () => { cancelled = true; };
  }, [open, estimateId]);

  function changeOpen(next: boolean) {
    if (inFlight.current) return;
    if (next) {
      copyId.current = null;
      setTitle(`${quoteTitle || projectTitle || 'Devis'} — copie`.slice(0, 160));
      setTarget(projectId);
      setError(null);
    }
    setOpen(next);
  }

  function changeTarget(next: string) {
    // A new destination is a new request: never replay an id meant elsewhere.
    copyId.current = null;
    setTarget(next);
    setError(null);
  }

  const otherProject = target !== projectId;
  const selected = projects.find((project) => project.id === target);
  const others = projects.filter((project) => project.id !== projectId);

  async function duplicate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !title.trim()) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    const destination = target;
    const toOtherProject = destination !== projectId;
    try {
      copyId.current ??= crypto.randomUUID();
      // The historical three-argument call stays the same-project path, so
      // this screen keeps working before the target-project migration lands.
      const { data, error: rpcError } = toOtherProject
        ? await supabase.rpc('duplicate_quote', {
          p_source_id: estimateId, p_title: title.trim(), p_copy_id: copyId.current, p_target_project_id: destination,
        })
        : await supabase.rpc('duplicate_quote', {
          p_source_id: estimateId, p_title: title.trim(), p_copy_id: copyId.current,
        });
      if (rpcError) {
        setError(duplicateErrorMessage(rpcError.code, toOtherProject));
        return;
      }
      if (data !== copyId.current) {
        setError(duplicateErrorMessage(undefined, toOtherProject));
        return;
      }
      setOpen(false);
      toast.success(toOtherProject
        ? 'Devis dupliqué dans le projet choisi. Vérifiez le client puis modifiez le brouillon.'
        : 'Devis dupliqué. Le nouveau brouillon est prêt à être modifié.');
      openProject(destination, data);
    } catch {
      setError(duplicateErrorMessage(undefined, toOtherProject));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className={`min-h-11 gap-2 ${className ?? ''}`}>
          <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
          Dupliquer le devis
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>Dupliquer le devis</DialogTitle>
          <DialogDescription>
            {otherProject
              ? 'Les lignes, les prix et les conditions sont repris. Le client et l’adresse du chantier viennent du projet choisi.'
              : 'Un nouveau brouillon sera ajouté au même projet.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={duplicate} className="space-y-4" aria-busy={pending}>
          <div className="space-y-2">
            <Label htmlFor={titleId}>Titre du nouveau devis</Label>
            <Input id={titleId} value={title} onChange={(event) => setTitle(event.target.value)}
              maxLength={160} required disabled={pending} className="min-h-11 text-base" />
          </div>
          <div className="space-y-2">
            <Label htmlFor={targetId}>Projet de destination</Label>
            <select id={targetId} className={selectClass} value={target} disabled={pending || projectsState === 'loading'}
              onChange={(event) => changeTarget(event.target.value)}>
              <option value={projectId}>{`Même projet — ${projectTitle || 'projet d’origine'}`}</option>
              {others.map((project) => (
                <option key={project.id} value={project.id}>
                  {[project.title || 'Projet sans titre', project.client_name].filter(Boolean).join(' · ')}
                </option>
              ))}
            </select>
            {projectsState === 'loading' && <p className="text-sm text-slate-400" role="status">Chargement des projets…</p>}
            {projectsState === 'failed' && (
              <p className="text-sm text-amber-300" role="status">
                Les autres projets n’ont pas pu être chargés. La copie reste possible dans le même projet.
              </p>
            )}
            {projectsState === 'ready' && others.length === 0 && (
              <p className="text-sm text-slate-400">Aucun autre projet dans cette entreprise.</p>
            )}
          </div>
          <dl className="space-y-2 break-words rounded-lg border border-slate-700/50 p-3 text-sm">
            <div><dt className="text-slate-400">Projet</dt><dd>{otherProject ? (selected?.title || 'Projet sans titre') : (projectTitle || 'Projet d’origine')}</dd></div>
            {otherProject ? (
              <>
                <div><dt className="text-slate-400">Client</dt><dd>{selected?.client_name || 'Aucun client renseigné sur ce projet'}</dd></div>
                {selected?.client_address && <div><dt className="text-slate-400">Adresse du chantier</dt><dd>{selected.client_address}</dd></div>}
              </>
            ) : (
              clientName && <div><dt className="text-slate-400">Client</dt><dd>{clientName}</dd></div>
            )}
          </dl>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={pending} onClick={() => changeOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary" className="min-h-11" disabled={pending || !title.trim()}>
              {pending ? 'Duplication en cours…' : 'Créer le brouillon'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
