'use client';

import { useState } from 'react';
import { ArrowDownToLine, Boxes, Check, Package } from 'lucide-react';
import { formatCents } from '@/lib/money';
import { movementBounds, movements, nextMovement, whole, type Movement } from '@/lib/erp/guidance';
import type { Controls } from './ProjectErp';
import css from './ProjectErp.module.css';

const descriptions: Record<Movement, string> = {
  reserve: 'Mettre de côté au dépôt. Le coût du chantier ne change pas.',
  release: 'Remettre des unités réservées à disposition des autres chantiers.',
  issue: 'Affecter au chantier les unités sorties du dépôt. Elles quittent la réservation.',
  return: 'Rentrer les unités non utilisées au dépôt et réduire le coût du chantier.',
  count: 'Compter les mécanismes au dépôt, y compris les unités réservées. Une différence bloque la validation.',
};

function MovementForm({ site, commit }: Controls) {
  const limits = movementBounds(site);
  const choices = (Object.keys(movements) as Movement[]).filter(key => limits[key] > 0);
  const next = nextMovement(site);
  const [action, select] = useState<Movement>(next?.action ?? choices[0]);
  const [text, enter] = useState(next && next.action !== 'count' ? String(next.quantity) : '');
  const counting = action === 'count';
  const quantity = whole(text, counting ? 0 : 1, limits[action]);
  const mismatch = counting && quantity !== null && quantity !== site.stock.physical;
  if (!choices.length) return <div className={css.hint}>Aucun mouvement disponible pour le moment.</div>;
  const direction = action === 'issue' ? 1 : action === 'return' ? -1 : 0;
  const after = site.state.stock.netIssued + (quantity ?? 0) * direction;
  const delta = after - site.state.requirements.required;
  return <form className={css.box} onSubmit={event => {
    event.preventDefault();
    if (quantity !== null && !mismatch) commit({ action, payload: { quantity } });
  }}>
    <h4><ArrowDownToLine size={18} />Mouvement au dépôt</h4>
    <div className={css.segment} role="group" aria-label="Mouvement au dépôt">
      {choices.map(key => <button type="button" aria-pressed={action === key} key={key} onClick={() => {
        select(key);
        enter(key === next?.action && key !== 'count' ? String(next.quantity) : '');
      }}>{movements[key]}</button>)}
    </div>
    <p>{descriptions[action]}</p>
    <label>{counting ? 'Quantité comptée' : 'Nombre de mécanismes'}
      <input inputMode="numeric" autoComplete="off" maxLength={7} aria-invalid={!!text && (quantity === null || mismatch)}
        value={text} onChange={event => enter(event.target.value)} />
    </label>
    {!counting && <small>Maximum pour ce mouvement · {limits[action]} unités</small>}
    {text && quantity === null && <small className={css.warn}>Saisissez un nombre entier dans les limites du mouvement.</small>}
    {mismatch && <p className={css.warn}>Écart avec le dépôt. Recomptez avant de poursuivre.</p>}
    {direction !== 0 && quantity !== null && <div className={css.trace} aria-live="polite">
      <strong>Après mouvement · {after} sur le chantier</strong>
      <small>Coût des mécanismes · {formatCents(456 * after)}</small>
      {delta > 0 && <small className={css.warn}>{delta} à rendre si tous les points sont posés.</small>}
    </div>}
    <button type="submit" className={css.primary} disabled={quantity === null || mismatch}>
      {counting ? 'Valider l’inventaire' : movements[action] + ' les unités'}
    </button>
  </form>;
}

