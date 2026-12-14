'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BadgeCheck, Box, ChevronDown, History, Ruler } from 'lucide-react';
import { BimFailure, buildConfirmation, confirmBim, readBim, type ConfirmationRequest } from '@/lib/bim/api';
import { acceptsControl, parseControl } from '@/lib/bim/maison';
import type { BimWorkspace } from '@/lib/bim/workspace';
import { BimInspector } from './BimInspector';
import { BimSourceView } from './BimSourceView';
import css from './ProjectBim.module.css';

const metres = (mm: number) => (mm / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 3 }) + ' m';
const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

function Studio({ scope, save, busy, pending, notice }: {
  scope: BimWorkspace; save: (request: ConfirmationRequest) => void; busy: boolean;
  pending: ConfirmationRequest | null; notice: string;
}) {
  const [field, edit] = useState('');
  const [showPlan, show] = useState(false);
  const mm = parseControl(field);
  const valid = acceptsControl(mm);
  const checking = scope.latest === null || showPlan || !!pending;
  const isChange = mm !== scope.latest;
  const rejected = !!field.trim() && !valid;
  const inputRef = useRef<HTMLInputElement>(null);
  const submitText = pending ? 'Vérifier la confirmation' : busy ? 'Enregistrement…'
    : scope.latest === null ? 'Confirmer la cote' : 'Enregistrer la correction';
  return <div className={css.content}>
    <div className={css.title}>
      <div>
        <span className={css.eyebrow}>Étude synthétique · RIVE-03</span>
        <h3>Maison des pins</h3>
      </div>
      <span className={css.status}><BadgeCheck size={16}/>2 pièces validées</span>
    </div>
    {checking && <div className={css.checkGrid}>
      <BimSourceView key={scope.sources[0].versionId} sheet={scope.sources[0]}/>
      <form className={css.form} onSubmit={event => {
        event.preventDefault();
        if (busy || !scope.canConfirm) return;
        if (pending) { save(pending); return; }
        if (!valid || !isChange) return;
        save(buildConfirmation(scope, mm));
      }}>
        <h4><Ruler size={19}/>Vérifier l’échelle</h4>
        <p>La largeur de 10,80 m fixe l’échelle. Relevez la profondeur sur la cote verticale du plan.</p>
        <label className={css.label}>Profondeur relevée en mètres
          <input ref={inputRef} value={pending ? (pending.mm / 1000).toFixed(3).replace('.', ',') : field}
            inputMode="decimal" maxLength={8} autoComplete="off"
            disabled={!!pending || busy || !scope.canConfirm} aria-describedby="bim-precision"
            aria-invalid={rejected} onChange={event => edit(event.target.value)} placeholder="0,000"/>
        </label>
        <small id="bim-precision">Au millimètre près. Tolérance de contrôle de ±10 mm.</small>
        {rejected && <p className={css.alert} role="alert">{mm === null
          ? 'Saisissez des mètres avec trois décimales au maximum.'
          : 'Cote incompatible avec le plan. Vérifiez la profondeur avant de continuer.'}</p>}
        {valid && !isChange && <p>Cette cote est déjà enregistrée.</p>}
        {!scope.canConfirm && <p role="status">Les confirmations sont suspendues.</p>}
        <button type="submit" className={css.primary} disabled={busy || !scope.canConfirm || (!pending && (!valid || !isChange))}>
          {submitText}
        </button>
        {scope.latest !== null && <button type="button" disabled={busy || !!pending}
          onClick={() => { edit(''); show(false); }}>Conserver la cote enregistrée</button>}
      </form>
    </div>}
    {!checking && scope.latest !== null && <>
      <div className={css.checked}>
        <span><Ruler size={16}/>Cote de contrôle · {metres(scope.latest)}</span>
        {scope.canConfirm && <button type="button" onClick={() => {
          edit(''); show(true); requestAnimationFrame(() => inputRef.current?.focus());
        }}>Revoir la cote</button>}
      </div>
      {scope.latest !== 6400 && <p className={css.notice}>
        Écart de {Math.abs(scope.latest - 6400)} mm dans la tolérance. La profondeur du plan reste de 6,400 m.
      </p>}
      <BimInspector bindings={scope.sources} revision={scope.revision} controlMm={scope.latest}/>
    </>}
    {notice && <p role="status" className={css.notice}>{notice}</p>}
    {!!scope.corrections.length && <details className={css.trail}>
      <summary><History aria-hidden size={16}/> Historique des contrôles · {scope.corrections.length}</summary>
      <ol>{scope.corrections.slice().reverse().map(c =>
        <li key={c.confirmationId}><span>{date.format(new Date(c.createdAt))}</span> · {c.previousMeasurementMm !== null
          ? metres(c.previousMeasurementMm) + ' → ' : ''}<strong>{metres(c.measurementMm)}</strong> · rév. {c.workspaceRevision}</li>
      )}</ol>
    </details>}
  </div>;
}

export default function ProjectBim({ projectId, organizationId }: { projectId: string; organizationId: string }) {
  const [scope, setScope] = useState<BimWorkspace | null>(null);
  const [expanded, expand] = useState(false);
  const [notice, explain] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, keep] = useState<ConfirmationRequest | null>(null);
  const writing = useRef(false);
  const request = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (writing.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const value = await readBim(projectId, organizationId, controller.signal).catch(() => null);
    if (controller.signal.aborted) return;
    // Keep an unchanged page mounted across the periodic authorization check.
    setScope(previous => previous && value && JSON.stringify(previous) === JSON.stringify(value) ? previous : value);
    if (!value || !value.canConfirm) {
      keep(null);
      if (!value) expand(false);
      explain('');
    }
  }, [projectId, organizationId]);

  useEffect(() => {
    void refresh();
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(onVisible, 45000);
    return () => {
      request.current?.abort();
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(interval);
    };
  }, [refresh]);

  async function save(draft: ConfirmationRequest) {
    if (writing.current || !scope) return;
    writing.current = true;
    setBusy(true);
    explain('');
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const current = await confirmBim(draft, scope, controller.signal);
      if (controller.signal.aborted) return;
      setScope(current);
      keep(null);
      explain(current.workspaceRevision === draft.expected + 1
        ? 'Cote confirmée pour ce chantier.' : 'Confirmation retrouvée. Une correction plus récente est affichée.');
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof BimFailure && error.kind !== 'unknown') {
        keep(null);
        const current = error.kind === 'access' ? null :
          await readBim(projectId, organizationId, controller.signal).catch(() => null);
        if (controller.signal.aborted) return;
        setScope(current);
        explain(error.kind === 'stale' ? 'Le dossier a changé. Vérifiez la dernière cote avant de poursuivre.'
          : 'Cote non enregistrée. Vérifiez les pièces et les autorisations du dossier.');
      } else {
        keep(draft);
        explain('Réponse interrompue. Vérifiez la même confirmation pour éviter un doublon.');
      }
    } finally {
      writing.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (!scope || scope.projectId !== projectId || scope.organizationId !== organizationId) return null;
  return <section className={css.root} aria-label="Maquette BIM">
    <button className={css.opener} type="button" aria-expanded={expanded}
      onClick={() => expand(!expanded)}>
      <Box size={23} aria-hidden/>
      <span><strong>Maquette BIM</strong><small>Contrôler les cotes et inspecter les parois</small></span>
      <ChevronDown size={19} aria-hidden/>
    </button>
    {expanded && <Studio key={scope.fingerprint + '/' + (pending?.expected ?? scope.workspaceRevision)}
      scope={scope} pending={pending} save={save} busy={busy} notice={notice}/>}
  </section>;
}
