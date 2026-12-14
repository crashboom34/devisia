'use client';

import { useRef, useState } from 'react';
import { BadgeCheck, Boxes, ChevronDown, ChevronRight, CircleAlert, FileCheck2, PackageOpen, Scale, Truck } from 'lucide-react';
import { formatCents } from '@/lib/money';
import { usePrivateStudy } from '@/lib/studies/use-private-study';
import { supplierService } from '@/lib/suppliers/api';
import { analysePurchases, compareOffers, detailFor, type SupplierCode, type SupplierDocument } from '@/lib/suppliers/calcul';
import type { SupplierWorkspace } from '@/lib/suppliers/workspace';
import { day, DocumentReview, kindName, pack } from './DocumentReview';
import css from './ProjectSuppliers.module.css';

type Panel = { scope: SupplierWorkspace; choose: (code: SupplierCode) => void };
const tabs = ['Offres', 'Pièces', 'Réception'] as const;
const fileFor = (scope: SupplierWorkspace, code: SupplierCode) => scope.files.find(file => file.code === code)!;
const pieceValue = (d: SupplierDocument) => d.kind === 'credit' ? -d.htCents : d.htCents;
const unitPrice = (value: number, quantity: number) =>
  (value / (100 * quantity)).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) + ' €';

function Compare({ scope, choose }: Panel) {
  const offers = scope.files.filter(f => f.document.kind === 'offer').map(f => f.document);
  const result = compareOffers(offers, scope.need.quantity);
  if (!result.ok || !result.value.offers.length) return <p role="alert">Aucune offre comparable.</p>;
  const preview = result.value;
  const waiting = preview.offers.some(x => !scope.history.some(r => r.code === x.code));
  return <>
    <div className={css.line}>
      <div><h4>Coût livré pour {scope.need.quantity} interrupteurs</h4>
        <p>Blanc, 10 AX, pose encastrée · remise et transport inclus</p></div>
      <span className={waiting ? css.warn : css.teal}>{waiting ? 'Aperçu à confirmer' : 'Deux offres vérifiées'}</span>
    </div>
    <div className={css.offers}>
      {preview.offers.map(offer => {
        const d = fileFor(scope, offer.code).document, detail = detailFor(d);
        if (!detail.ok) return null;
        const chosen = scope.history.some(h => h.code === d.code);
        return <article key={d.code} className={css.card} data-low={offer.code === preview.bestCode}>
          <div className={css.line}>
            <strong>{d.supplier}</strong>
            <small className={chosen ? css.teal : css.warn}>
              {chosen ? 'Vérifiée' : d.uncertain ? 'Prix à relire' : 'À vérifier'}</small>
          </div>
          <div className={css.cost}><strong>{formatCents(offer.htCents)} HT</strong>
            <span>{!offer.differenceCents ? 'Total le plus bas' : '+ ' + formatCents(offer.differenceCents)}</span></div>
          <p>{d.reference} · {pack(d)} à {formatCents(d.unitCents)}</p>
          <div className={css.cover} aria-hidden>{Array.from({ length: offer.covered }, (_, index) =>
            <i key={index} data-extra={index >= preview.need}/>)}</div>
          <small>{offer.covered} unités livrables · {offer.surplus ? offer.surplus + ' en surplus' : 'Besoin exact'}</small>
          <dl className={css.sums}>
            <div><dt>Après remise de {(d.discountBps / 100).toLocaleString('fr-FR')} %</dt>
              <dd>{formatCents(detail.value.discountedCents)}</dd></div>
            <div><dt>Transport</dt><dd>{formatCents(d.freightCents)}</dd></div>
            <div><dt>Par unité livrée</dt><dd>≈ {unitPrice(offer.htCents, offer.covered)}</dd></div>
          </dl>
          <button type="button" onClick={() => choose(d.code)}>
            {chosen ? 'Consulter ' : 'Vérifier '}{d.number}<ChevronRight size={17}/></button>
        </article>;
      })}
    </div>
    {preview.excluded.map(x => {
      const file = scope.files.find(f => f.code === x.documentCode);
      return file && <div key={file.code} className={css.callout}>
        <CircleAlert size={18}/><div>
          <strong>Hors comparaison · {file.document.reference}</strong>
          <p>La référence extérieure IP55 se fixe en saillie. Elle ne couvre pas le poste encastré EL-01.</p>
        </div><button type="button" onClick={() => choose(file.code)}>Voir {file.document.number}</button>
      </div>;
    })}
    <p>Le prix par unité livrée tient compte du colis entier. Aucune commande ne part de cet écran.</p>
  </>;
}

