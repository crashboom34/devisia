'use client';

import { useEffect, useState } from 'react';
import { CheckCircle, ClipboardCheck, FileCheck, ShieldCheck } from 'lucide-react';
import { formatCents } from '@/lib/money';
import { checkpoint } from '@/lib/erp/guidance';
import { previewCentral, simulateCentral, type CentralMessage } from '@/lib/erp/central';
import type { Controls } from './ProjectErp';
import css from './ProjectErp.module.css';

function Exchange({ site, commit }: Controls) {
  const { closeRevision, simulated, stock } = site.state;
  const [message, show] = useState<CentralMessage | null>(null);
  const [consent, agree] = useState(false);
  const [reply, explain] = useState('');
  const [busy, checking] = useState(false);
  const installed = stock.netIssued;
  const { projectId } = site;
  useEffect(() => {
    if (!closeRevision) return;
    let valid = true;
    void previewCentral({ projectId, revision: closeRevision, installed })
      .then(value => { if (valid) show(value); })
      .catch(() => { if (valid) explain('Message indisponible.'); });
    return () => { valid = false; };
  }, [projectId, closeRevision, installed]);
  async function simulate() {
    if (!message || !closeRevision || !consent || busy) return;
    checking(true);
    try {
      const result = await simulateCentral({ projectId, revision: closeRevision, installed },
        message, consent, simulated ? site.transferId : null);
      if (result.repeated) {
        explain('Message déjà traité. Aucune nouvelle écriture.');
        agree(false);
      } else {
        commit({ action: 'simulate', payload: { transferId: result.transferId, consent: true } });
      }
    } catch { explain('Message invalide. Vérifiez la clôture.'); }
    finally { checking(false); }
  }
  return <section className={css.box}>
    <h4><ShieldCheck size={19} />Central BTP · Simulation</h4>
    <p>Aperçu du contrat local v1. Aucune connexion externe. Aucune pièce, identité ou donnée de prix.</p>
    {message && message.transferId === site.transferId && <>
      <div className={css.trace}>
        <strong>Clôture n° {closeRevision} · {message.kind}</strong>
        {message.lines.map(line => <span className={css.pair} key={line.code}>
          <span>{line.code}</span>
          <strong>{line.quantity.replace('.', ',')} {line.unit === 'm2' ? 'm²' : 'u'}</strong>
        </span>)}
        <small>Référence · {message.transferId.slice(0, 16)}…</small>
      </div>
      <details className={css.details}><summary>Voir le message exact</summary>
        <pre>{JSON.stringify(message, null, 2)}</pre>
      </details>
      {simulated && <strong className={css.good}>Simulation enregistrée · Aucun envoi externe</strong>}
      <label className={css.check}>
        <input type="checkbox" checked={consent} onChange={event => { agree(event.target.checked); explain(''); }} />
        <span>J’autorise cette simulation locale uniquement.</span>
      </label>
      <button disabled={!consent || busy} type="button" className={css.primary} onClick={() => void simulate()}>
        {simulated ? 'Rejouer le même message' : 'Simuler la réception locale'}
      </button>
    </>}
    {reply && <div role="status">{reply}</div>}
  </section>;
}

