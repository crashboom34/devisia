'use client';

import { useState } from 'react';
import { ArrowRight, BookOpen, ChevronDown, Copy, History, LockKeyhole, PencilLine } from 'lucide-react';
import { usePrivateStudy } from '@/lib/studies/use-private-study';
import { formatCents as euro } from '@/lib/money';
import { libraryService } from '@/lib/library/api';
import { COMMON, breakdown, stalePrice } from '@/lib/library/calcul';
import { prepareDecision, type Library, type LibraryRequest } from '@/lib/library/workspace';
import { DraftPreview, Impact, Origin, UnitSheet, date, time } from './CostSheet';
import { Revision } from './Revision';
import css from './ProjectLibrary.module.css';

type Save = (request: LibraryRequest) => Promise<void>;
type View = 'sheet' | 'revise' | 'preview' | 'history';

function Journal({ scope, locked, choose }: { scope: Library; locked: boolean; choose: (v: number) => void }) {
  return <section className={css.duo} aria-label="Historique privé">
    <article className={css.sheet}>
      <h4>Versions de l’entreprise</h4>
      <small>Copiées ou révisées depuis EL-01, modèle commun v1.</small>
      {[...scope.versions].reverse().map(v => {
        const part = breakdown(v.parameters, 1);
        return <div key={v.requestId} className={css.record}>
          <div className={css.line}><strong>Version {v.version}</strong>
            <span className={css.good}>{euro(part.costCents)} HT / u</span></div>
          <p>{v.parameters.source}</p>
          <small>Prix du {date(v.parameters.priceDate)} · {v.parameters.minutes} min / u · vente {euro(v.parameters.saleCents)}</small>
          <small>Enregistrée le {date(v.createdAt)}{scope.draft.version === v.version && ' · Liée au brouillon'}</small>
          <button type="button" disabled={locked} onClick={() => choose(v.version)}>Consulter la v{v.version}</button>
        </div>;
      })}
    </article>
    <article className={css.sheet}>
      <h4>Décisions sur le brouillon</h4>
      <small>{scope.draft.number} · {scope.draft.quantity} u · devis accepté distinct et protégé</small>
      {!scope.applications.length && <p>Aucune version n’a été appliquée.</p>}
      <ol className={css.journal}>{[...scope.applications].reverse().map((a, i) =>
        <li key={a.requestId}><div className={css.line}><strong>v{a.version} · {date(a.createdAt)}</strong>
          {i === 0 && <span className={css.tag}>En cours</span>}</div>
          <p>Coût {euro(a.costCents)} · vente {euro(a.saleCents * scope.draft.quantity)} HT</p>
          <small>{time(scope.versions[a.version - 1].parameters.minutes * scope.draft.quantity)} pour le lot</small></li>)}</ol>
    </article>
  </section>;
}