function Receipts({ scope, choose }: Panel) {
  const [supplier, filter] = useState('');
  const entries = scope.history.map(h => ({ document: fileFor(scope, h.code).document, received: h.received, sha256: h.sha256 }));
  const r = analysePurchases(entries, scope.need.quantity);
  if (!r.ok || r.value.excluded.length) return <p role="alert">Rapprochement incohérent. Vérifiez les justificatifs.</p>;
  const totals = r.value;
  const observations = totals.observations.map(row => fileFor(scope, row.documentCode).document);
  const names = Array.from(new Set(observations.map(d => d.supplier)));
  const movements = entries.filter(row => row.document.kind !== 'offer');
  return <>
    <div className={css.stats}>
      <div><small><Truck size={16}/>Réception nette</small><strong>{totals.received} / {totals.need}</strong>
        <small>{totals.missing === 1 ? '1 unité manquante' : totals.missing + ' unités manquantes'}</small></div>
      <div><small><FileCheck2 size={16}/>Facturé net HT</small>
        <strong>{movements.length ? formatCents(totals.engagedHtCents) : 'En attente'}</strong>
        <small>{movements.length ? formatCents(totals.engagedTtcCents) + ' TTC' : 'Aucune facture validée'}</small></div>
      <div><small><Boxes size={16}/>Prix conservés</small><strong>{observations.length}</strong><small>Offres et factures validées</small></div>
    </div>
    <div><h4>Livraisons et retours</h4><p>Le coût provient des factures moins les avoirs. Les quantités seules ne créent aucune dépense.</p></div>
    {movements.length === 0 && <button className={css.link} type="button" onClick={() => choose('F')}>Vérifier la facture partielle</button>}
    {movements.length > 0 && <div className={css.rows}>
      {movements.map(({ document: d, received }) => <button type="button" key={d.code} onClick={() => choose(d.code)}>
        <span><strong>{kindName[d.kind]} {d.number}</strong><small>{day(d.date)} · {d.supplier}</small></span>
        <span>{received > 0 ? '+' : '−'} {Math.abs(received)} unités</span>
        <strong>{formatCents(pieceValue(d))} HT</strong><ChevronRight size={16}/>
      </button>)}
    </div>}
    <div className={css.line}>
      <div><h4>Historique des prix</h4><p>Prix hors taxes avant remise, par conditionnement. Les avoirs restent dans les retours.</p></div>
      {names.length > 0 && <label>Fournisseur<select aria-label="Fournisseur" value={supplier} onChange={e => filter(e.target.value)}>
        <option value="">Tous les fournisseurs</option>
        {names.map(n => <option key={n}>{n}</option>)}
      </select></label>}
    </div>
    {observations.length === 0 && <p>Validez une première offre ou facture pour conserver son prix.</p>}
    <div className={css.rows}>
      {observations.filter(d => !supplier || supplier === d.supplier).reverse().map(d =>
        <button type="button" key={d.code} onClick={() => choose(d.code)}>
          <span><strong>{d.supplier} · {d.reference}</strong><small>{day(d.date)} · {kindName[d.kind]} {d.number}</small></span>
          <span>{d.product}</span><strong>{formatCents(d.unitCents)} / {d.unit === 'each' ? 'unité' : 'boîte de ' + d.pack}</strong>
          <ChevronRight size={16}/>
        </button>)}
    </div>
  </>;
}

export default function ProjectSuppliers({ projectId, organizationId }: { projectId: string; organizationId: string }) {
  const state = usePrivateStudy(projectId, organizationId, supplierService);
  const { scope, pending, notice, busy } = state;
  const [tab, go] = useState<typeof tabs[number]>('Offres');
  const [selected, select] = useState<SupplierCode>('B');
  const panel = useRef<HTMLDivElement>(null);
  if (!scope) return null;
  const locked = busy || !!pending;
  const choose = (code: SupplierCode) => {
    if (locked) return;
    select(code);
    go('Pièces');
    requestAnimationFrame(() => {
      const target = panel.current?.querySelector<HTMLElement>('article');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'start' });
    });
  };
  return <section className={css.root} aria-label="Fournisseurs">
    <button className={css.opener} type="button" aria-expanded={state.expanded} onClick={state.toggle}>
      <Scale size={23}/><span><strong>Fournisseurs</strong>
        <small>Comparer les offres et vérifier les réceptions</small></span><ChevronDown size={19}/>
    </button>
    {state.expanded && <div className={css.body}>
      <div className={css.line}>
        <div><small className={css.teal}>Maison des pins · Étude synthétique</small>
          <h3>Achats du lot électrique</h3>
          <small>{scope.need.quote} · version {scope.need.version} acceptée · poste {scope.need.code}</small></div>
        <span className={css.count}><BadgeCheck size={17}/>{scope.revision} / {scope.files.length} pièces validées</span>
      </div>
      <div className={css.tabs} role="group" aria-label="Vues des achats">
        {tabs.map(name => <button key={name} type="button" disabled={locked} aria-pressed={tab === name}
          onClick={() => go(name)}>{name}</button>)}
      </div>
      {notice && <p role="status" className={pending ? css.warn : css.teal}>{notice}</p>}
      {pending && <button className={css.primary} disabled={busy} type="button" onClick={() => state.save(pending)}>
        Vérifier l’enregistrement</button>}
      {!scope.canSave && <p role="status">{scope.revision === scope.files.length
        ? 'Toutes les pièces ont été validées. Journal en lecture seule.' : 'Validation suspendue. Consultation seule.'}</p>}
      <div className={css.content} ref={panel}>
        {tab === 'Offres' && <Compare scope={scope} choose={choose}/>}
        {tab === 'Pièces' && <DocumentReview scope={scope} selected={selected} choose={choose} busy={locked} save={state.save}/>}
        {tab === 'Réception' && <Receipts scope={scope} choose={choose}/>}
      </div>
    </div>}
  </section>;
}
