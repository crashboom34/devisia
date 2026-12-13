import { memo, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowRight, BookOpen, Columns2, History, House, LayoutGrid, Maximize2,
  Minimize2, MoveHorizontal, PencilRuler, ShieldCheck, Sofa, Trees,
} from 'lucide-react';
import { referenceModels, type ReferenceModel } from '../../lib/vision/rules';
import { demo, presets, sourceStyle, type Finish, type View } from './dossier';
import { describe, Inspector, label, Looks, money, Sources } from './Panels';
import Scene from './Scene';
import { sampleRules, sameSources, simulate, type Ledger, type Projection } from './simulator';

const Picture = memo(Scene);
const screens = [
  { id: 'editor', icon: PencilRuler, title: 'Atelier' },
  { id: 'sources', icon: BookOpen, title: 'Dossier' },
  { id: 'history', icon: History, title: 'Historique' },
] as const;
type Screen = typeof screens[number]['id'];
const time = (stamp: number) => new Date(stamp).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Canvas({ style, view, setView, history, comparison, setComparison, current }: {
  style: Finish; view: View; setView: (view: View) => void; history: readonly Projection[];
  comparison: number | null; setComparison: (index: number | null) => void; current: number | null;
}) {
  const [split, setSplit] = useState(48);
  const [expanded, setExpanded] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const changed = () => setExpanded(document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const compare = comparison !== null;
  const baseline = history.find(p => p.index === comparison && sameSources(demo, p));
  const options = history.filter(p => p.index !== current && sameSources(demo, p));
  const name = current ? label(current) : 'Aperçu';
  const fallback = options[0]?.index || 0;
  const toggle = async () => {
    if (!document.fullscreenElement) await ref.current?.requestFullscreen().catch(() => undefined);
    else await document.exitFullscreen();
  };
  return <div ref={ref} className="viewer">
    <div className="toolbar">
      <div className="mode" role="group" aria-label="Point de vue">
        <button aria-pressed={view === 'exterior'} onClick={() => setView('exterior')}><Trees size={17} aria-hidden/> Extérieur</button>
        <button aria-pressed={view === 'interior'} onClick={() => setView('interior')}><Sofa size={17} aria-hidden/> Intérieur</button>
      </div>
      <button className="compare" aria-pressed={compare} onClick={() => setComparison(compare ? null : fallback)}>
        <Columns2 size={17} aria-hidden/> Comparer
      </button>
    </div>
    <div className="preview" data-testid="stage">
      <Picture view={view} style={style}/>
      {compare && <>
        <div className="before" style={{ clipPath: 'inset(0 ' + (100-split) + '% 0 0)' }}>
          <Picture view={view} style={baseline?.style ?? sourceStyle}/>
        </div>
        <div className="divider" style={{ left: split + '%' }}><MoveHorizontal size={22} aria-hidden/></div>
        <input type="range" min="5" max="95" step="1" value={split} aria-label="Part de la vue de gauche"
          aria-valuetext={split + ' % à gauche'} onChange={event => setSplit(event.target.valueAsNumber)}/>
        <span className="tag left">{baseline ? label(baseline.index) : 'Témoin'}</span>
      </>}
      <span className={'tag ' + (compare ? 'right' : 'left')}>{name}</span>
      {document.fullscreenEnabled && <button className="zoom" aria-label={expanded ? 'Réduire' : 'Plein écran'} onClick={toggle}>
        {expanded ? <Minimize2 size={18} aria-hidden/> : <Maximize2 size={18} aria-hidden/>}
      </button>}
      <span className="watermark">Étude illustrative · {view === 'exterior' ? 'Façade sud' : 'Séjour'}</span>
    </div>
    {compare && <div className="choices-compare">
      <label htmlFor="against">À gauche</label>
      <select id="against" value={baseline?.index || 0} onChange={e => setComparison(Number(e.target.value))}>
        <option value="0">Témoin · état de référence</option>
        {options.map(p => <option value={p.index} key={p.index}>{label(p.index)} · {describe(p.style)}</option>)}
      </select>
    </div>}
  </div>;
}

function Versions({ history, open, back }: {
  history: readonly Projection[]; open: (item: Projection, compare: boolean) => void; back: () => void;
}) {
  return <section className="card log" aria-label="Historique des variantes">
    <div className="log-head"><h2><History size={21} aria-hidden/> Variantes de la session</h2>
      <button onClick={back}>Retour à l’atelier <ArrowRight size={17} aria-hidden/></button></div>
    <p>Les variantes restent en mémoire jusqu’au rechargement de cette page. La comparaison reprend le cadrage de l’atelier.</p>
    {!history.length && <div className="empty">
      <House size={36} aria-hidden/><h3>Aucune variante pour l’instant</h3>
      <p>Choisissez vos finitions dans l’atelier, puis créez une variante pour la retrouver ici.</p>
    </div>}
    {history.map(p => <article key={p.index}>
      <div className="mini"><Picture view={p.view} style={p.style}/></div>
      <div className="desc">
        <h3>{label(p.index)} · {p.view === 'exterior' ? 'Extérieur' : 'Intérieur'}</h3>
        <p>{describe(p.style)}</p>
        <p>Sources {p.sourceId} · {p.sourceRefs.join(' / ')}</p>
        <small>{time(p.createdAt)} · {referenceModels[p.model].label} · {money(p.microUsd)} simulés</small>
      </div>
      {sameSources(demo, p) ? <div className="version-actions">
        <button onClick={() => open(p, false)} aria-label={'Reprendre ' + label(p.index)}>Reprendre</button>
        <button onClick={() => open(p, true)} aria-label={'Comparer ' + label(p.index)}>Comparer</button>
      </div> : <strong>Révision à contrôler</strong>}
    </article>)}
  </section>;
}

function App() {
  const [screen, setScreen] = useState<Screen>('editor');
  const [style, setStyle] = useState<Finish>(presets[0].style);
  const [view, setView] = useState<View>('exterior');
  const [model, setModel] = useState<ReferenceModel>('sunburst');
  const [ledger, setLedger] = useState<Ledger>({ company: sampleRules.company, history: [] });
  const [notice, setNotice] = useState('');
  const [current, setCurrent] = useState<number | null>(null);
  const [comparison, setComparison] = useState<number | null>(null);
  const history = ledger.history;
  const titleRef = useRef<HTMLHeadingElement>(null);

  function navigate(next: Screen) {
    setScreen(next);
    titleRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }
  function changeStyle(value: Finish) {
    setStyle(value);
    setCurrent(null);
    setNotice('');
  }
  function save() {
    const result = simulate(sampleRules, ledger, demo, { style, model, view }, Date.now());
    if (!result.ok) {
      setNotice(result.reason);
      return;
    }
    const saved = result.ledger.history[0];
    setLedger(result.ledger);
    setCurrent(saved.index);
    setNotice(label(saved.index) + ' enregistrée pour cette session.');
  }
  function open(item: Projection, compare: boolean) {
    if (!sameSources(demo, item)) return;
    if (compare) {
      setComparison(item.index);
      if (item.index === current) {
        setStyle(sourceStyle);
        setCurrent(null);
      }
    } else {
      setStyle(item.style);
      setView(item.view);
      setModel(item.model);
      setCurrent(item.index);
      setComparison(null);
    }
    setNotice('');
    navigate('editor');
  }
  return <>
    <header>
      <div className="wrap header-inner">
        <div className="brand"><span><LayoutGrid size={21} aria-hidden/></span>Devisia <i/> Vision</div>
        <nav aria-label="Atelier Vision">
          {screens.map(s => <button key={s.id} aria-current={screen === s.id ? 'page' : undefined} onClick={() => navigate(s.id)}>
            <s.icon size={17} aria-hidden/>{s.title}{s.id === 'history' && <span>{history.length}</span>}
          </button>)}
        </nav>
        <div className="offline"><ShieldCheck size={17} aria-hidden/> Simulation locale</div>
      </div>
    </header>
    <div className="wrap body">
      <div className="project">
        <div><p className="overline">Étude de finitions · {demo.ref}</p>
          <h1 tabIndex={-1} ref={titleRef}>{demo.title}</h1>
        </div>
        <button className="sources-link" onClick={() => navigate(screen === 'sources' ? 'editor' : 'sources')}>
          {screen === 'sources' ? 'Retour à l’atelier' : '3 pièces de référence'} <ArrowRight size={17} aria-hidden/>
        </button>
      </div>
      {screen === 'editor' && <section className="layout" aria-label="Atelier de projection">
        <div className="drawing">
          <Canvas view={view} style={style} setView={setView} history={history} comparison={comparison} setComparison={setComparison} current={current}/>
          <Looks style={style} onChange={changeStyle}/>
        </div>
        <Inspector style={style} onChange={changeStyle} view={view} model={model}
          setModel={value => { setModel(value); setNotice(''); }} ledger={ledger} generate={save} notice={notice}/>
      </section>}
      {screen === 'sources' && <Sources back={() => navigate('editor')}/>}
      {screen === 'history' && <Versions history={history} open={open} back={() => navigate('editor')}/>}
      <footer>
        <p>Finitions, décor et éclairage indicatifs. Seules les cotes du dossier fictif servent de repères. Aucun relevé d’exécution.</p>
        <span>V1.4 · Hors ligne · 0 € débité</span>
      </footer>
    </div>
  </>;
}

createRoot(document.getElementById('root')!).render(<App/>);
