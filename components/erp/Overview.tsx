import { useState } from 'react';
import { ArrowRight, Check, Clock, FileText, Info } from 'lucide-react';
import { formatCents } from '@/lib/money';
import { checkpoint, duration, movements, type Panel } from '@/lib/erp/guidance';
import type { SiteEvent, SiteTaskCode } from '@/lib/erp/calcul';
import type { ErpSite } from '@/lib/erp/workspace';
import css from './ProjectErp.module.css';

const codes: SiteTaskCode[] = ['GO-01', 'DB-01', 'EL-01'];
const titles = { 'GO-01': 'Film sous dalle', 'DB-01': 'Doublage sud', 'EL-01': 'Appareillages' };
const signed = (cents: number) => (cents > 0 ? '+' : '') + formatCents(cents);

export function Overview({ site, go }: { site: ErpSite; go: (panel: Panel) => void }) {
  const { state } = site;
  const { soldCents, budgetCents, actualCents, closed, contributionDirectCents: contribution } = state;
  const next = checkpoint(site);
  return <div className={css.stack}>
    <div className={css.banner}>
      <div><small>Vendu HT</small><strong>{formatCents(soldCents)}</strong></div>
      <div><small>Coût prévu</small><strong>{formatCents(budgetCents)}</strong></div>
      <div><small>Coût constaté</small><strong>{formatCents(actualCents)}</strong></div>
    </div>
    <div className={css.split}>
      <section className={css.box}>
        <div className={css.pair}><h4>Coûts par tâche</h4>
          <span className={css.tag}>{closed ? '3 tâches terminées' : '2 sur 3 terminées'}</span>
        </div>
        <small>Coût constaté par rapport au budget de chaque tâche</small>
        {codes.map(code => {
          const t = state.tasks[code];
          const high = t.varianceCents > 0;
          const budgetShare = 100 * t.budgetCents / Math.max(t.budgetCents, t.actualCents);
          const actualShare = 100 * t.actualCents / Math.max(t.budgetCents, t.actualCents);
          return <div key={code} className={css.task}>
            <div className={css.pair}>
              <strong>{titles[code]}</strong>
              {t.status === 'closed'
                ? <span className={high ? css.warn : css.good}>{signed(t.varianceCents)}</span>
                : <span className={css.tag}>En cours</span>}
            </div>
            <div className={css.bar} aria-hidden="true">
              <span style={{ width: actualShare + '%' }} />
              {high && <i style={{ left: budgetShare + '%' }} />}
            </div>
            <div className={css.pair}>
              <small>{formatCents(t.actualCents)} sur {formatCents(t.budgetCents)}</small>
              <small>Vendu {formatCents(t.soldCents)}</small>
            </div>
            {t.contributionDirectCents !== null &&
              <div className={css.pair}><small>Contribution directe</small><strong>{formatCents(t.contributionDirectCents)}</strong></div>}
          </div>;
        })}
        <details className={css.details}>
          <summary>Retrouver les pièces et les heures</summary>
          <p>GO-01 · 69,12 m². BL-GO 115,20 € et 3 h de pose à 42 €/h, soit 241,20 €.</p>
          <p>DB-01 · 16 m² au devis. BL-DB 149,40 € et 9 h à 42 €/h, soit 527,40 €.</p>
          <p>EL-01 · {state.requirements.required} points. {duration(state.times.totalMinutes)} de pose et {state.stock.netIssued} mécanismes imputés.</p>
          <p>Le prix de vente de 100 €/m² du film est à contrôler. Les valeurs d’exercice ne constituent pas une référence de prix.</p>
        </details>
      </section>
      <div className={css.stack}>
        <section className={css.callout}>
          <small>{closed ? 'Exécution clôturée' : 'Prochaine étape · EL-01'}</small>
          <h4>{closed ? 'Trois tâches rapprochées' : next.missing[0] ?? 'Pièces complètes'}</h4>
          {closed && contribution !== null
            ? <>
              <div><small>Contribution directe</small><strong className={css.contribution}>{formatCents(contribution)}</strong></div>
              <span className={state.varianceCents > 0 ? css.warn : css.good}>Écart de coût · {signed(state.varianceCents)}</span>
              <p>Vente moins coûts directs. Frais généraux et fiscalité exclus.</p>
            </>
            : <p>{next.missing.length ? 'Les coûts sont partiels. Retrouvez les pièces restantes dans Clôture.'
              : 'Vérifiez les coûts avec vos pièces puis confirmez la clôture.'}</p>}
          <button type="button" className={css.primary} onClick={() => go(next.panel)}>{next.label}<ArrowRight size={16} /></button>
        </section>
        <section className={css.box}>
          <h4><Clock size={17} />Pose des appareillages</h4>
          <div className={css.pair}><span>Temps des équipiers</span><strong>{duration(state.times.totalMinutes)}</strong></div>
          <div className={css.pair}><span>Sortie nette</span><strong>{state.stock.netIssued} / {state.requirements.required} u</strong></div>
          <div className={css.pair}><span>Commande</span><strong>{formatCents(state.committedCents)}</strong></div>
          <small>Le montant commandé reste séparé du coût constaté.</small>
        </section>
        <div className={css.hint}><Info size={16} /><span>Vente initiale 8 397,00 €.
          {state.approvedChange ? ' AV-01 approuvé · +50,00 €.' : ' Aucun avenant appliqué.'} Le devis accepté reste intact.</span></div>
      </div>
    </div>
  </div>;
}

