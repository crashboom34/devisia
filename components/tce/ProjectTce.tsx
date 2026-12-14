'use client';

import { useRef, useState } from 'react';
import { ArrowRight, BadgeCheck, Calculator, ChevronDown, ChevronRight, Clock3, FileCheck2, History,
  Layers3, PackageOpen, PaintRoller, PanelsTopLeft, Ruler, Save, Unplug } from 'lucide-react';
import { formatCents } from '@/lib/money';
import { usePrivateStudy } from '@/lib/studies/use-private-study';
import { tceService } from '@/lib/tce/api';
import { calculateTce, validTceLine } from '@/lib/tce/calcul';
import { editLine, lineValue, validDay } from '@/lib/tce/editor';
import { costDefaults, lots } from '@/lib/tce/quantities';
import { matchTce, uncoveredTceQuoteItems } from '@/lib/tce/rapprochement';
import { TCE_CODES, type TceCode, type TceLine, type TceMatch, type TceStudy } from '@/lib/tce/types';
import { currentInputs, prepareSave, type TceRequest, type TceWorkspace } from '@/lib/tce/workspace';
import { decimal, LotFields } from './LotFields';
import css from './ProjectTce.module.css';

const icons = { 'GO-01': Layers3, 'DB-01': PanelsTopLeft, 'PE-01': PaintRoller, 'EL-01': Unplug };
const statuses = {
  matched: 'Concordant', quantity: 'Écart de quantité', missing: 'Absent du devis', ambiguous: 'Doublon à arbitrer',
  unit: 'Unités différentes', option: 'Option à isoler', stale: 'Version à revoir',
};
const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const reference = (scope: TceWorkspace) => ({ revision: scope.bimRevision, fingerprint: scope.sourceFingerprint });

function Summary({ study }: { study: TceStudy }) {
  const ratio = 100 * study.materialCents / study.totalCents;
  return <div className={css.totals} aria-label="Déboursé prévisionnel">
    <div><small>Déboursé total HT</small><strong>{formatCents(study.totalCents)}</strong>
      <span className={css.split} aria-hidden><i style={{ width: ratio + '%' }}/></span></div>
    <div><small><PackageOpen size={16}/>Matière</small>
      <strong>{formatCents(study.materialCents)}</strong><span>Colis entiers, pertes incluses</span></div>
    <div><small><Clock3 size={16}/>Main-d’œuvre</small>
      <strong>{formatCents(study.labourCents)}</strong><span>{decimal(study.hours, 2)} h de pose</span></div>
  </div>;
}

function Comparison({ scope, study, rows, select }: {
  scope: TceWorkspace; study: TceStudy; rows: TceMatch[]; select: (code: TceCode) => void;
}) {
  const extra = uncoveredTceQuoteItems(study, scope.quote);
  return <div className={css.compare}>
    <h4><FileCheck2 size={19}/> {scope.quote.number} · {scope.quote.status === 'accepted' ? 'Accepté' : 'Brouillon'}</h4>
    <p>Écart = quantité à poser moins quantité du devis. Les pertes et les colis restent internes.</p>
    {rows.map((row, i) => <div className={css.match} key={row.code}>
      <div><small>{row.code}</small><strong>{lots[row.code].label}</strong>
        <span className={row.status === 'matched' ? css.good : css.warning}>{statuses[row.status]}</span></div>
      <div><small>Étude</small><strong>{decimal(study.lines[i].installed)} {study.lines[i].unit}</strong></div>
      <div><small>Devis</small><strong>{row.item ? decimal(row.item.quantity) + ' ' + row.item.unit : '—'}</strong>
        {row.item && <small>{formatCents(row.item.unitPriceCents)} HT / {row.item.unit}</small>}</div>
      <div><small>Écart</small><strong>{row.delta === null ? '—' :
        (row.delta > 0 ? '+' : '') + decimal(row.delta) + ' ' + study.lines[i].unit}</strong></div>
      <button type="button" onClick={() => select(row.code)} aria-label={'Examiner ' + lots[row.code].title}>Examiner <ArrowRight size={16}/></button>
    </div>)}
    {extra.map(item => <p key={item.id} className={css.warning}>{item.label} · Hors des quatre lots étudiés</p>)}
    <p>Vérifiez les écarts avec le responsable du chantier. L’enregistrement de cette étude ne modifie aucun poste du devis.</p>
  </div>;
}

