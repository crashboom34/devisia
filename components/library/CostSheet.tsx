import { useState } from 'react';
import { ArrowRight, BadgeCheck, ChevronDown, Clock3, Layers3, LockKeyhole } from 'lucide-react';
import { formatCents as euro, eurosToCents } from '@/lib/money';
import { breakdownDetail, stalePrice, type Parameters } from '@/lib/library/calcul';
import { preview } from '@/lib/library/preview';
import type { Library, WorkVersion } from '@/lib/library/workspace';
import css from './ProjectLibrary.module.css';

export const date = (d: string) => d.slice(0, 10).split('-').reverse().join('/');
export const signed = (n: number) => (n > 0 ? '+' : '') + euro(n);
export const time = (minutes: number) => Math.floor(minutes / 60) + ' h ' + String(minutes % 60).padStart(2, '0');

/** Schematic showing the two branches of the exercise, not a dimensioned technical drawing. */
function SwitchFigure() {
  return <svg className={css.figure} role="img" aria-label="Vue éclatée du support et du mécanisme, chacun avec une fixation"
    viewBox="0 0 310 174" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <g stroke="#2f5660" strokeDasharray="3 5">
      <path d="M37 70 200 30M29 122 192 82M104 146 267 106M94 61 258 21"/>
    </g>
    <g stroke="#76e9cd" transform="translate(24 42) skewY(-14)">
      <rect x="7" y="12" width="91" height="99" rx="8" fill="#14443f"/>
      <path d="M2 102 10 110M91 5l6 9" />
      <path d="M8 3h75q8 0 8 8v83q0 8-8 8H8q-8 0-8-8V11q0-8 8-8ZM20 25v55h51V25Z"
        fillRule="evenodd" fill="#225954" strokeWidth="1.7"/>
      <g fill="#0c2532"><circle cx="10" cy="53" r="4"/><circle cx="81" cy="53" r="4"/></g>
    </g>
    <g transform="translate(136 45) skewY(-14)" stroke="#a1bedb" strokeWidth="1.6">
      <path d="M6 4h68l16 16v75H14L0 81V10Z" fill="#1e3d55"/>
      <rect width="75" height="82" rx="7" fill="#31556e"/>
      <path d="M0 10 57 10V70H0M75 5l14 15M72 81l16 13" />
      <rect x="18" y="20" width="45" height="43" rx="4" fill="#153246"/>
    </g>
    <g transform="translate(209 25) skewY(-14)" stroke="#c4e6ed">
      <path d="M5 5h67L83 15v88H12L0 91Z" fill="#8bb4bf"/>
      <rect width="74" height="94" rx="9" fill="#e1eff0"/>
      <path d="M12 17Q12 11 18 11H57Q63 11 63 17V78Q63 84 57 84H16Q10 84 10 78Z" fill="#a2c2ca" stroke="#7195a1"/>
      <path d="M10 15H61V75L10 81Z" fill="#f3fafa" stroke="#95b5bd"/>
      <path d="M30 24H41" stroke="#56998e" strokeWidth="3" />
    </g>
    <g stroke="#ffcd7a" strokeWidth="1.7">
      {[0, 1].map(n => <g key={n} transform={n ? 'translate(119 106) rotate(-14)' : 'translate(7 100) rotate(-14)'}>
        <path d="M0 -4v8h4l4-2h18l5-2-5-2H8L4-4Z" fill="#705635"/>
        <path d="m13-3-3 6m8-6-3 6m8-6-3 6"/>
      </g>)}
    </g>
    <g fontSize="12" fontWeight="600" textAnchor="middle">
      <text x="64" y="165" fill="#76e9cd">Support</text><text x="216" y="149" fill="#d5e6f4">Mécanisme</text>
    </g>
  </svg>;
}

export function UnitSheet({ p }: { p: Parameters }) {
  const part = breakdownDetail(p, 1);
  const items = [
    { name: 'Fournitures', note: '1 mécanisme et 2 fixations', cents: part.materialCents },
    { name: 'Pose', note: p.minutes + ' min à ' + euro(p.hourlyCents) + '/h', cents: part.laborCents },
    { name: 'Petit outillage', note: 'Forfait unitaire', cents: part.otherCents },
  ];
  return <article className={css.sheet}>
    <div className={css.line}><h4><Layers3 size={18}/>Composition</h4><small>Pour 1 unité posée</small></div>
    <div className={css.exploded}><SwitchFigure/>
      <dl className={css.rows}>{items.map(({ name, note, cents }) => <div key={name}>
        <dt>{name}<small>{note}</small></dt><dd>{euro(cents)}</dd>
      </div>)}</dl>
    </div>
    <div className={css.bar} aria-hidden>{items.map(i => <i key={i.name} style={{ flexGrow: i.cents }}/>)}</div>
    <div className={css.line}><strong>Coût unitaire HT</strong><strong className={css.total}>{euro(part.costCents)}</strong></div>
    <details className={css.nested}>
      <summary>Voir les composants <ChevronDown size={16}/></summary>
      <dl className={css.rows}>{part.components.map(item => <div key={item.path.join('/')}>
        <dt>{item.label}<small>{item.path.map(key => key === 'ensemble-mecanisme' ? 'ensemble mécanisme' :
          key === 'mecanisme' ? 'mécanisme' : key).join(' › ')}</small></dt>
        <dd>{item.kind === 'labor' ? item.minutes + ' min' : euro(Math.round(item.exactCents))}</dd>
      </div>)}</dl>
      <small>Une fixation sur le support et une sur le mécanisme. Le temps de pose est compté une seule fois.</small>
    </details>
  </article>;
}

