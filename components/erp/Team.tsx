'use client';

import { useState } from 'react';
import { CalendarDays, Clock, Users, WifiOff, Wrench } from 'lucide-react';
import { laborCostCents } from '@/lib/job-costing';
import { formatCents } from '@/lib/money';
import { previewSiteAction, type SiteDay, type SiteDecision } from '@/lib/erp/calcul';
import { duration, whole } from '@/lib/erp/guidance';
import type { OfflineTime, TimeTicket, WorkerCode } from '@/lib/erp/workspace';
import type { Controls } from './ProjectErp';
import css from './ProjectErp.module.css';

const dates: Record<SiteDay, string> = { '2026-12-11': 'Vendredi 11 décembre', '2026-12-14': 'Lundi 14 décembre' };
const workers = ['A', 'B'] as const;
const startOptions = Array.from({ length: 15 }, (_, i) => 420 + 30 * i);
const reasons = { pause: 'Pause non déduite', oubli: 'Temps oublié', erreur: 'Erreur de saisie' };

function TimeInput({ value, change }: { value: string; change: (v: string) => void }) {
  const valid = whole(value, 1, 240) !== null;
  return <div className={css.timeInput}>
    <label>Durée en minutes
      <input inputMode="numeric" autoComplete="off" maxLength={3} value={value}
        aria-invalid={!!value && !valid} placeholder="180" onChange={event => change(event.target.value)} />
    </label>
    <div className={css.quick}>
      {[60, 120, 180, 240].map(n => <button key={n} type="button" aria-pressed={value === String(n)}
        onClick={() => change(String(n))}>{duration(n)}</button>)}
    </div>
    {!valid && <small>De 1 à 240 minutes sur ce créneau.</small>}
  </div>;
}

function RecordTime({ site, commit }: Controls) {
  const { currentSlot: slot, times } = site.state;
  const [worker, pick] = useState<WorkerCode>(times.A && !times.B ? 'B' : 'A');
  const [time, setTime] = useState('');
  const [reason, setReason] = useState<keyof typeof reasons | ''>('');
  if (!slot) return null;
  const previous = times[worker];
  const minutes = whole(time, 1, 240);
  const fields = { day: slot.day, worker, minutes: minutes ?? 0 };
  const action: SiteDecision | null = !minutes ? null : previous
    ? reason && previous.minutes !== minutes ? { action: 'correct', payload: { ...fields, reason } } : null
    : { action: 'time', payload: fields };
  const preview = action && previewSiteAction(site.events, action);
  const rate = preview?.ok ? preview.expectedHourlyCents : null;
  return <form className={css.box} onSubmit={event => {
    event.preventDefault();
    if (action && preview?.ok) commit(action);
  }}>
    <h4><Clock size={19} />Pointer la pose</h4>
    <small>{dates[slot.day]} · {duration(slot.start)} – {duration(slot.end)}</small>
    <div className={css.segment} role="group" aria-label="Personne à pointer">
      {workers.map(code => <button type="button" key={code} aria-pressed={code === worker}
        onClick={() => { pick(code); setTime(''); setReason(''); }}>Équipier {code}</button>)}
    </div>
    {previous && <div className={css.trace}>
      <strong>Déjà saisi · {duration(previous.minutes)}</strong>
      <small>La correction remplace la durée. L’ancienne saisie reste au journal.</small>
    </div>}
    <TimeInput value={time} change={setTime} />
    {previous && <label>Motif de correction
      <select value={reason} onChange={e => setReason(e.target.value as keyof typeof reasons | '')}>
        <option value="">Choisir un motif</option>
        {Object.entries(reasons).map(([v, label]) => <option value={v} key={v}>{label}</option>)}
      </select>
    </label>}
    {minutes && previous?.minutes === minutes && <small>La durée est déjà de {duration(minutes)}. Aucune correction à enregistrer.</small>}
    {minutes && rate !== null && <div className={css.pair} aria-live="polite">
      <small>{duration(minutes)} à {formatCents(rate)}/h</small><strong>{formatCents(laborCostCents(minutes, rate))}</strong>
    </div>}
    <button className={css.primary} disabled={!preview?.ok} type="submit">
      {previous ? 'Corriger la durée' : 'Valider le pointage'}
    </button>
    <small>Le taux est celui du jour travaillé. Pour pointer sans réseau, laissez l’onglet ouvert.</small>
  </form>;
}

