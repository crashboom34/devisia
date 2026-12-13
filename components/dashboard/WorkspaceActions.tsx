'use client';

import { useState } from 'react';
import { ArrowRight, ArrowUp, Box, BriefcaseBusiness, Check, FileText, LockKeyhole, Ruler, Settings,
  ShoppingCart, SlidersHorizontal, UploadCloud, Users, UsersRound } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { actionLabels, defaultActions, folded, projectLink, workspaceActions, workspaceLink,
  type ActionKey, type PlanAction, type ProjectSummary, type Workspace } from '@/lib/workspace';

const icons = { import: UploadCloud, measures: Ruler, volume: Box, purchases: ShoppingCart,
  jobs: BriefcaseBusiness, clients: Users, quotes: FileText, team: UsersRound, settings: Settings };
const destinations = { jobs: '/dashboard/jobs', clients: '/dashboard/clients', team: '/dashboard/team',
  settings: '/settings/parametres', quotes: '/dashboard/quotes' };

interface Props {
  scope: Workspace;
  projects: ProjectSummary[];
  saving: boolean;
  saveError: string;
  onSave: (actions: ActionKey[]) => Promise<boolean>;
}

export function WorkspaceActions({ scope, projects, saving, onSave, saveError }: Props) {
  const selected = scope.enabled.includes('workspace_shortcuts') && scope.shortcuts.length ? scope.shortcuts : defaultActions;
  const [editing, setEditing] = useState(false);
  const [choices, setChoices] = useState<ActionKey[]>([]);
  const [action, setAction] = useState<ActionKey | null>(null);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(10);
  const filtered = projects.filter(row => folded(row.title + ' ' + (row.client_name ?? '')).includes(folded(query)));
  const canCustomize = scope.enabled.includes('workspace_shortcuts');
  return (
    <section className="work-shortcuts" aria-labelledby="shortcuts-title">
      <div className="work-section-head">
        <h2 id="shortcuts-title">Raccourcis</h2>
        {canCustomize && <Dialog open={editing} onOpenChange={open => { setEditing(open); if (open) setChoices(selected); }}>
          <DialogTrigger asChild><button type="button" className="work-link">
            <SlidersHorizontal aria-hidden="true" size={15} />Personnaliser</button></DialogTrigger>
          <DialogContent className="workspace work-dialog">
            <DialogTitle>Mes raccourcis</DialogTitle>
            <DialogDescription>Choisissez une à six actions. La flèche remonte une action dans la liste.</DialogDescription>
            <ul className="work-choices">
              {[...choices, ...(Object.keys(actionLabels) as ActionKey[]).filter(key => !choices.includes(key))].map(key => {
                const index = choices.indexOf(key);
                const label = actionLabels[key];
                return <li key={key}>
                  <label><input type="checkbox" checked={index !== -1} disabled={saving || (index === -1 && choices.length === 6)}
                    onChange={() => setChoices(index === -1 ? [...choices, key] : choices.filter(item => item !== key))} />
                    {label}</label>
                  {index > 0 && <button className="work-icon" aria-label={'Remonter ' + label} type="button" disabled={saving}
                    onClick={() => {
                      const next = [...choices];
                      [next[index - 1], next[index]] = [next[index], next[index - 1]];
                      setChoices(next);
                    }}><ArrowUp aria-hidden="true" size={16} /></button>}
                </li>;
              })}
            </ul>
            {saveError && <p role="alert">{saveError}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className="work-link" disabled={saving} onClick={() => setChoices(defaultActions)}>Réinitialiser</button>
              <button type="button" disabled={!choices.length || saving} className="work-primary"
                onClick={async () => { if (await onSave(choices)) setEditing(false); }}>
                <Check size={16} aria-hidden="true" />{saving ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </DialogContent>
        </Dialog>}
      </div>
      <div className="work-action-grid">
        {selected.map(key => {
          const Icon = icons[key];
          const locked = !workspaceActions(key, scope.enabled);
          const content = <><Icon size={20} aria-hidden="true" /><span>{actionLabels[key]}</span>
            {locked && <><LockKeyhole size={13} aria-hidden="true" /><span className="sr-only">Accès requis</span></>}</>;
          if (!locked && key in destinations) return <a key={key} href={key === 'quotes'
            ? workspaceLink(destinations.quotes, scope.organization_id) : destinations[key as keyof typeof destinations]}>{content}</a>;
          return <button type="button" key={key} aria-haspopup="dialog"
            onClick={() => { setQuery(''); setLimit(10); setAction(key); }}>{content}</button>;
        })}
      </div>
      <Dialog open={action !== null} onOpenChange={open => { if (!open) setAction(null); }}>
        {action && <DialogContent className="workspace work-dialog">
          <DialogTitle>{actionLabels[action]}</DialogTitle>
          {!workspaceActions(action, scope.enabled) ? <>
            <DialogDescription>Cette fonction n’est pas ouverte pour votre entreprise. Consultez vos droits ou contactez votre administrateur.</DialogDescription>
            <a className="work-link" href="/pricing">Consulter mes accès <ArrowRight size={16} aria-hidden="true" /></a>
          </> : <>
            <DialogDescription>Choisissez le dossier de chantier à ouvrir.</DialogDescription>
            {projects.length > 0 && <input className="work-input" type="search" value={query} maxLength={80}
              placeholder="Nom du chantier ou du client" aria-label="Filtrer les chantiers" onChange={e => setQuery(e.target.value)} />}
            <div className="work-results">
              {filtered.slice(0, limit).map(project => <a key={project.id} href={projectLink(project.id, action as PlanAction)} className="work-row">
                <span className="min-w-0 flex-1"><strong>{project.title}</strong>{project.client_name && <small>{project.client_name}</small>}</span>
                <ArrowRight size={16} aria-hidden="true" /></a>)}
              {!filtered.length && <p role="status">{projects.length ? 'Aucun dossier correspondant.' : 'Créez un dossier pour y ajouter vos plans.'}</p>}
              {filtered.length > limit && <button className="work-link" onClick={() => setLimit(limit + 10)}>Afficher la suite</button>}
            </div>
            <a href={workspaceLink('/project/new', scope.organization_id)} className="work-link">Créer un chantier <ArrowRight size={16} aria-hidden="true" /></a>
          </>}
        </DialogContent>}
      </Dialog>
    </section>
  );
}