export function Impact({ base, proposal, quantity, showChanges = true }: {
  base: Parameters; proposal: Parameters; quantity: number; showChanges?: boolean;
}) {
  const diff = preview(base, proposal, quantity);
  return <div className={css.impact}>
    <div><small>Coût HT pour {quantity} u</small><strong>{euro(diff.proposed.costCents)}</strong>
      {showChanges && <span>{signed(diff.costDelta)}</span>}</div>
    <div><small>Temps de pose</small><strong>{time(diff.proposed.minutes)}</strong>
      {showChanges && <span>{diff.minutesDelta > 0 ? '+' : ''}{diff.minutesDelta} min</span>}</div>
    <div><small>Vente HT</small><strong>{euro(eurosToCents(diff.sale.amount_ht))}</strong>
      {showChanges && <span>{signed(diff.saleDelta)}</span>}</div>
  </div>;
}

export function DraftPreview({ scope, row, locked, confirm }: {
  scope: Library; row: WorkVersion; locked: boolean; confirm: () => void;
}) {
  const [checked, check] = useState(false);
  const current = scope.versions[(scope.draft.version ?? 1) - 1];
  const q = scope.draft.quantity;
  const { sale, before, grossCents } = preview(current.parameters, row.parameters, q);
  const blocked = stalePrice(row.parameters) || row.version === scope.draft.version;
  return <section className={css.sheet} aria-label="Aperçu avant application">
    <div className={css.line}><h4>Brouillon {scope.draft.number}</h4>
      <small className={css.tag}>{scope.draft.version ? 'v' + current.version : 'Prix de départ'} <ArrowRight size={14}/> v{row.version}</small></div>
    <p>Les écarts sont calculés sur les {q} points du brouillon, avant toute modification.</p>
    <Impact base={current.parameters} proposal={row.parameters} quantity={q}/>
    <div className={css.duo}>
      <div className={css.customer} aria-label="Ligne client" role="group">
        <strong>Ligne client</strong>
        <p>{sale.poste}</p>
        <small>{q} × {euro(eurosToCents(sale.unit_price_ht))} HT</small>
        <div className={css.line}><span>TVA {sale.tva_percent} %</span><strong>{euro(eurosToCents(sale.tva_amount))}</strong></div>
        <div className={css.line}><span>Total TTC</span><strong>{euro(eurosToCents(sale.amount_ttc))}</strong></div>
      </div>
      <div className={css.panel}>
        <small><LockKeyhole size={14}/> Interne à l’entreprise</small>
        <p>Prix de vente actuel de la ligne</p><strong>{euro(eurosToCents(before.amount_ht))} HT</strong>
        <p>Vente proposée moins coût des travaux</p>
        <strong className={grossCents < 0 ? css.warn : css.good}>{euro(grossCents)} HT</strong>
        {grossCents < 0 && <p className={css.warn}>Vente sous le coût de revient.</p>}
      </div>
    </div>
    <small>Le devis accepté {scope.accepted.number} v1 reste à 525,00 € HT sur ce poste.</small>
    {blocked ? <p className={css.warn}>Cette version est déjà liée ou son prix est à revoir.</p> : <>
      <label className={css.check}><input type="checkbox" checked={checked} disabled={locked}
        onChange={e => check(e.currentTarget.checked)}/>J’ai vérifié le prix et le temps pour les {q} unités.</label>
      <button type="button" className={css.primary} disabled={locked || !checked} onClick={confirm}>
        <BadgeCheck size={18}/>Appliquer la v{row.version} au brouillon</button>
    </>}
  </section>;
}

export function Origin({ p }: { p: Parameters }) {
  return <div className={css.origin}><p>{p.source}</p><small>Prix du {date(p.priceDate)}</small>
    {stalePrice(p) && <span className={css.warn}><Clock3 size={16}/>Prix de plus de 180 jours. À actualiser pour ce brouillon.</span>}
  </div>;
}