function explain(event: SiteEvent): string {
  switch (event.action) {
    case 'schedule': return 'Équipe A + B et perceuse · ' + (event.payload.day.endsWith('11') ? '11' : '14') +
      ' déc. à ' + duration(event.payload.start);
    case 'time':
    case 'correct': {
      const reason = event.action === 'correct' ? 'Correction · ' + event.payload.reason : 'Pointage';
      return reason + ' · Équipier ' + event.payload.worker + ' · ' + duration(event.payload.minutes) +
        ' à ' + formatCents(event.hourlyCents!) + '/h';
    }
    case 'approve': return 'Avenant AV-01 · +2 points · +50,00 € HT';
    case 'order': return 'Commande BC-01 · 30 unités · 136,80 € HT';
    case 'receive': return 'Réception BR-01 · 30 unités';
    case 'document': return 'Pièce validée · ' + event.payload.document;
    case 'close': return 'Clôture des trois tâches';
    case 'simulate': return 'Accord et simulation Central BTP · Aucun envoi';
    case 'count': return 'Inventaire IC-01 · ' + event.payload.quantity + ' unités au dépôt';
    default: return movements[event.action] + ' · ' + event.payload.quantity + ' unités';
  }
}

const date = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'medium' });

export function Journal({ site }: { site: ErpSite }) {
  const [offset, setOffset] = useState(0);
  const size = 10;
  const end = site.events.length - offset;
  const rows = site.events.slice(Math.max(0, end - size), end).reverse();
  return <section className={css.box}>
    <div className={css.pair}>
      <h4><FileText size={19} />Journal du chantier</h4><span className={css.tag}>Heure de Paris</span>
    </div>
    <p>Les opérations sont classées de la plus récente à la plus ancienne. Une correction remplace la durée dans le bilan.</p>
    {!rows.length && <p>Aucune opération sur la pose des appareillages.</p>}
    <ol className={css.history}>
      {rows.map(event => <li key={event.requestId}>
        <span className={css.index}>{event.revision}</span>
        <span><strong>{explain(event)}</strong><small>Enregistré le <time dateTime={event.createdAt}>{date.format(new Date(event.createdAt))}</time></small></span>
        <Check size={17} aria-label="Vérifié" />
      </li>)}
    </ol>
    {site.revision > size && <div className={css.pair}>
      <button type="button" disabled={offset === 0} onClick={() => setOffset(offset - size)}>Plus récentes</button>
      <button type="button" disabled={end <= size} onClick={() => setOffset(offset + size)}>Plus anciennes</button>
    </div>}
  </section>;
}
