'use client';

import { memo, useState } from 'react';
import { ArrowLeftRight, Check, DoorOpen, House, MoveHorizontal, PanelsTopLeft, Ruler } from 'lucide-react';
import Scene from '@/prototype/vision/Scene';
import { SourceView } from '@/prototype/vision/SourceViews';
import {
  demo, decors, facades, frames, metres, presets, tones, type Finish, type View,
} from '@/prototype/vision/dossier';
import type { Variant } from '@/lib/vision/workspace';
import css from './ProjectVision.module.css';

const Drawing = memo(Scene);
const money = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
export const usd = (n: number) => money.format(n / 1_000_000) + ' $US';
export const finishes = (s: Finish, view: View) => [
  view === 'exterior' ? facades[s.facade].title : decors[s.decor].title,
  tones[s.tone].title, frames[s.frame].title,
].join(' · ');

function Swatches<K extends string>({ title, options, value, onChange }: {
  title: string; options: Record<K, { title: string; color?: string; wall?: string }>;
  value: K; onChange: (choice: K) => void;
}) {
  return <fieldset className={css.swatches}>
    <legend>{title}</legend>
    <div>{(Object.keys(options) as K[]).map(key => {
      const item = options[key];
      return <button type="button" key={key} aria-pressed={key === value} onClick={() => onChange(key)}>
        <span style={{ backgroundColor: item.color ?? item.wall }} />{item.title}
        {key === value && <Check size={14} aria-hidden/>}
      </button>;
    })}</div>
  </fieldset>;
}

export function FinishBoard({ finish, change, view }: {
  finish: Finish; change: (finish: Finish) => void; view: View;
}) {
  return <>
    <label className={css.label}>Nuancier
      <select value={presets.find(({ style }) =>
        style.facade === finish.facade && style.decor === finish.decor &&
        style.tone === finish.tone && style.frame === finish.frame
      )?.title ?? ''}
        onChange={event => {
          const choice = presets.find(p => p.title === event.target.value);
          if (choice) change(choice.style);
        }}>
        <option value="" disabled>Personnalisé</option>
        {presets.map(p => <option key={p.title}>{p.title}</option>)}
      </select>
    </label>
    {view === 'exterior'
      ? <Swatches title="Revêtement" options={facades} value={finish.facade} onChange={facade => change({ ...finish, facade })}/>
      : <Swatches title="Mobilier" options={decors} value={finish.decor} onChange={decor => change({ ...finish, decor })}/>}
    <Swatches title="Teinte" options={tones} value={finish.tone} onChange={tone => change({ ...finish, tone })}/>
    <Swatches title="Menuiseries" options={frames} value={finish.frame} onChange={frame => change({ ...finish, frame })}/>
  </>;
}

export function StudyView({ view, setView, finish, currentLabel, options, comparing, compare }: {
  view: View; setView: (view: View) => void; finish: Finish; currentLabel: string; options: Variant[];
  comparing: Variant | undefined; compare: (id: string) => void;
}) {
  const [split, setSplit] = useState(50);
  const [sheet, setSheet] = useState<'plan' | 'facade' | null>(null);
  return <div className={css.canvas}>
    <div className={css.tools}>
      <div role="group" aria-label="Vue architecturale">
        <button type="button" aria-pressed={!sheet && view === 'exterior'} onClick={() => { setSheet(null); setView('exterior'); }}>
          <House size={16} aria-hidden/>Extérieur
        </button>
        <button type="button" aria-pressed={!sheet && view === 'interior'} onClick={() => { setSheet(null); setView('interior'); }}>
          <DoorOpen size={16} aria-hidden/>Intérieur
        </button>
        <button type="button" aria-pressed={!!sheet} onClick={() => setSheet(sheet ? null : 'plan')}>
          <Ruler size={16} aria-hidden/>Cotes
        </button>
      </div>
      {!sheet && <button type="button" disabled={!options.length} aria-pressed={!!comparing}
        onClick={() => compare(comparing ? '' : options[0].id)}>
        <ArrowLeftRight size={16} aria-hidden/>Comparer
      </button>}
    </div>
    <div className={css.picture}>
      {sheet ? <SourceView plan={sheet === 'plan'}/> : <>
        <Drawing view={view} style={finish}/>
        {comparing && <>
          <div className={css.overlay} style={{ clipPath: 'inset(0 ' + (100 - split) + '% 0 0)' }}>
            <Drawing view={view} style={comparing.parameters.finish}/>
          </div>
          <div className={css.divider} style={{ left: split + '%' }}><MoveHorizontal size={22} aria-hidden/></div>
          <input type="range" min="5" max="95" step="1" value={split} aria-label="Part de la variante de gauche"
            aria-valuetext={split + ' % à gauche'} onChange={e => setSplit(e.target.valueAsNumber)}/>
          <span className={css.before}>{comparing.label}</span>
        </>}
        <span className={css.after}>{currentLabel}</span>
      </>}
    </div>
    {sheet ? <div className={css.tools}>
      <div role="group" aria-label="Feuille cotée">
        <button type="button" aria-pressed={sheet === 'plan'} onClick={() => setSheet('plan')}>Plan du séjour</button>
        <button type="button" aria-pressed={sheet === 'facade'} onClick={() => setSheet('facade')}>Façade sud</button>
      </div>
    </div> : comparing && <label className={css.label}>Variante à gauche
      <select value={comparing.id} onChange={e => compare(e.target.value)}>
        {options.map(v => <option key={v.id} value={v.id}>{v.label} · {finishes(v.parameters.finish, v.viewKind)}</option>)}
      </select>
    </label>}
    <p className={css.caption}><PanelsTopLeft size={17} aria-hidden/>
      {demo.title} · {metres(demo.width)} × {metres(demo.depth)} m · {demo.openings.length} ouvertures fixes
    </p>
    <p className={css.note}>Illustration sur cotes synthétiques. Avant travaux, vérifiez les dimensions sur les plans. Ce rendu ne constitue pas une maquette BIM.</p>
    {!sheet && !options.length && <p className={css.note}>Enregistrez une variante puis changez une finition pour comparer cette même vue.</p>}
    <details className={css.detail}>
      <summary>Dimensions des menuiseries</summary>
      {demo.openings.map(o => <p key={o.ref}>
        {o.ref} · {metres(o.width)} × {metres(o.height)} m · allège {metres(o.sill)} m
      </p>)}
    </details>
  </div>;
}