function Proof({ site, commit }: Controls) {
  const { stock, times, requirements, documents } = site.state;
  const [checked, confirm] = useState(false);
  const invoice = !documents.invoice;
  const number = invoice ? 'FA-01' : 'BT-01';
  const canCheck = invoice ? !!stock.received :
    !!times.A && !!times.B && stock.netIssued === requirements.required && stock.reserved === 0;
  if (documents.workTicket) return <div className={css.hint}><CheckCircle size={17} />Les deux pièces sont validées.</div>;
  return <section className={css.box}>
    <h4><FileCheck size={19} />{invoice ? 'Facture FA-01' : 'Bon de travaux BT-01'}</h4>
    {invoice ? <>
      <p>30 mécanismes à 4,56 € · 136,80 € HT</p>
      <small>Bon BR-01 · Seules les sorties nettes entrent dans le coût du chantier. L’achat reste séparé.</small>
    </> : <>
      <p>{requirements.required} points · Fixations et petit outillage</p>
      <div className={css.pair}><span>Fixations · 0,24 €/point</span><strong>{formatCents(requirements.required * 24)}</strong></div>
      <div className={css.pair}><span>Outillage · 0,26 €/point</span><strong>{formatCents(requirements.required * 26)}</strong></div>
      <small>La validation fige les quantités et le choix d’avenant. Vous pouvez encore corriger les heures avant clôture.</small>
    </>}
    {canCheck && site.controls.review ? <>
      <label className={css.check}><input type="checkbox" checked={checked} onChange={e => confirm(e.target.checked)} />
        <span>J’ai vérifié la pièce d’exercice {number}.</span>
      </label>
      <button className={css.primary} type="button" disabled={!checked} onClick={() =>
        commit({ action: 'document', payload: { document: number } })}>Valider {number}</button>
    </> : <p className={css.warn}>{!site.controls.review ? 'Validation suspendue.' :
      invoice ? 'Réceptionnez la commande au dépôt.' : 'Vérifiez les deux pointages, la quantité posée et le solde réservé.'}</p>}
  </section>;
}

export default function Review({ site, commit }: Controls) {
  const { state } = site;
  const { missing } = checkpoint(site);
  const [checked, confirm] = useState(false);
  const canClose = !state.closed && site.controls.review && !missing.length;
  const work = state.tasks['EL-01'];
  return <div className={css.panes}>
    <div className={css.stack}>
      <section className={css.box}>
        <h4><ClipboardCheck size={19} />{state.closed ? 'Chantier clôturé' : 'Coûts à vérifier'}</h4>
        <div className={css.pair}><span>Film et doublage</span><strong>768,60 €</strong></div>
        <div className={css.pair}><span>Appareillages</span><strong>{formatCents(work.actualCents)}</strong></div>
        <div className={css.trace}>
          <small>Mécanismes · {state.stock.netIssued} × 4,56 €</small>
          <small>Temps de pose · {formatCents(state.times.costCents)}</small>
          <small>Fixations et outillage · {state.documents.workTicket ? formatCents(state.requirements.required * 50) : 'À justifier'}</small>
        </div>
        <div className={css.total}><span>Coût direct</span><strong>{formatCents(state.actualCents)}</strong></div>
        <div className={css.pair}><span>Budget {state.approvedChange ? 'avec avenant' : 'initial'}</span><strong>{formatCents(state.budgetCents)}</strong></div>
        <div className={css.pair}><span>Vente HT</span><strong>{formatCents(state.soldCents)}</strong></div>
        {state.contributionDirectCents !== null && <>
          <div className={css.total}><span>Contribution directe</span><strong>{formatCents(state.contributionDirectCents)}</strong></div>
          <small>Hors frais généraux et fiscalité. Le prix d’exercice du film sous dalle reste à contrôler.</small>
        </>}
        {!!missing.length && <div className={css.hint}>
          <div><strong>Clôture en attente</strong>
            <ul>{missing.map(item => <li key={item}>{item}</li>)}</ul>
          </div>
        </div>}
      </section>
      {!state.closed && <div className={css.box}>
        {canClose && <label className={css.check}><input type="checkbox" checked={checked}
          onChange={e => confirm(e.target.checked)} />
          <span>Je confirme les heures, les coûts et la fin de la pose. La clôture fige cette étude.</span>
        </label>}
        <button type="button" disabled={!canClose || !checked} className={css.primary}
          onClick={() => commit({ action: 'close', payload: { confirmed: true } })}>Clôturer l’étude</button>
        {!site.controls.review && <small>Clôture en consultation seule.</small>}
      </div>}
    </div>
    {state.closed ? site.controls.central ? <Exchange site={site} commit={commit} /> :
      <p className={css.hint}>Les opérations et les justificatifs restent consultables dans le journal.</p>
      : <Proof site={site} commit={commit} />}
  </div>;
}