export default function Deposit({ site, commit }: Controls) {
  const { state, stock: company } = site;
  const { stock, requirements, committedCents } = state;
  const available = company.physical - company.reserved;
  const canAct = site.controls.stock && !state.closed;
  const local = [
    ['Commande · BC-01', stock.ordered], ['Réception · BR-01', stock.received],
    ['Réservé au chantier', stock.reserved], ['Sorties cumulées', stock.issued], ['Retours au dépôt', stock.returned],
  ] as const;
  return <div className={css.stack}>
    <div className={css.banner}>
      <div><small>Au dépôt</small><strong>{company.physical} u</strong></div>
      <div><small>Réservé</small><strong>{company.reserved} u</strong></div>
      <div><small>Disponible</small><strong className={css.good}>{available} u</strong></div>
    </div>
    <div className={[css.panes, css.material].join(' ')}>
      <div className={css.stack}>
        <section className={css.box}>
          <div className={css.pair}><h4><Boxes size={19} />Appareillages</h4>
            <span className={css.tag}>EL-01 · {requirements.required} points</span></div>
          <small>Mécanisme encastré · Coût de réception fixé à 4,56 € HT par unité</small>
          <div className={css.ledger}>
            {local.map(([label, n]) => <div className={css.pair} key={label}><span>{label}</span><strong>{n} u</strong></div>)}
          </div>
          <div className={css.total}><span>Sortie nette du chantier</span><strong>{stock.netIssued} u</strong></div>
          <div className={css.pair}>
            <span>{state.documents.invoice ? 'Mécanismes justifiés' : 'Coût provisoire des mécanismes'}</span>
            <strong>{formatCents(stock.netIssued * 456)}</strong>
          </div>
          <div className={css.bar} aria-label="Couverture du besoin" role="progressbar"
            aria-valuemin={0} aria-valuemax={requirements.required} aria-valuenow={Math.min(stock.netIssued, requirements.required)}>
            <span style={{ width: Math.min(100, 100 * stock.netIssued / requirements.required) + '%' }} />
          </div>
          {requirements.missing > 0 ? <p>{requirements.missing} unités à affecter</p>
            : requirements.excess > 0 ? <p className={css.warn}>{requirements.excess} unités en surplus à rendre</p>
            : <p className={css.good}>Quantité affectée conforme au besoin</p>}
          {stock.freshCount && stock.lastCount && <small className={css.good}>Inventaire IC-01 · {stock.lastCount.quantity} unités comptées au dépôt</small>}
        </section>
        <p>Le dépôt est commun à l’entreprise. Seules les sorties nettes de ce chantier lui sont imputées.</p>
      </div>
      <div className={css.stack}>
        {canAct && !stock.received && <section className={css.box}>
          <h4><Package size={19} />{stock.ordered ? 'Contrôler la réception' : 'Préparer la commande'}</h4>
          <div className={css.pair}><span>3 boîtes de 10</span><strong>136,80 € HT</strong></div>
          <p>Besoin de {requirements.required} unités. Les {30 - requirements.required} restantes pourront servir sur un autre chantier.</p>
          <small>{stock.ordered ? 'BR-01 · Les trois boîtes sont indiquées complètes sur le bon de réception fictif.'
            : 'BC-01 · Exercice interne. Aucun achat ni envoi au fournisseur.'}</small>
          <button type="button" className={css.primary} onClick={() => commit({
            action: stock.ordered ? 'receive' : 'order', payload: { quantity: 30 },
          })}>{stock.ordered ? 'Réceptionner les 30 unités' : 'Valider la commande fictive'}</button>
        </section>}
        {canAct && !!stock.received && !state.documents.workTicket && stock.freshCount &&
          !requirements.missing && !requirements.excess && !stock.reserved
          ? <div className={css.box}>
            <strong className={css.good}>Inventaire rapproché</strong>
            <p>Les quantités concordent. Vérifiez maintenant les pièces dans Clôture.</p>
            <details className={css.details}><summary>Modifier l’affectation</summary>
              <MovementForm site={site} commit={commit} />
            </details>
          </div>
          : canAct && !!stock.received && !(state.documents.workTicket && stock.freshCount) &&
            <MovementForm site={site} commit={commit} />}
        <div className={css.box}>
          <div className={css.pair}><h4>Engagé sur commande</h4><strong>{formatCents(committedCents)}</strong></div>
          <p>Le coût du chantier ne comprend que les sorties nettes. Réserver n’ajoute aucune dépense. Un retour au dépôt ne crée pas d’avoir.</p>
          {state.closed && <small className={css.good}><Check size={16} /> Mouvements clôturés</small>}
          {!state.closed && !site.controls.stock && <small>Stock en consultation seule.</small>}
          {!state.closed && available + stock.reserved < requirements.missing && !!stock.received &&
            <small className={css.warn}>Stock disponible insuffisant au dépôt.</small>}
        </div>
      </div>
    </div>
  </div>;
}
