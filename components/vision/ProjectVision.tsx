'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, CheckCircle2, ChevronDown, History, Layers, LockKeyhole, Save } from 'lucide-react';
import { presets, type Finish, type View } from '@/prototype/vision/dossier';
import { readStudy, saveStudy, studiesAvailable, StudyError } from '@/lib/vision/project-api';
import { referenceModels, type ReferenceModel } from '@/lib/vision/rules';
import {
  blockedReason, localRenderer, matchesDraft, matchSelection, roles, sameStudy,
  type Draft, type Parameters, type Selection, type Variant, type Workspace,
} from '@/lib/vision/workspace';
import { FinishBoard, finishes, StudyView, usd } from './StudyView';
import css from './ProjectVision.module.css';

const roleLabels = { plan: 'Plan du séjour', facade: 'Façade sud' };
const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const params: Parameters = { schemaVersion: 1, finish: presets[0].style, imageCount: 1, model: 'sunburst' };

function HistoryList({ workspace, open }: { workspace: Workspace; open: (v: Variant) => void }) {
  return <section className={css.history} aria-label="Historique privé">
    <h3><History size={17} aria-hidden/>Historique du chantier · {workspace.variants.length}</h3>
    {!workspace.variants.length && <p className={css.note}>Les variantes enregistrées seront accessibles aux membres autorisés du chantier.</p>}
    {workspace.variants.map(item => {
      const current = matchSelection(workspace, item.sources);
      return <article key={item.id}>
        <div className={css.historyLine}>
          <div>
            <h4>{item.label}</h4>
            <p>{item.viewKind === 'interior' ? 'Intérieur' : 'Extérieur'} · {finishes(item.parameters.finish, item.viewKind)}</p>
            <p className={css.note}>{when.format(new Date(item.createdAt))} · {usd(item.cost.estimatedMicros)} simulés</p>
          </div>
          {current ? <button type="button" onClick={() => open(item)} aria-label={'Reprendre ' + item.label}>
            Reprendre <ArrowUpRight size={16} aria-hidden/>
          </button> : <span>Source indisponible</span>}
        </div>
        <details className={css.detail}>
          <summary>Sources et paramètres enregistrés</summary>
          {item.sources.map(s => <div key={s.documentVersionId}>
            <p>{roleLabels[s.role]} · {s.name} · v{s.version} · p. {s.page} · validation du {when.format(new Date(s.validatedAt))}</p>
            <code>SHA-256 {s.sha256Hex}</code>
          </div>)}
          <p>Hypothèse tarifaire · {referenceModels[item.parameters.model].label} · {item.parameters.imageCount} image(s)</p>
          <p>Aucun appel ni coût fournisseur mesuré.</p>
        </details>
      </article>;
    })}
  </section>;
}