export function Team({ site, commit }: Controls) {
  const { times, currentSlot: slot, closed, approvedChange } = site.state;
  const [day, selectDay] = useState<SiteDay>(slot?.day ?? '2026-12-11');
  const [start, selectStart] = useState(slot?.start ?? 480);
  const editable = !closed && !times.A && !times.B && site.controls.plan;
  return <div className={[css.panes, css.crew].join(' ')}>
    <div className={css.stack}>
      <section className={css.box}>
        <h4><CalendarDays size={19} />Pose des appareillages</h4>
        <div className={css.pair}><span>EL-01 · {approvedChange ? 23 : 21} points</span>
          <strong className={slot ? css.good : css.warn}>{slot ? 'Planifié' : 'À planifier'}</strong></div>
        {editable && <div className={css.planFields}>
          <label>Jour travaillé<select value={day} onChange={e => selectDay(e.target.value as SiteDay)}>
            {Object.entries(dates).map(([k, v]) => <option value={k} key={k}>{v}</option>)}
          </select></label>
          <label>Début<select value={start} onChange={e => selectStart(Number(e.target.value))}>
            {startOptions.map(t => <option value={t} key={t}>{duration(t)}</option>)}
          </select></label>
        </div>}
        <div className={css.pair}><strong>{dates[day]}</strong><span>{duration(start)} – {duration(start + 240)}</span></div>
        <div className={css.timeline} aria-hidden="true">
          <div className={css.scale}><span>7 h</span><span>10 h</span><span>13 h</span><span>16 h</span><span>18 h</span></div>
          <div className={css.track}><span style={{ left: (start - 420) * 100 / 660 + '%', width: 240 * 100 / 660 + '%' }} /></div>
        </div>
        <small className={css.resources}>
          <span><Users size={16} />Équipe A + B</span><span><Wrench size={15} />Perceuse P-01</span>
        </small>
        {editable && <button className={css.primary} type="button" disabled={day === slot?.day && start === slot?.start}
          onClick={() => commit({ action: 'schedule', payload: { day, start } })}>
          {slot ? 'Déplacer le créneau' : 'Planifier les 4 heures'}
        </button>}
        {slot && !editable && <small>Le créneau reste lié aux pointages de cette équipe.</small>}
        {slot && (day !== slot.day || start !== slot.start) &&
          <small className={css.warn}>Créneau enregistré · {dates[slot.day]}, {duration(slot.start)}. Validez le déplacement avant de pointer.</small>}
      </section>
      <section className={css.box}>
        <div className={css.pair}><h4>Temps de pose</h4><strong>{duration(times.totalMinutes)}</strong></div>
        {workers.map(code => {
          const entry = times[code];
          return <div className={css.pair} key={code}>
            <span>Équipier {code}{entry && <small>{formatCents(entry.hourlyCents)}/h{entry.correctionCount ? ' · Corrigé' : ''}</small>}</span>
            <strong>{entry ? duration(entry.minutes) + ' · ' + formatCents(entry.costCents) : 'À pointer'}</strong>
          </div>;
        })}
        <div className={css.total}><span>Coût de pose</span><strong>{formatCents(times.costCents)}</strong></div>
        <small>Temps prévu pour {approvedChange ? '23 points · 5 h 45' : '21 points · 5 h 15'}. Le cumul additionne les durées des deux équipiers.</small>
      </section>
    </div>
    <div className={css.stack}>
      {slot && !closed && site.controls.time && day === slot.day && start === slot.start && <RecordTime site={site} commit={commit} />}
      {!slot && <div className={css.hint}>Réservez l’équipe et la perceuse pour ouvrir le pointage. Le serveur vérifie les autres affectations.</div>}
      {!closed && ((!times.A && !times.B && !site.controls.plan) || (slot && !site.controls.time)) && <div className={css.hint}>Planning ou pointage en consultation seule.</div>}
      <section className={css.box}>
        <div className={css.pair}><h4>Avenant AV-01</h4><strong className={approvedChange ? css.good : css.warn}>
          {approvedChange ? 'Approuvé' : closed || site.state.documents.workTicket ? 'Non retenu' : 'En attente'}
        </strong></div>
        <p>2 points en plus · +50,00 € de vente HT</p>
        <small>Coût prévu +33,60 € dont 30 minutes supplémentaires. Le devis accepté reste à 21 points.</small>
        {!approvedChange && !closed && !site.state.documents.workTicket && site.controls.review &&
          <button type="button" onClick={() => commit({ action: 'approve', payload: { document: 'AV-01' } })}>
            Approuver l’avenant
          </button>}
      </section>
    </div>
  </div>;
}

interface OfflineProps {
  slip: { ticket: TimeTicket; draft: OfflineTime | null; phase: 'offline' | 'checking' | 'ready' };
  keep: (entry: OfflineTime) => void;
  possible: boolean;
  send: () => void;
  discard: () => void;
}

export function OfflinePanel({ slip, keep, possible, send, discard }: OfflineProps) {
  const { ticket, draft, phase } = slip;
  const [worker, choose] = useState(ticket.workers[0]);
  const [time, setTime] = useState('');
  const minutes = whole(time, 1, 240);
  return <div className={css.offline}>
    <h3><WifiOff size={20} /> {phase === 'offline' ? 'Pointage hors connexion' : 'Reprise du pointage'}</h3>
    <p>EL-01 · {dates[ticket.day as SiteDay]} · Pose des appareillages</p>
    {!draft && phase === 'offline' && <>
      <label>Personne à pointer
        <select value={worker} onChange={e => choose(e.target.value as WorkerCode)}>
          {ticket.workers.map(w => <option key={w} value={w}>Équipier {w}</option>)}
        </select>
      </label>
      <TimeInput value={time} change={setTime} />
      <button type="button" className={css.primary} disabled={!minutes} onClick={() => minutes &&
        keep({ worker, minutes, requestId: crypto.randomUUID() })}>Garder dans cet onglet</button>
    </>}
    {draft && <div className={css.trace} role="status">
      <strong>Équipier {draft.worker} · {duration(draft.minutes)}</strong>
      <small>En attente · Aucun pointage envoyé</small>
    </div>}
    {phase === 'checking' && <p>Vérification de la session et des droits…</p>}
    {phase === 'ready' && (possible
      ? <button className={css.primary} type="button" onClick={send}>Envoyer ce pointage</button>
      : <p className={css.warn}>Le dossier a changé. Vérifiez le journal et saisissez à nouveau la durée.</p>)}
    <small>Une seule saisie en mémoire, pendant 15 minutes après la coupure. Restez sur ce dossier. Quitter ou recharger la page efface la saisie.</small>
    {phase === 'ready' && <button type="button" onClick={discard}>{possible ? 'Écarter la saisie' : 'Retour au chantier'}</button>}
  </div>;
}
