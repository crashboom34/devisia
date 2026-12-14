import { useState } from 'react';
import { BadgeCheck, CalendarDays, PencilLine } from 'lucide-react';
import { formatCents as euro } from '@/lib/money';
import { AS_OF, COMMON, stalePrice, type Parameters } from '@/lib/library/calcul';
import { preview, readFields, toFields, type Fields } from '@/lib/library/preview';
import { canRevise } from '@/lib/library/workspace';
import { Impact, date, signed } from './CostSheet';
import css from './ProjectLibrary.module.css';

export function Revision({ current, version, quantity, locked, onSave }: {
  current: Parameters; version: number; quantity: number; locked: boolean; onSave: (p: Parameters) => void;
}) {
  const [values, set] = useState<Fields>(() => ({ ...toFields(current), source: '', priceDate: '' }));
  const [checked, check] = useState(false);
  const next = readFields(values);
  const valid = next && canRevise(current, next);
  const change = (key: keyof Fields, value: string) => {
    check(false);
    set(prev => ({ ...prev, [key]: value }));
  };
  const entry = (key: 'mechanism' | 'rate' | 'sale' | 'minutes', label: string) =>
    <label key={key}>{label}<input type="text" inputMode={key === 'minutes' ? 'numeric' : 'decimal'}
      maxLength={10} value={values[key]} onChange={e => change(key, e.currentTarget.value)}/></label>;
  const impact = next && preview(current, next, quantity);
  return <section className={css.duo} aria-label="Révision privée">
    <fieldset className={css.sheet} disabled={locked}>
      <legend><PencilLine size={17}/>Modifier la v{version} sur une copie</legend>
      <div className={css.fields}>
        {entry('mechanism', 'Mécanisme HT (€ / u)')}
        {entry('minutes', 'Pose (min / u)')}
        {entry('rate', 'Coût horaire (€ / h)')}
        {entry('sale', 'Vente HT (€ / u)')}
      </div>
      <small>Chaque unité comprend aussi 2 fixations à 0,12 € et 0,26 € de petit outillage.</small>
      <label>Prix relevé le<input type="date" min="2000-01-01" max={AS_OF}
        value={values.priceDate} onChange={e => change('priceDate', e.currentTarget.value)}/></label>
      <label>Source ou motif<input type="text" minLength={4} maxLength={200} value={values.source}
        placeholder="Ex. Relevé atelier du 4 décembre" onChange={e => change('source', e.currentTarget.value)}/></label>
      <small><CalendarDays size={14}/> Date de l’étude {date(AS_OF)}. Prix de 180 jours maximum pour cet essai.</small>
    </fieldset>
    <div className={css.sheet}>
      <h4>Écart avec la v{version}</h4>
      <p>Pour les {quantity} unités à poser. Le prix client reste un choix distinct du coût de revient.</p>
      {impact && next ? <>
        <Impact base={current} proposal={next} quantity={quantity}/>
        <dl className={css.rows}>
          <div><dt>Coût d’une unité</dt><dd>{euro(impact.unit.costCents)}</dd></div>
          <div><dt>Variation du mécanisme</dt><dd>{signed(next.mechanismCents - current.mechanismCents)}</dd></div>
          <div><dt>Prix de vente moins coût du lot</dt><dd>{euro(impact.grossCents)}</dd></div>
        </dl>
        {impact.grossCents < 0 && <p className={css.warn}>La vente ne couvre pas le coût de revient.</p>}
      </> : <p className={css.empty}>Indiquez une date et la source du prix pour voir l’écart.</p>}
      <p className={css.warn} role="status">{!next ? (!values.priceDate || !values.source.trim() ?
        'La date et la source sont obligatoires.' :
        'Vérifiez les montants positifs, les minutes entières de 1 à 480, la date et la source de 4 à 100 caractères.') :
        stalePrice(next) ? 'Prix trop ancien. Confirmez un relevé plus récent.' :
        next.source === COMMON.source ? 'Identifiez la source de la révision privée.' :
        !valid ? 'Cette version existe déjà.' : ''}</p>
      <label className={css.check}><input type="checkbox" checked={checked} disabled={locked || !valid}
        onChange={e => check(e.currentTarget.checked)}/>Je valide cette révision pour mon entreprise.</label>
      <button type="button" className={css.primary} disabled={locked || !valid || !checked}
        onClick={() => { if (next && valid && checked) onSave(next); }}>
        <BadgeCheck size={18}/>Enregistrer la v{version + 1}</button>
      <small>La version précédente et le brouillon restent inchangés.</small>
    </div>
  </section>;
}