function Studio({ workspace, persist, busy, pending, notice }: {
  workspace: Workspace; persist: (draft: Draft) => void; busy: boolean; pending: Draft | null; notice: string;
}) {
  const [values, setValues] = useState(params);
  const [selection, select] = useState<Selection[]>([]);
  const [view, setView] = useState<View>('exterior');
  const [label, setLabel] = useState('');
  const [comparison, compare] = useState('');
  const [opened, setOpened] = useState('');
  const editor = useRef<HTMLDivElement>(null);
  const scope = workspace.variants.filter(v => sameStudy(v, selection, view) && v.id !== opened);
  const current = workspace.variants.find(v => v.id === opened);
  const drawing = localRenderer.prepare(view, values);
  const reason = blockedReason(workspace, selection, drawing.estimatedMicros);
  const budget = workspace.simulatedBudget;
  const quota = workspace.quota;
  const valid = matchSelection(workspace, selection);
  const defaultLabel = 'Variante ' + String(workspace.variants.length + 1).padStart(2, '0');

  function updateFinish(finish: Finish) {
    setValues({ ...values, finish });
    setOpened('');
  }

  function open(v: Variant) {
    select(v.sources.map(({ documentVersionId, role, page }) => ({ documentVersionId, role, page })));
    setValues(v.parameters);
    setOpened(v.id);
    setLabel('');
    setView(v.viewKind);
    compare('');
    editor.current?.focus();
  }

  return <>
    <div className={css.editor} ref={editor} tabIndex={-1}>
      <fieldset className={css.sources} disabled={busy || !!pending}>
        <legend><BookOpen size={16} aria-hidden/>Pièces validées · étude synthétique</legend>
        {roles.map(role => {
          const options = workspace.sources.filter(s => s.compatibleRoles.includes(role));
          const selected = options.find(s => selection.some(item => item.role === role && item.documentVersionId === s.documentVersionId));
          return <div key={role}>
            <label className={css.label}>{roleLabels[role]}
              <select value={selected?.documentVersionId ?? ''} disabled={!options.length}
                onChange={event => {
                  const rest = selection.filter(s => s.role !== role);
                  const documentVersionId = event.target.value;
                  select(documentVersionId ? [...rest, { role, documentVersionId, page: 1 }] : rest);
                  setOpened(''); compare('');
                }}>
                <option value="">{options.length ? 'Choisir une pièce' : 'Aucune pièce compatible'}</option>
                {options.map(s => <option key={s.documentVersionId} value={s.documentVersionId}>{s.name} · v{s.version} · p. 1</option>)}
              </select>
            </label>
            {selected && <span className={css.proof}><CheckCircle2 size={13} aria-hidden/>SHA-256 {selected.sha256Hex.slice(0, 12)}…</span>}
          </div>;
        })}
      </fieldset>
      {valid && <div className={css.layout}>
        <StudyView view={view} finish={drawing.finish} currentLabel={current?.label ?? 'Aperçu'}
          setView={next => { if (next !== view) { setView(next); compare(''); setOpened(''); } }}
          options={scope} comparing={scope.find(v => v.id === comparison)} compare={compare}/>
        <form className={css.panel} onSubmit={event => {
          event.preventDefault();
          if (busy) return;
          if (pending) { persist(pending); return; }
          if (reason) return;
          persist({ operationKey: crypto.randomUUID(), viewKind: view, parameters: values,
            label: label.trim() || defaultLabel, sources: selection });
        }}>
          <fieldset disabled={busy || !!pending}>
            <FinishBoard finish={drawing.finish} change={updateFinish} view={view}/>
            <label className={css.label}>Nom de la variante
              <input value={label} maxLength={120} placeholder={defaultLabel} onChange={e => setLabel(e.target.value)}/>
            </label>
            <details className={css.detail}>
              <summary>Coût théorique · {usd(drawing.estimatedMicros)}</summary>
              <label className={css.label}>Barème de comparaison
                <select value={values.model} onChange={e => setValues({ ...values, model: e.target.value as ReferenceModel })}>
                  {Object.entries(referenceModels).map(([key, m]) => <option key={key} value={key}>{m.label}</option>)}
                </select>
              </label>
              <label className={css.label}>Images hypothétiques
                <select value={values.imageCount} onChange={e => setValues({ ...values, imageCount: Number(e.target.value) })}>
                  {[1, 2, 3, 4].map(n => <option key={n}>{n}</option>)}
                </select>
              </label>
              <p>Barème indicatif, hors reprises et taxes. L’enregistrement consomme uniquement le compteur de simulation.</p>
            </details>
          </fieldset>
          <div className={css.kpis}>
            <span>Solde mensuel du chantier</span>
            <strong>{quota.remaining} sur {quota.limit} variantes · {usd(budget.remainingMicros)}</strong>
            <meter min={0} max={budget.limitMicros} value={Math.min(budget.usedMicros, budget.limitMicros)} aria-label="Budget simulé utilisé"/>
          </div>
          <button className={css.save} type="submit" disabled={busy || (!!reason && !pending)}>
            <Save size={16} aria-hidden/>{busy ? 'Enregistrement…' : pending ? 'Vérifier et réessayer' : 'Enregistrer la variante'}
          </button>
        </form>
      </div>}
      <p className={css.message} role="status">{notice || reason}</p>
    </div>
    {!busy && !pending && <HistoryList workspace={workspace} open={open}/>}
  </>;
}

export default function ProjectVision({ projectId, organizationId }: { projectId: string; organizationId: string }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Draft | null>(null);
  const request = useRef<AbortController | null>(null);
  const writing = useRef(false);

  const refresh = useCallback(async () => {
    if (writing.current || !studiesAvailable()) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const next = await readStudy(projectId, organizationId, controller.signal);
      if (!controller.signal.aborted) setWorkspace(next);
    } catch {
      if (!controller.signal.aborted) setWorkspace(null);
    }
  }, [projectId, organizationId]);

  useEffect(() => {
    void refresh();
    const onVisibility = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(onVisibility, 60000);
    return () => {
      request.current?.abort();
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
    };
  }, [refresh]);

  async function persist(draft: Draft) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setNotice('');
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const saved = await saveStudy(projectId, draft, controller.signal);
      const next = await readStudy(projectId, organizationId, controller.signal);
      if (controller.signal.aborted) return;
      if (!next) { setWorkspace(null); return; }
      if (!next.variants.some(v => v.id === saved.id && matchesDraft(v, draft))) throw new StudyError('unknown');
      setWorkspace(next);
      setPending(null);
      setNotice('« ' + saved.label + ' » enregistrée dans ce chantier.');
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof StudyError && error.kind === 'access') {
        setWorkspace(null);
      } else if (error instanceof StudyError && error.kind === 'refused') {
        setPending(null);
        setNotice('Enregistrement refusé. Vérifiez les pièces et le solde de simulation.');
        const next = await readStudy(projectId, organizationId, controller.signal).catch(() => null);
        if (!controller.signal.aborted) setWorkspace(next);
      } else {
        setPending(draft);
        setNotice('Confirmation indisponible. Réessayez la même opération sans consommer deux fois le quota.');
      }
    } finally {
      writing.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (!workspace || workspace.projectId !== projectId || workspace.organizationId !== organizationId) return null;
  return <section className={css.root} aria-label="Devisia Vision">
    <button className={css.opener} type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Layers size={23} aria-hidden/>
      <span><strong>Devisia Vision</strong><small>Étudier les finitions sur plan et façade</small></span>
      <span className={css.lock}><LockKeyhole size={14} aria-hidden/>Simulation locale · IA arrêtée</span>
      <ChevronDown size={18} aria-hidden/>
    </button>
    <div hidden={!expanded}>
      <Studio workspace={workspace} persist={persist} busy={busy} pending={pending} notice={notice}/>
    </div>
  </section>;
}
