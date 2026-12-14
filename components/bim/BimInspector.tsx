'use client';

import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, FileText, Info, Layers3 } from 'lucide-react';
import type { BimModel } from '@/lib/bim/types';
import { maisonInput, studyAssumptions, type SheetBinding } from '@/lib/bim/maison';
import { reconstructBim } from '@/lib/bim/geometry';
import { BimScene, type BimView } from './BimScene';
import { BimSourceView } from './BimSourceView';
import css from './ProjectBim.module.css';

const number = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const length = (m: number) => number.format(m) + ' m';
const area = (m2: number) => number.format(m2) + ' m²';
const volume = (m3: number) => number.format(m3) + ' m³';

function details(model: BimModel, selected: string) {
  const opening = model.openings.find(item => item.id === selected);
  const plate = model.plates.find(item => item.id === selected);
  const room = model.rooms.find(item => item.id === selected);
  if (opening) {
    const wall = model.walls.find(item => item.id === opening.wallId)!;
    return { element: opening, main: area(opening.areaM2), caption: 'Ouverture à déduire',
      rows: [['Mur associé', wall.label], ['Depuis le départ', length(opening.offsetM)],
        ['Largeur', length(opening.widthM)], ['Hauteur', length(opening.heightM)], ['Allège', length(opening.sillM)]],
      children: [wall] };
  }
  if (room) return { element: room, main: area(room.calculatedAreaSquareMeters), caption: 'Emprise de référence',
    rows: [['Hauteur libre', length(room.heightMeters)], ['Volume géométrique', volume(room.calculatedVolumeCubicMeters)],
      ['Altitude du niveau', length(room.levelElevationMeters)]], children: [] };
  if (plate) return { element: plate, main: area(plate.areaM2), caption: 'Surface du plan',
    rows: [['Projection horizontale', area(plate.projectedAreaM2)], ['Altitude relative', length(plate.zM)],
      ['Épaisseur supposée', length(plate.thicknessM)], ['Volume indicatif', volume(plate.volumeM3)]], children: [] };
  const wall = model.walls.find(item => item.id === selected) ?? model.walls[0];
  const children = model.openings.filter(o => o.wallId === wall.id);
  return { element: wall, main: area(wall.netAreaM2), caption: 'Surface nette sur une face',
    rows: [['Longueur', length(wall.lengthM)], ['Hauteur', length(wall.heightM)],
      ['Surface brute', area(wall.grossAreaM2)], ['Ouvertures', area(children.reduce((sum,o) => sum + o.areaM2, 0))],
      ['Volume indicatif', volume(wall.volumeM3)]], children };
}

function Inspection({ model, bindings }: { model: BimModel; bindings: SheetBinding[] }) {
  const [selected, select] = useState('sud');
  const [sourceId, open] = useState('');
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<BimView>('3d');
  const visit = (id: string) => {
    open(id);
    requestAnimationFrame(() => {
      viewport.current?.focus({ preventScroll: true });
      viewport.current?.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
  };
  const elements = [...model.rooms, ...model.walls, ...model.openings, ...model.plates];
  const roof = model.plates.find(p => p.kind === 'roof');
  const pick = (id: string) => {
    select(id);
    open('');
    if (id === roof?.id) setView('roof');
    else if (view === 'roof') setView('3d');
  };
  const changeView = (next: BimView) => {
    setView(next);
    if (next === 'roof' && roof) select(roof.id);
    else if (selected === roof?.id) select('sud');
  };
  const summary = details(model, selected);
  const sheet = bindings.find(s => s.role === sourceId);
  const src = model.sources.find(s => s.id === summary.element.sourceId)!;
  const level = model.levels.find(l => l.id === summary.element.levelId)!;
  const net = model.walls.reduce((total, w) => total + w.netAreaM2, 0);

  return <>
    <dl className={css.metrics}>
      <div><dt>Emprise</dt><dd>{area(model.rooms[0].calculatedAreaSquareMeters)}</dd></div>
      <div><dt>Murs nets · 1 face</dt><dd>{area(net)}</dd></div>
      <div><dt>Ouvertures</dt><dd>{model.openings.length}</dd></div>
    </dl>
    <div className={css.workbench}>
      <div ref={viewport} className={css.viewport} tabIndex={-1} role="group"
        aria-label={sheet ? 'Pièce du dossier' : 'Vue du bâtiment'}>
        {sheet
          ? <BimSourceView key={sheet.versionId} sheet={sheet}/>
          : <BimScene model={model} selected={selected} select={pick} view={view} changeView={changeView}/>}
        <div className={css.legend}>
          <div><Layers3 size={15}/>{level.label}</div>
          {sheet
            ? <button type="button" onClick={() => visit('')}><ArrowLeft size={16}/>Retour à la maquette</button>
            : <span>Choisissez un élément pour lire ses cotes.</span>}
        </div>
      </div>
      <div className={css.details}>
        <label className={css.label}>Élément inspecté
          <select value={selected} onChange={event => pick(event.target.value)}>
            {elements.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <div className={css.amount} aria-live="polite">
          <strong>{summary.main}</strong><span>{summary.caption}</span>
        </div>
        <dl className={css.measurements}>
          {summary.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        {!!summary.children.length && <div className={css.links}>
          {summary.children.map(o => <button key={o.id} type="button" onClick={() => pick(o.id)}>
            {o.label}<ChevronRight size={14}/>
          </button>)}
        </div>}
        <button type="button" className={css.openSource} onClick={() => visit(src.id)}
          aria-pressed={src.id === sourceId}>
          <FileText size={16}/>{src.id === 'plan' ? 'Voir le plan' : 'Voir la façade'} · p. {src.page}
        </button>
      </div>
    </div>
    <details className={css.trail}>
      <summary>Sources, échelle et hypothèses</summary>
      {model.sources.map(source => <div key={source.id}>
        <button type="button" onClick={() => visit(source.id)}>{source.label} · page {source.page}</button>
        <p>Largeur de référence de 10,80 m pour 594 points. Contrôle de {length(source.control!.metres)} à ±10 mm.</p>
        <code>SHA-256 {source.digest}</code>
      </div>)}
      <p>Repère en mètres, X vers l’est, Y vers le nord, altitude depuis le plancher. La géométrie des murs suit le contour extérieur. La façade fournit les dimensions des ouvertures, la hauteur libre et le niveau haut.</p>
      <p><Info size={15}/> Les épaisseurs de {studyAssumptions.wall * 100} cm pour les murs, {studyAssumptions.slab * 100} cm pour la dalle et {studyAssumptions.roof * 100} cm pour la couverture sont des hypothèses. Les volumes nominaux ne corrigent pas les jonctions. L’emprise ne donne pas la surface habitable.</p>
      <p>Dossier synthétique. Échange IFC et transfert au devis fermés.</p>
    </details>
  </>;
}

export function BimInspector({ bindings, revision, controlMm }: {
  bindings: SheetBinding[]; revision: number; controlMm: number;
}) {
  const result = useMemo(() => reconstructBim(maisonInput(bindings, revision, controlMm)), [bindings, revision, controlMm]);
  if (!result.ok) return <div role="alert" className={css.alert}>
    Géométrie à vérifier. Aucune quantité validée.
    <ul>{result.issues.slice(0, 5).map((issue, i) => <li key={i}>{issue.message}</li>)}</ul>
  </div>;
  return <Inspection model={result.model} bindings={bindings}/>;
}