function Revisions({ scope }: { scope: TceWorkspace }) {
  return <div className={css.history}>
    <h4><History size={19}/>Études enregistrées</h4>
    {!scope.history.length && <p>Aucune étude figée pour ce chantier.</p>}
    {scope.revision > 24 && <p>Les 24 dernières révisions sont affichées. Les précédentes restent conservées.</p>}
    {scope.history.slice().reverse().map(v => {
      const current = currentInputs(v, scope);
      const old = current && calculateTce(v.lines, scope.sources, reference(scope));
      return <details key={v.id}>
        <summary>Révision {v.revision} · prix du {date.format(new Date(v.priceDate))} <ChevronDown size={16}/>
          {old && old.ok ? <strong>{formatCents(old.study.totalCents)}</strong> : <span className={css.warning}>Sources antérieures</span>}
        </summary>
        <p>Figée le {date.format(new Date(v.createdAt))} · maquette rév. {v.bimRevision} · devis {v.quoteFingerprint.slice(0, 12)}</p>
        {!current && <p>Le devis ou les plans ont changé. Les prix de cette révision ne sont pas reportés sur les nouvelles quantités.</p>}
        {v.lines.map((l, i) => {
          const b = v.bindings[i];
          const installed = l.manualQuantity ?? b.sourceQuantity;
          return <div key={l.code}>
            <strong>{lots[l.code].title} · {installed !== null && decimal(installed)} {b.sourceUnit}</strong>
            <p>{b.sourceQuantity !== null && 'Métré ' + decimal(b.sourceQuantity) + ' ' + b.sourceUnit + ' · '}
              {b.quoteQuantity === null ? 'Absent du devis' : 'Devis ' + decimal(b.quoteQuantity) + ' ' + b.quoteUnit}</p>
            <p>{l.manualQuantity !== null && l.manualReason + ' · '}{decimal(l.wastePercent)} % de pertes {l.wasteReason && '· ' + l.wasteReason}</p>
            <p>{formatCents(l.packCostCents)} par colis de {decimal(l.packSize)} {b.sourceUnit} · {decimal(l.unitsPerHour)} {b.sourceUnit}/h · {formatCents(l.hourlyCostCents)}/h</p>
          </div>;
        })}
      </details>;
    })}
  </div>;
}

interface Props {
  scope: TceWorkspace;
  pending: TceRequest | null;
  busy: boolean;
  notice: string;
  save: (draft: TceRequest) => void;
}

