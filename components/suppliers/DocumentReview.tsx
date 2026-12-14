'use client';

import { useState } from 'react';
import { BadgeCheck, ChevronRight, FileText } from 'lucide-react';
import { formatCents } from '@/lib/money';
import { detailFor, type SupplierCode, type SupplierDocument } from '@/lib/suppliers/calcul';
import { prepareApproval, type SupplierFile, type SupplierRequest, type SupplierWorkspace } from '@/lib/suppliers/workspace';
import { SourcePage } from './SourcePage';
import css from './ProjectSuppliers.module.css';

export const kindName = { offer: 'Offre', invoice: 'Facture', credit: 'Avoir' };
export const day = (date: string) => date.slice(0, 10).split('-').reverse().join('/');
export const pack = (d: SupplierDocument) => d.unit === 'each' ? d.count + ' unités' :
  d.count + (d.count === 1 ? ' boîte de ' : ' boîtes de ') + d.pack;

type Common = {
  scope: SupplierWorkspace;
  selected: SupplierCode;
  choose: (code: SupplierCode) => void;
  busy: boolean;
  save: (request: SupplierRequest) => void;
};

function CheckFile({ scope, file, busy, save, choose }: Omit<Common, 'selected'> & { file: SupplierFile }) {
  const [verified, check] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [amount, setAmount] = useState('');
  const [units, setUnits] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const d = file.document;
  const approval = scope.history.find(h => h.code === d.code);
  const blocked = d.kind === 'credit' && !scope.history.some(h => h.code === 'F');
  const draft = verified ? prepareApproval(scope, d.code, { confirmed, amount, units }, requestId) : null;
  const res = detailFor(d);
  if (!res.ok) return <p role="alert">Totaux en désaccord. Validation indisponible.</p>;
  const calc = res.value;
  return <article className={css.check} tabIndex={-1}>
    <div>
      <small className={css.teal}>{kindName[d.kind]} {d.number} · {day(d.date)}</small>
      <h4>{d.supplier}</h4>
      <p>{d.reference} · {d.product === 'EL-01' ? 'Interrupteur blanc encastré 10 AX' : 'Interrupteur extérieur IP55 en saillie'}</p>
      {d.related && <small>Rattaché à {d.related}</small>}
    </div>
    <dl className={css.sums}>
      <div><dt>{pack(d)} à {formatCents(d.unitCents)}</dt><dd>{formatCents(calc.grossCents)}</dd></div>
      <div><dt>Remise de {(d.discountBps / 100).toLocaleString('fr-FR')} %</dt><dd>− {formatCents(calc.discountCents)}</dd></div>
      <div><dt>Transport</dt><dd>{formatCents(calc.freightCents)}</dd></div>
      <div><dt>Total HT de la pièce</dt><dd>{formatCents(calc.htCents)}</dd></div>
      <div><dt>TVA de 20 %</dt><dd>{formatCents(calc.vatCents)}</dd></div>
      <div><dt>Total TTC</dt><dd>{formatCents(calc.ttcCents)}</dd></div>
    </dl>
    {d.kind === 'credit' && <p>Le montant de l’avoir est à déduire une seule fois de la facture.</p>}
    <SourcePage file={file} checked={check}/>
    {approval ? <p className={css.teal}><BadgeCheck size={18}/> Validation n° {approval.revision} consignée. Pièce en lecture seule.</p>
      : blocked ? <div className={css.callout}>
        <p>Validez d’abord la facture {d.related} pour lui rattacher l’avoir.</p>
        <button type="button" disabled={busy} onClick={() => choose('F')}>Voir la facture</button></div>
      : scope.canSave && <form className={css.form} onSubmit={event => {
        event.preventDefault();
        if (draft && !busy) save(draft);
      }}>
        {d.uncertain && <label>Prix unitaire HT à relire sur le PDF (€)
          <input type="text" inputMode="decimal" autoComplete="off" disabled={busy} value={amount} maxLength={8}
            placeholder="0,00" onChange={event => setAmount(event.target.value)} />
          <small>Saisissez les deux décimales de la ligne {file.origins.unitCents.line}.</small>
        </label>}
        {d.kind !== 'offer' && <label>{d.kind === 'credit' ? 'Unités retournées' : 'Unités réceptionnées'}
          <input type="text" inputMode="numeric" autoComplete="off" disabled={busy} value={units} maxLength={5}
            onChange={event => setUnits(event.target.value)} />
          <small>Comptez les unités, en nombre positif. Une boîte en contient {d.pack}.</small>
        </label>}
        <label className={css.tick}>
          <input type="checkbox" checked={confirmed} disabled={!verified || busy}
            onChange={event => confirm(event.target.checked)} />
          J’ai vérifié la pièce et son rapprochement.
        </label>
        {confirmed && verified && !draft && <p className={css.warn} role="alert">
          La saisie diffère du justificatif. Laissez cette pièce en attente si un doute persiste.
        </p>}
        <button className={css.primary} disabled={!draft || busy} type="submit"><BadgeCheck size={18}/>
          {busy ? 'Enregistrement…' : 'Valider ' + d.number}</button>
        <small>{d.kind === 'offer' ? 'La validation conservera ce prix sans passer de commande.' :
          'Rapprochement interne uniquement, sans paiement ni écriture de stock.'}</small>
      </form>}
  </article>;
}

export function DocumentReview(props: Common) {
  const { scope, selected, choose, busy } = props;
  const file = scope.files.find(f => f.code === selected)!;
  return <div className={css.review}>
    <div className={css.list}>
      {scope.files.map(({ document: d }) => {
        const done = scope.history.some(h => h.code === d.code);
        return <button type="button" key={d.code} onClick={() => choose(d.code)} aria-pressed={selected === d.code}
          disabled={busy} aria-label={kindName[d.kind] + ' ' + d.number}>
          {done ? <BadgeCheck className={css.teal} size={19}/> : <FileText size={19}/>}
          <span><strong>{kindName[d.kind]} {d.number}</strong><small>{d.supplier} · {day(d.date)}</small>
            <small className={done ? css.teal : css.warn}>{done ? 'Validé' + (d.kind === 'credit' ? '' : 'e') : d.uncertain ? 'Prix à relire' : 'À vérifier'}</small></span>
          <ChevronRight size={17}/>
        </button>;
      })}
      <p>Seules les pièces d’exercice autorisées sont proposées. Toute pièce en quarantaine reste hors calcul.</p>
    </div>
    <CheckFile key={[selected, scope.fingerprint, scope.revision, scope.canSave].join('/')}
      file={file} scope={scope} busy={busy} choose={choose} save={props.save}/>
  </div>;
}
