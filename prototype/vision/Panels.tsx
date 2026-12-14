import { useState } from 'react';
import { BookOpen, Check, ChevronDown, Eye, Layers, LockKeyhole, Paintbrush, ScanLine, SlidersHorizontal } from 'lucide-react';
import { referenceCost, referenceModels, type ReferenceModel } from '../../lib/vision/rules';
import { analyze, decors, demo, facades, frames, metres, presets, tones, sourceStyle, type Finish, type View } from './dossier';
import { sampleRules, spent, type Ledger } from './simulator';
import { SourceView } from './SourceViews';
import Scene from './Scene';

export const money = (n: number) => (n / 1_000_000).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 6 }) + ' $US';
export const describe = (s: Finish) => [facades[s.facade].title, tones[s.tone].title, frames[s.frame].title, decors[s.decor].title].join(' · ');
export const label = (n: number) => 'Variante ' + String(n).padStart(2, '0');

function Swatches<K extends string>({ title, options, value, onSelect }: {
  title: string; options: Record<K, { title: string; color?: string; wall?: string }>; value: K; onSelect: (key: K) => void;
}) {
  return <fieldset className="colors">
    <legend>{title} <span>{options[value].title}</span></legend>
    <div className="choices" style={{ gridTemplateColumns: 'repeat(' + Object.keys(options).length + ', 1fr)' }}>
      {(Object.keys(options) as K[]).map(key => {
        const color = options[key].color || options[key].wall;
        return <button type="button" className={'sample ' + key} key={key} aria-pressed={key === value}
          aria-label={options[key].title} title={options[key].title} onClick={() => onSelect(key)}>
          <span className="chip" style={{ backgroundColor: color }}>{key === value && <Check size={17} strokeWidth={3} aria-hidden/>}</span>
          <span>{options[key].title}</span>
        </button>;
      })}
    </div>
  </fieldset>;
}

export function Inspector({ style, onChange, view, model, setModel, ledger, generate, notice }: {
  style: Finish; onChange: (style: Finish) => void; view: View; model: ReferenceModel;
  setModel: (v: ReferenceModel) => void; ledger: Ledger; generate: () => void; notice: string;
}) {
  const used = spent(ledger), amount = referenceCost(model, 1);
  const [detail, setDetail] = useState(false);
  return <aside className="card inspector" aria-label="Personnalisation">
    <h2><SlidersHorizontal size={18} aria-hidden/> Finitions</h2>
    {view === 'exterior'
      ? <Swatches title="Façade" options={facades} value={style.facade} onSelect={facade => onChange({ ...style, facade })}/>
      : <Swatches title="Canapé" options={decors} value={style.decor} onSelect={decor => onChange({ ...style, decor })}/>}
    <Swatches title={view === 'exterior' ? 'Teinte' : 'Ambiance'} options={tones} value={style.tone}
      onSelect={tone => onChange({ ...style, tone })}/>
    <Swatches title="Menuiseries" options={frames} value={style.frame}
      onSelect={frame => onChange({ ...style, frame })}/>
    <div className="simulation">
      <button className="disclose" aria-expanded={detail} aria-controls="budget" onClick={() => setDetail(!detail)}>
        <span><LockKeyhole size={15} aria-hidden/> Budget fictif</span>
        <span>{money(used)} / {money(sampleRules.limitMicroUsd)} <ChevronDown size={16} aria-hidden/></span>
      </button>
      <meter className="meter" aria-label="Budget fictif utilisé" min={0} max={sampleRules.limitMicroUsd} value={used}/>
      <div id="budget" className="budget" hidden={!detail}>
        <label htmlFor="reference">Référence de calcul</label>
        <select id="reference" value={model} onChange={event => setModel(event.target.value as ReferenceModel)}>
          {(Object.keys(referenceModels) as ReferenceModel[]).map(key => <option value={key} key={key}>{referenceModels[key].label}</option>)}
        </select>
        <p>Pour une image, {money(amount)} simulés. Le résultat visuel est dessiné localement et ne dépend pas du fournisseur.</p>
        <p>{ledger.history.length} sur {sampleRules.quota} variantes pour cette session. Le plafond fictif peut être atteint en premier.</p>
      </div>
      <button className="create" onClick={generate}><Layers size={18} aria-hidden/> Créer une variante</button>
      <p className="receipt" role="status">{notice || 'Aucun envoi · 0 € débité'}</p>
    </div>
  </aside>;
}

export function Looks({ onChange, style }: { style: Finish; onChange: (style: Finish) => void }) {
  return <div className="looks" role="group" aria-label="Inspirations">
    <h2><Paintbrush size={17} aria-hidden/> Inspirations</h2>
    {presets.map(preset => <button key={preset.title} aria-pressed={describe(style) === describe(preset.style)} onClick={() => onChange(preset.style)}>
      <span className="palette" aria-hidden>{[tones[preset.style.tone].wall, tones[preset.style.tone].timber, frames[preset.style.frame].color].map((c,i) =>
        <i key={i} style={{ backgroundColor: c }}/>)}</span>{preset.title}
    </button>)}
  </div>;
}

export function Sources({ back }: { back: () => void }) {
  const [index, setIndex] = useState(0);
  const analysis = analyze(demo);
  const sheet = demo.sheets[index];
  return <section className="layout">
    <div className="drawing">
      <div className="source-options" role="group" aria-label="Pièces du dossier">
        {demo.sheets.map((s, i) => <button key={s.ref} aria-pressed={index === i} onClick={() => setIndex(i)}>{s.title}</button>)}
      </div>
      <div className="preview">
        {index === 2 ? <Scene view="exterior" style={sourceStyle}/> : <SourceView plan={index === 0}/>}
      </div>
      <p className="footnote"><BookOpen size={17} aria-hidden/><span><b>{sheet.ref}</b> · {sheet.note}</span></p>
    </div>
    <aside className="card facts">
      <h2><ScanLine size={19} aria-hidden/> Analyse du dossier</h2>
      <p>Trois pièces fictives, cotes déjà renseignées. Les contrôles portent sur ce dossier fourni.</p>
      {analysis.ok ? <>
        <dl>
          <div><dt>Emprise extérieure</dt><dd>{metres(analysis.footprint)} m²</dd></div>
          <div><dt>Hauteur libre</dt><dd>{metres(demo.ceiling)} m</dd></div>
          <div><dt>Ouvertures au sud</dt><dd>{metres(analysis.apertureArea)} m²</dd></div>
        </dl>
        <h3>Cotes cohérentes</h3>
        <ul>{demo.openings.map(o => <li key={o.ref}>
          <Check size={15} aria-hidden/> {o.ref} · {metres(o.width)} × {metres(o.height)} m
        </li>)}</ul>
      </> : <p role="alert">{analysis.reason}</p>}
      <div className="caution"><strong>À confirmer sur place</strong>
        <p>Épaisseur des murs, niveaux du terrain, vue paysagère, pergola et mobilier. Aucune quantité à commander à partir de cette étude.</p>
      </div>
      <button className="create" onClick={back}><Eye size={18} aria-hidden/> Voir la projection</button>
    </aside>
  </section>;
}