function CostSheet({ scope, pending, busy, notice, save }: Props) {
  const last = scope.history.at(-1);
  const recent = last && currentInputs(last, scope) ? last : null;
  const detail = useRef<HTMLFieldSetElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [values, edit] = useState(() => (pending?.p_lines ?? recent?.lines ?? costDefaults()).map(editLine));
  const [day, chooseDay] = useState(pending?.p_price_date ?? recent?.priceDate ?? '2026-12-14');
  const [active, choose] = useState<TceCode>('DB-01');
  const [tab, view] = useState<'lots' | 'compare' | 'history'>('lots');
  const lines = values.map(lineValue);
  const invalid = lines.findIndex(x => !validTceLine(x));
  const result = invalid < 0 && calculateTce(lines as TceLine[], scope.sources, reference(scope));
  const study = result && result.ok ? result.study : null;
  const rows = study ? matchTce(study, scope.quote, scope.quote.fingerprint) : [];
  const count = rows.filter(x => x.status !== 'matched').length;
  const pos = TCE_CODES.indexOf(active);
  const locked = busy || !!pending || !scope.canSave;
  const unchanged = recent && recent.priceDate === day && recent.lines.every((x, i) =>
    (Object.keys(x) as (keyof TceLine)[]).every(k => x[k] === lines[i]?.[k]));
  const select = (code: TceCode) => {
    choose(code);
    view('lots');
    requestAnimationFrame(() => {
      if (!detail.current || !list.current) return;
      if (detail.current.getBoundingClientRect().top >= list.current.getBoundingClientRect().bottom - 2 || tab === 'compare') {
        detail.current.focus({ preventScroll: true });
        detail.current.scrollIntoView({ block: 'start' });
      }
    });
  };

  return <div className={css.body}>
    <div className={css.head}>
      <div><small>Maison des pins · Étude synthétique</small>
        <h3>Déboursé par lot</h3></div>
      <label>Prix du <input type="date" disabled={locked} min="2000-01-01" max="2100-12-31"
        aria-invalid={!validDay(day)} value={day} onChange={event => chooseDay(event.target.value)}/></label>
    </div>
    {last && !recent && <p className={css.warning}>Le devis ou le métré a changé. Vérifiez les paramètres d’exemple avant de chiffrer à nouveau.</p>}
    {study && <Summary study={study}/>}
    <div className={css.switches} role="group" aria-label="Vues de l’étude">
      <button type="button" aria-pressed={tab === 'lots'} onClick={() => view('lots')}>Lots</button>
      <button type="button" aria-pressed={tab === 'compare'} onClick={() => view('compare')} disabled={!study}>
        Écarts {study && <b>{count}</b>}</button>
      <button type="button" aria-pressed={tab === 'history'} onClick={() => view('history')}>Révisions</button>
    </div>
    {tab === 'lots' && <div className={css.layout}>
      <div ref={list} className={css.lots}>
        {values.map((line, i) => {
          const Icon = icons[line.code];
          const cost = study?.lines[i];
          return <button type="button" key={line.code} aria-pressed={active === line.code}
            onClick={() => select(line.code)} aria-label={lots[line.code].title}>
            <Icon size={20} aria-hidden/>
            <span><strong>{lots[line.code].title}</strong><small>{lots[line.code].label}</small>
              {cost && <small>{decimal(cost.installed)} {cost.unit} · {decimal(cost.hours, 2)} h</small>}
              {!validTceLine(lines[i]) && <small className={css.warning}>À compléter</small>}</span>
            <strong>{cost && formatCents(cost.totalCents)}</strong><ChevronRight size={16} aria-hidden/>
          </button>;
        })}
        <p><Ruler size={16}/>La pose utilise la quantité installée. Les pertes et l’arrondi au colis concernent uniquement les achats.</p>
      </div>
      <fieldset className={css.detail} ref={detail} tabIndex={-1} disabled={locked}>
        <legend>{lots[active].label} <small>{active}</small></legend>
        <button type="button" className={css.back} onClick={() => {
          list.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
          list.current?.scrollIntoView({ block: 'start' });
        }}>↑ Revenir aux lots</button>
        <LotFields fields={values[pos]} source={scope.sources.find(x => x.code === active)} scope={scope}
          cost={study?.lines[pos]} invalid={!validTceLine(lines[pos])}
          onEdit={next => edit(values.map(x => x.code === active ? next : x))}/>
      </fieldset>
    </div>}
    {tab === 'compare' && study && <Comparison scope={scope} study={study} rows={rows} select={select}/>}
    {tab === 'history' && <Revisions scope={scope}/>}
    {result && !result.ok && <p className={css.warning} role="alert">{result.issues[0]?.reason}</p>}
    {!validDay(day) && <p className={css.warning}>Renseignez une date de prix valide.</p>}
    {notice && <p role="status" className={pending ? css.warning : css.good}>{notice}</p>}
    {!scope.canSave && <p role="status">Enregistrements suspendus. Consultation seule.</p>}
    {(tab !== 'history' || pending) && <div className={css.actions}>
      <p><BadgeCheck size={16}/>Étude interne · devis inchangé</p>
      <button type="button" className={css.primary} disabled={busy || !scope.canSave ||
        (!pending && (!study || !validDay(day) || !!unchanged))} onClick={() => {
          const draft = pending ?? prepareSave(scope, day, lines as TceLine[]);
          if (draft) save(draft);
        }}><Save size={17}/>{busy ? 'Enregistrement…' : pending ? 'Vérifier l’enregistrement' : 'Figer cette étude'}</button>
    </div>}
  </div>;
}

export default function ProjectTce({ projectId, organizationId }: { projectId: string; organizationId: string }) {
  const state = usePrivateStudy(projectId, organizationId, tceService);
  const { scope } = state;
  if (!scope) return null;
  return <section className={css.root} aria-label="Chiffrage TCE">
    <button className={css.opener} type="button" aria-expanded={state.expanded} onClick={state.toggle}>
      <Calculator size={23}/><span><strong>Chiffrage TCE</strong>
        <small>Quantités, achats et temps de pose</small></span><ChevronDown size={19}/>
    </button>
    {state.expanded && (scope.bim.latest === null
      ? <p className={css.body}>Confirmez la cote dans Plans → Maquette BIM pour ouvrir les quantités.</p>
      : <CostSheet key={[state.pending?.p_expected_revision ?? scope.revision, scope.bimRevision, scope.quote.fingerprint].join('/')}
        scope={scope} busy={state.busy} notice={state.notice} pending={state.pending} save={state.save}/>)}
  </section>;
}
