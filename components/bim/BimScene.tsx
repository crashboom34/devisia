'use client';

import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Box, Eye, EyeOff, Map, RotateCcw, RotateCw, Scan } from 'lucide-react';
import type { BimModel, ModelWall, Point2, Point3 } from '@/lib/bim/types';
import { camera, openingBounds, raised, wallCorners } from '@/lib/bim/projection';
import css from './ProjectBim.module.css';

const round = (p: Point2) => p.x.toFixed(2) + ',' + p.y.toFixed(2);
const midpoint = (a: Point3, b: Point3) => ({ x: (a.x + b.x)/2, y: (a.y + b.y)/2, z: (a.z + b.z)/2 });
const normalAngle = (n: number) => ((n % 360) + 360) % 360;
const baseAngle = 30;

export type BimView = '3d' | 'plan' | 'roof';

export function BimScene({ model, selected, select, view, changeView }: {
  model: BimModel; selected: string; select: (id: string) => void;
  view: BimView; changeView: (next: BimView) => void;
}) {
  const [yaw, rotate] = useState(baseAngle);
  const roof = view === 'roof';
  const overhead = view === 'plan';
  const action = useRef<{ pointerId: number; x: number; start: number } | null>(null);
  const moved = useRef(false);
  const sceneId = useId().replace(/:/g, '');
  const project = useMemo(() => camera(model, yaw, overhead), [model, yaw, overhead]);
  const xy = (p: Point3) => round(project.point(p));
  const poly = (points: Point3[]) => points.map(xy).join(' ');
  const path = (points: Point3[]) => 'M' + points.map(xy).join('L') + 'Z';
  const pivot = (degrees: number) => { if (overhead) changeView('3d'); rotate(normalAngle(yaw + degrees)); };
  function drag(e: PointerEvent<SVGSVGElement>) {
    if (action.current?.pointerId !== e.pointerId || overhead) return;
    const dx = e.clientX - action.current.x;
    if (Math.abs(dx) > 4) moved.current = true;
    if (moved.current) rotate(normalAngle(action.current.start + dx * .58));
  }
  function interactive(id: string, label: string) {
    return {
      role: 'button', tabIndex: 0, 'aria-label': 'Inspecter ' + label,
      'aria-pressed': id === selected, className: css.shape,
      onClick: () => { if (!moved.current) select(id); },
      onKeyDown: (e: KeyboardEvent<SVGGElement>) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(id); }
      },
    };
  }
  const picked = (id: string, fallback: string) => id === selected ? '#0d756b' : fallback;
  const walls = [...model.walls].sort((a, b) =>
    project.depth(midpoint(b.start, b.end)) - project.depth(midpoint(a.start, a.end)));
  const selectedWall = walls.find(w => w.id === selected);
  const selectedOpening = model.openings.find(o => o.id === selected);
  const base = model.plates.find(p => p.kind === 'slab');
  const items = model.plates.filter(p => p.kind !== 'roof' || (roof && !overhead));
  const gridFloor = base?.top[0]?.z ?? 0;
  const bounds = model.rooms[0]?.footprintMeters ?? [];
  const minX = Math.floor(Math.min(...bounds.map(p => p.x)));
  const minY = Math.floor(Math.min(...bounds.map(p => p.y)));
  const maxX = Math.ceil(Math.max(...bounds.map(p => p.x)));
  const maxY = Math.ceil(Math.max(...bounds.map(p => p.y)));
  const sources = model.rooms[0];
  const centre = project.point({ x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: gridFloor });
  const zz = (x: number, y: number) => ({ x, y, z: gridFloor });
  const dimension = selectedOpening ?? selectedWall;
  const length = selectedOpening?.widthM ?? selectedWall?.lengthM;
  const labelPoint = dimension && project.point(raised(midpoint(dimension.start, dimension.end),
    overhead ? 0 : (selectedOpening?.heightM ?? selectedWall?.heightM ?? 0) + .42));

  function renderWall(wall: ModelWall) {
    const openings = model.openings.filter(o => o.wallId === wall.id);
    const corners = wallCorners(wall, wall.thicknessM);
    const { start, end, heightM } = wall;
    const front = openingBounds(start, end, heightM);
    const facing = project.depth(midpoint(corners[2], corners[3])) > project.depth(midpoint(start, end));
    const shade = Math.abs(start.x - end.x) < .001 ? '#adc4c0' : '#e1eae4';
    const panel = wall.id === selected ? '#99d4c6' : facing ? shade : '#c9d6d1';
    const apertures = openings.map(o => path(openingBounds(o.start, o.end, o.heightM))).join('');
    return <g key={wall.id}>
      <g {...interactive(wall.id, wall.label)} stroke={picked(wall.id, '#4b6261')} strokeWidth={wall.id === selected ? 2 : 1}>
        {!overhead && <>
          <polygon points={poly(openingBounds(start, corners[3], heightM))} fill="#91a8a4"/>
          <polygon points={poly(openingBounds(end, corners[2], heightM))} fill="#869e9b"/>
          <path d={path(front) + apertures} fill={panel} fillRule="evenodd"/>
        </>}
        <polygon points={poly(corners.map(c => raised(c, heightM)))} fill={wall.id === selected ? '#0f8e7c' : '#f8faf2'}/>
      </g>
      {openings.map(o => {
        const threshold = wallCorners({ ...wall, start: o.start, end: o.end, lengthM: o.widthM }, wall.thicknessM);
        const box = openingBounds(o.start, o.end, o.heightM);
        const panes = o.widthM > 2.5 ? 3 : 1;
        return <g key={o.id} {...interactive(o.id, o.label)} stroke={o.id === selected ? '#a84e16' : '#285356'} strokeWidth={o.id === selected ? 2.8 : 1.5}>
          <polygon points={poly(overhead ? threshold : box)}
            fill={o.id === selected ? '#ffc990' : overhead ? '#38998f' : 'url(#' + sceneId + '-glass)'}/>
          {!overhead && Array.from({ length: panes - 1 }, (_, i) => {
            const ratio = (i + 1) / panes;
            const bottom = { ...o.start, x: o.start.x + ratio * (o.end.x - o.start.x), y: o.start.y + ratio * (o.end.y - o.start.y) };
            return <polyline key={i} points={poly([bottom, raised(bottom, o.heightM)])}/>;
          })}
          {!overhead && <polygon points={poly(threshold)} fill="#d2dfd9" strokeWidth="1"/>}
        </g>;
      })}
    </g>;
  }
  function plates(kind: 'roof' | 'base') {
    return items.filter(p => (p.kind === 'roof') === (kind === 'roof')).map(p =>
      <g key={p.id} {...interactive(p.id, p.label)} stroke={picked(p.id, '#38575a')} strokeWidth={p.id === selected ? 2 : 1}>
        {!overhead && p.top.map((point, i, all) => {
          const next = all[(i + 1) % all.length];
          return <polygon key={i} points={poly([point, next, raised(next, -p.thicknessM), raised(point, -p.thicknessM)])} fill="#79918e"/>;
        })}
        <polygon points={poly(p.top)} fill={p.id === selected ? '#99d4c6' : kind === 'roof' ? '#6d8584' : '#f8f6ec'}/>
      </g>);
  }

  return <div className={css.drawing}>
    <div className={css.tools}>
      <div role="group" aria-label="Angle de la maquette">
        <button type="button" aria-pressed={!overhead} onClick={() => changeView('3d')}><Box size={16}/>3D</button>
        <button type="button" aria-pressed={overhead} onClick={() => changeView('plan')}><Map size={16}/>Plan</button>
      </div>
      <button type="button" onClick={() => changeView(roof ? '3d' : 'roof')} aria-pressed={roof}>
        {roof ? <EyeOff size={16}/> : <Eye size={16}/>}Toiture
      </button>
    </div>
    <svg viewBox="0 0 840 485" role="group" aria-label="Maquette du niveau" className={css.scene}
      onPointerDown={e => {
        moved.current = false;
        if (overhead || !e.isPrimary || e.button !== 0) return;
        action.current = { pointerId: e.pointerId, x: e.clientX, start: yaw };
      }}
      onPointerMove={drag}
      onPointerUp={() => { action.current = null; }}
      onPointerLeave={() => { action.current = null; }}
      onPointerCancel={() => { action.current = null; }}>
      <defs>
        <linearGradient id={sceneId + '-glass'} x1="0%" y1="0%" x2="90%" y2="100%">
          <stop stopColor="#eefbf7"/><stop offset=".47" stopColor="#a5cfcd"/><stop offset=".48" stopColor="#94c2c2"/><stop offset="1" stopColor="#579999"/>
        </linearGradient>
      </defs>
      <g stroke="#c6d6cf" strokeWidth="1" opacity=".62" pointerEvents="none">
        {Array.from({ length: 41 }, (_, i) => <g key={i}>
          <polyline points={poly([zz(minX + i - 14, minY - 15), zz(minX + i - 14, maxY + 15)])}/>
          <polyline points={poly([zz(minX - 15, minY + i - 14), zz(maxX + 15, minY + i - 14)])}/>
        </g>)}
      </g>
      {base && <polygon points={poly(base.top)} fill="#284a47" opacity=".12" transform="translate(9 12)"/>}
      {plates('base')}
      {sources && <g {...interactive(sources.id, sources.label)}>
        <polygon points={poly(sources.footprintMeters.map(p => ({...p, z: sources.levelElevationMeters})))}
          fill={sources.id === selected ? '#bde7db' : '#e8e1cf'} fillOpacity={selected === 'dalle' ? .4 : .8}/>
        {overhead && <text x={centre.x} y={centre.y} fontWeight="600" fontSize="23" textAnchor="middle" fill="#435856">
          {sources.calculatedAreaSquareMeters.toLocaleString('fr-FR')} m²
        </text>}
      </g>}
      {walls.map(renderWall)}
      {plates('roof')}
      {labelPoint && length && !(roof && !overhead) && <g pointerEvents="none" transform={'translate(' +
        Math.min(765, Math.max(75, labelPoint.x)) + ' ' + Math.max(24, overhead ? labelPoint.y + 32 : labelPoint.y) + ')'}>
        <rect x="-66" y="-20" width="132" height="40" rx="8" fill="#174846"/>
        <text y="8" fontSize="23" fontWeight="600" textAnchor="middle" fill="#fff">
          {length.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} m
        </text>
      </g>}
      <g transform="translate(51 45)" fill="#284846" aria-hidden="true">
        <g transform={'rotate(' + project.northDeg + ')'}><path d="M0 -20 L9 10 L0 4 L-9 10Z"/></g>
        <text fontSize="17" y="34" textAnchor="middle">N</text>
      </g>
    </svg>
    <div className={css.viewActions}>
      <span>{overhead ? 'Vue en plan' : Math.round(yaw) + '° · Vue 3D'}</span>
      <div>
        <button type="button" aria-label="Pivoter à gauche" onClick={() => pivot(-15)}><RotateCcw size={17}/></button>
        <button type="button" aria-label="Recentrer la vue" onClick={() => { rotate(baseAngle); changeView('3d'); }}><Scan size={17}/></button>
        <button type="button" aria-label="Pivoter à droite" onClick={() => pivot(15)}><RotateCw size={17}/></button>
      </div>
    </div>
  </div>;
}