function Sheet({ scope, save, locked }: { scope: Library; save: Save; locked: boolean }) {
  const last = scope.versions.at(-1);
  const [selected, select] = useState(last?.version ?? 0);
  const [view, setView] = useState<View>('sheet');
  const current = scope.versions[selected - 1];
  const p = current?.parameters ?? COMMON;
  const choose = (n: number) => { select(n); setView('sheet'); };
  const submit = (decision: Parameters<typeof prepareDecision>[1]) => {
    if (locked || !scope.canSave) return;
    const request = prepareDecision(scope, decision, crypto.randomUUID());
    if (request) void save(request);
  };
  const draft = scope.draft;
  const active = draft.version === selected;
  const baseline = active ? selected - 1 : draft.version;
  const compare = scope.versions[(baseline ?? 1) - 1]?.parameters ?? COMMON;
  const compareVisible = !!baseline || selected > 1;
  return <>
    <div className={css.line}>
      <div><small className={css.good}>Électricité · EL-01 · Maison des pins</small>
        <h3>Interrupteur encastré posé</h3>
        <small>Étude du {date(scope.asOf)} · {draft.quantity} u · stock supposé disponible</small>
      </div>
      {last ? <label className={css.selector}>Fiche affichée
        <select value={selected} disabled={locked || view === 'revise'} onChange={e => choose(Number(e.currentTarget.value))}>
          {[...scope.versions].reverse().map(v => <option key={v.version} value={v.version}>
            Entreprise · v{v.version}{v.version === draft.version ? ' · brouillon' : ''}
          </option>)}
          <option value="0">Modèle commun · v1</option>
        </select></label> : <span className={css.tag}>Modèle commun · v1</span>}
    </div>
    {last && <div role="group" aria-label="Vues de l’ouvrage" className={css.nav}>
      <button type="button" disabled={locked} aria-pressed={view === 'sheet'} onClick={() => setView('sheet')}>Fiche</button>
      {scope.canSave && <button type="button" disabled={locked} aria-pressed={view === 'revise'}
        onClick={() => { select(last.version); setView('revise'); }}><PencilLine size={15}/>Réviser</button>}
      <button type="button" disabled={locked} aria-pressed={view === 'history'}
        onClick={() => setView('history')}><History size={16}/>Historique</button>
    </div>}
    {view === 'sheet' && <div className={css.layout}>
      <UnitSheet p={p}/>
      <div className={css.panel}>
        <div className={css.line}><h4>{current ? 'Version privée ' + selected : 'Fiche commune'}</h4>
          <small className={css.tag}><LockKeyhole size={13}/> Coûts internes</small></div>
        <Origin p={p}/>
        <div className={css.line}><span>Vente par unité</span><strong>{euro(p.saleCents)} HT</strong></div>
        <hr/>
        <strong>{draft.number} · {draft.version ? 'brouillon en v' + draft.version : 'brouillon sans version'}</strong>
        <Impact base={compare} proposal={p} quantity={draft.quantity} showChanges={compareVisible}/>
        <small>{compareVisible && 'Écarts avec ' + (baseline ? 'la v' + baseline : 'le modèle initial') + '. '}
          Pose sur 21 points, sans arrondi par boîte.</small>
        {!last && scope.canSave && <button type="button" className={css.primary} disabled={locked}
          onClick={() => submit({ action: 'copy' })}><Copy size={17}/>Copier dans mon entreprise</button>}
        {!last && <small>Le modèle commun reste intact. Le prix de la copie devra être actualisé avant emploi.</small>}
        {last && !current && <small>La copie de ce modèle existe déjà dans votre entreprise.</small>}
        {current && active && <span className={css.good}>Cette version est liée au brouillon.</span>}
        {current && scope.canSave && !active && !stalePrice(p) && <button type="button" disabled={locked}
          className={css.primary} onClick={() => setView('preview')}>Prévisualiser la v{selected}<ArrowRight size={17}/></button>}
        {last && current && stalePrice(p) && scope.canSave && <button type="button" className={css.primary} disabled={locked}
          onClick={() => { select(last.version); setView('revise'); }}>Actualiser les prix</button>}
      </div>
    </div>}
    {view === 'revise' && scope.canSave && last && <Revision current={last.parameters} version={last.version}
      quantity={draft.quantity} locked={locked} onSave={parameters => submit({ action: 'revise', parameters })}/>}
    {view === 'history' && <Journal scope={scope} locked={locked} choose={choose}/>}
    {view === 'preview' && current && scope.canSave && <DraftPreview key={current.requestId}
      scope={scope} row={current} locked={locked} confirm={() => submit({ action: 'apply', version: selected })}/>}
    <small>Simulation locale. Seul le brouillon d’étude peut changer. Le devis accepté {scope.accepted.number} reste en v1.</small>
  </>;
}

export default function ProjectLibrary({ projectId, organizationId }: { projectId: string; organizationId: string }) {
  const state = usePrivateStudy(projectId, organizationId, libraryService);
  const { scope, busy, pending, notice } = state;
  if (!scope) return null;
  return <section className={css.root} aria-label="Bibliothèque d’ouvrages">
    <button className={css.opener} type="button" aria-expanded={state.expanded} onClick={state.toggle}>
      <BookOpen size={23}/><span><strong>Bibliothèque d’ouvrages</strong>
        <small>Composer un prix et réutiliser une version</small></span><ChevronDown size={19}/>
    </button>
    {state.expanded && <div className={css.body}>
      {notice && <p role="status" className={pending ? css.warn : css.good}>{notice}</p>}
      {pending && <button className={css.primary} type="button" disabled={busy}
        onClick={() => state.save(pending)}>Vérifier l’enregistrement</button>}
      {!scope.canSave && <p role="status">Consultation seule. Les modifications sont suspendues.</p>}
      <Sheet key={[scope.projectId, scope.organizationId, scope.fingerprint, scope.revision, scope.canSave].join('/')}
        scope={scope} save={state.save} locked={busy || !!pending}/>
    </div>}
  </section>;
}
