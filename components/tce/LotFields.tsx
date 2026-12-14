import { useId } from 'react';
import { BadgeCheck, ChevronDown, PencilLine } from 'lucide-react';
import { formatCents } from '@/lib/money';
import { asInput, parseDecimal, type LineFields } from '@/lib/tce/editor';
import { lots, openingSchedule } from '@/lib/tce/quantities';
import type { TceCost, TceSource } from '@/lib/tce/types';
import type { TceWorkspace } from '@/lib/tce/workspace';
import css from './ProjectTce.module.css';

export const decimal = (n: number, precision = 4) => n.toLocaleString('fr-FR', { maximumFractionDigits: precision });

export function MetricStrip({ value, source, scope }: {
  value: LineFields; source?: TceSource; scope: TceWorkspace;
}) {
  const hatch = useId();
  if (!source) return <p className={css.badge}><PencilLine size={15} aria-hidden/> Comptage indépendant des plans</p>;
  const net = Math.round((source.gross - source.deductions) * 10000) / 10000;
  const openings = source.deductions ? openingSchedule(scope.bim) ?? [] : [];
  return <div className={css.metric}>
    <svg viewBox="0 0 151 62" role="img" aria-label={openings.length ? 'Élévation sud et trois ouvertures déduites' : 'Emprise rectangulaire du film sous dalle'}>
      <defs><pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <path d="M0 0V6" fill="none" stroke="#60d9c0" strokeOpacity=".44" strokeWidth="1.6" />
      </pattern></defs>
      <g fill={'url(#' + hatch + ')'} stroke="#76e9cd" strokeWidth="1.25">
        {openings.length ? <rect x="8" y="18" width="135" height="35"/> : <rect x="35" y="4" width="81" height="48"/>}
      </g>
      {openings.map(o => <rect key={o.id} x={8 + o.offset * 12.5}
        y={18 + (2.8 - o.height - o.sill) * 12.5}
        width={o.width * 12.5} height={o.height * 12.5} stroke="#76e9cd" fill="#10232e" strokeWidth="1.25"/>)}
      <path d={openings.length ? 'M8 7v6m0-3h135m0-3v6' : 'M35 55v5m0-2.5h81m0-2.5v5'}
        stroke="#94aeb8" strokeWidth=".9" fill="none"/>
    </svg>
    <div><small>{lots[value.code].origin}</small>
      <strong>{source.deductions > 0 && decimal(source.gross) + ' − ' + decimal(source.deductions) + ' = '}
        {decimal(net)} m²</strong>
      <span><BadgeCheck size={14} aria-hidden/> Cote vérifiée à ±10 mm · révision {scope.bimRevision}</span>
    </div>
    <details>
      <summary>Vérifier le métré <ChevronDown size={14} aria-hidden/></summary>
      <p>{value.code === 'GO-01' ? '10,80 m × 6,40 m, sur le contour extérieur.' :
        value.code === 'DB-01' ? 'Mur sud de 10,80 m × 2,80 m.' :
          'Périmètre de 34,40 m × 2,80 m. La couverture du pot inclut les deux couches.'}
        {' '}La tolérance concerne le contrôle de profondeur. Les surfaces sont nominales.</p>
      {openings.map(o => <p key={o.id}>{o.id} · {decimal(o.width)} × {decimal(o.height)} = {decimal(o.areaM2)} m²</p>)}
      {scope.bim.sources.filter(s => s.role === 'plan' || openings.length).map(s =>
        <p key={s.role}>{s.name} · page {s.page} · v{s.version} · SHA-256 <code>{s.sha256Hex}</code></p>)}
    </details>
  </div>;
}

export function LotFields({ fields, source, cost, scope, onEdit, invalid }: {
  fields: LineFields; source?: TceSource; cost?: TceCost; scope: TceWorkspace;
  onEdit: (next: LineFields) => void; invalid: boolean;
}) {
  const spec = lots[fields.code];
  const manual = fields.manual || fields.code === 'EL-01';
  const unit = source?.unit ?? 'u';
  const loss = parseDecimal(fields.waste, 2);
  const reason = (key: 'manualReason' | 'wasteReason', label: string) => <label className={css.wide}>
    {label}<input type="text" value={fields[key]} minLength={4} maxLength={140} required
      autoComplete="off" aria-invalid={fields[key].trim().length < 4}
      onChange={event => onEdit({ ...fields, [key]: event.target.value })} /></label>;
  const numeric = (key: keyof Omit<LineFields, 'code' | 'manual' | 'manualReason' | 'wasteReason'>,
    label: string, min: number, max: number, precision: number) => {
    const n = parseDecimal(fields[key], precision);
    const bad = n === null || n < min || n > max;
    return <label>{label}
      <input inputMode={precision ? 'decimal' : 'numeric'} value={fields[key]} aria-invalid={bad}
        required autoComplete="off" maxLength={14}
        onChange={event => onEdit({ ...fields, [key]: event.target.value })}/>
      {bad && <small className={css.warning}>De {decimal(min)} à {decimal(max)}{precision ?
        ', ' + precision + ' décimales au plus' : ', entier uniquement'}.</small>}
    </label>;
  };
  return <>
    <MetricStrip value={fields} source={source} scope={scope}/>
    {source && <label className={css.check}>
      <input type="checkbox" checked={manual} onChange={event => onEdit({
        ...fields, manual: event.target.checked,
        manualQuantity: fields.manualQuantity || asInput(Math.round((source.gross - source.deductions) * 10000) / 10000),
      })}/>Corriger la quantité à poser</label>}
    <div className={css.fields}>
      {manual && <>
        {numeric('manualQuantity', 'Quantité à poser (' + unit + ')', source ? .0001 : 1, 100000, source ? 4 : 0)}
        {reason('manualReason', 'Motif de la saisie manuelle')}
      </>}
      {numeric('waste', 'Pertes (%)', 0, 100, 2)}
      {numeric('packSize', 'Couverture par ' + spec.pack + ' (' + unit + ')', source ? .0001 : 1, 10000, source ? 4 : 0)}
      {loss !== null && loss > 0 && reason('wasteReason', 'Justification des pertes')}
      {numeric('packPrice', 'Prix du colis HT (€)', .01, 10000, 2)}
      {numeric('unitsPerHour', 'Rendement (' + unit + '/h)', .1, 10000, 4)}
      {numeric('hourlyRate', 'Coût horaire (€)', .01, 10000, 2)}
    </div>
    {invalid && <p role="alert" className={css.warning}>Vérifiez les valeurs et les motifs de 4 à 140 caractères pour ce lot.</p>}
    {cost && <div className={css.receipt}>
      <div><span>Besoin avec pertes</span><strong>{decimal(cost.withWaste, 6)} {cost.unit}</strong></div>
      <div><span>{decimal(cost.packs)} {spec.pack}{cost.packs > 1 ? spec.pack === 'rouleau' ? 'x' : 's' : ''}
        {' · '}{decimal(cost.purchased)} {cost.unit}</span><strong>{formatCents(cost.materialCents)}</strong></div>
      <div><span>Pose · {decimal(cost.hours, 6)} h</span><strong>{formatCents(cost.labourCents)}</strong></div>
      <div><span>Déboursé du lot</span><strong>{formatCents(cost.totalCents)}</strong></div>
    </div>}
  </>;
}
