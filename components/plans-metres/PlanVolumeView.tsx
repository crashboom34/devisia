'use client';

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react';
import { Box, Minus, Plus, RotateCcw, View } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { PlanVolumePoint, PlanVolumeRoom, PlanVolumeScene } from '@/lib/plans-metres/volume-model';

export interface PlanVolumeViewProps {
  scene: PlanVolumeScene;
  selectedMeasurementId?: string;
  onSelectMeasurement?: (measurementId: string) => void;
  className?: string;
}

const PALETTE = ['#0891b2', '#4f46e5', '#059669', '#d97706', '#be185d', '#7c3aed'];
const format = (value: number, unit: string) => `${value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} ${unit}`;

interface Projection {
  point: (point: PlanVolumePoint, elevation: number) => [number, number];
}

function projection(scene: PlanVolumeScene, yaw: number, top: boolean): Projection {
  const bounds = scene.bounds;
  if (!bounds) return { point: () => [0, 0] };
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const ground = Math.min(...scene.rooms.map((room) => room.levelElevationMeters));
  const roof = Math.max(...scene.rooms.map((room) => room.levelElevationMeters + room.heightMeters));
  const centerElevation = (ground + roof) / 2;
  // Fit the whole model throughout rotation, including the space between levels.
  const footprintSpan = Math.max(Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY), 1);
  const projectedHeight = top ? footprintSpan : footprintSpan * .53 + (roof - ground) * .7;
  const scale = Math.min(560 / footprintSpan, 398 / projectedHeight);
  const angle = yaw * Math.PI / 180;
  return {
    point: ({ x, y }, elevation) => {
      const localX = x - centerX;
      const localY = y - centerY;
      const rotatedX = localX * Math.cos(angle) - localY * Math.sin(angle);
      const rotatedY = localX * Math.sin(angle) + localY * Math.cos(angle);
      return top
        ? [rotatedX * scale, rotatedY * scale]
        : [rotatedX * scale, (rotatedY * .53 - (elevation - centerElevation) * .7) * scale];
    },
  };
}

function path(points: Array<[number, number]>) {
  return points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ') + ' Z';
}

function RoomShape({ room, project, color, selected, onSelect }: {
  room: PlanVolumeRoom;
  project: Projection;
  color: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const bottom = room.footprintMeters.map((point) => project.point(point, room.levelElevationMeters));
  const top = room.footprintMeters.map((point) => project.point(point, room.levelElevationMeters + room.heightMeters));
  const sides = room.footprintMeters.map((_, index) => path([
    bottom[index], bottom[(index + 1) % bottom.length], top[(index + 1) % top.length], top[index],
  ]));
  const activate = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect();
    }
  };
  return (
    <g role="button" tabIndex={0} aria-label={`Sélectionner ${room.label}`} onClick={onSelect} onKeyDown={activate}
      className="cursor-pointer outline-none focus-visible:[&>path]:stroke-slate-950">
      {sides.map((side, index) => <path key={index} d={side} fill={color} fillOpacity={selected ? .68 : .38}
        stroke="#0f172a" strokeOpacity=".42" vectorEffect="non-scaling-stroke" />)}
      <path d={path(top)} fill={color} fillOpacity={selected ? .96 : .76} stroke={selected ? '#0f172a' : '#475569'}
        strokeWidth={selected ? 2.5 : 1} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

export function PlanVolumeView({ scene, selectedMeasurementId, onSelectMeasurement, className }: PlanVolumeViewProps) {
  const [yaw, setYaw] = useState(-28);
  const [zoom, setZoom] = useState(1);
  const [top, setTop] = useState(false);
  const [level, setLevel] = useState('all');
  const [localSelection, setLocalSelection] = useState<string>();
  const drag = useRef<{ pointerId: number; x: number; yaw: number } | undefined>(undefined);
  const selectedId = selectedMeasurementId ?? localSelection;
  const visibleRooms = useMemo(() => scene.rooms.filter((room) => level === 'all' || room.level === level)
    .toSorted((a, b) => a.levelElevationMeters - b.levelElevationMeters), [level, scene.rooms]);
  const selected = scene.rooms.find(({ measurementId }) => measurementId === selectedId);
  const project = useMemo(() => projection(scene, yaw, top), [scene, top, yaw]);
  const select = (room: PlanVolumeRoom) => {
    setLocalSelection(room.measurementId);
    onSelectMeasurement?.(room.measurementId);
  };
  const pointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (top) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, x: event.clientX, yaw };
  };
  const pointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    setYaw(drag.current.yaw + (event.clientX - drag.current.x) * .45);
  };
  const pointerEnd = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = undefined;
  };
  const wheel = (event: WheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    setZoom((current) => Math.min(2.2, Math.max(.55, current * (event.deltaY > 0 ? .9 : 1.1))));
  };

  if (!scene.rooms.length) return (
    <section className={cn('rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center', className)}>
      <Box className="mx-auto mb-3 h-8 w-8 text-slate-400" aria-hidden="true" />
      <h3 className="font-semibold text-slate-900">Volume 3D indisponible</h3>
      <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">Ajoutez des contours métriques validés, une altitude de niveau et une hauteur explicite. Aucune géométrie manquante n’est estimée.</p>
      {scene.rejected.length > 0 && <Badge variant="outline" className="mt-4">{scene.rejected.length} entrée{scene.rejected.length > 1 ? 's' : ''} à corriger</Badge>}
    </section>
  );

  return (
    <section className={cn('overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm', className)} aria-label="Vue volumique des plans">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <div className="flex items-center gap-2"><Box className="h-4 w-4 text-cyan-700" aria-hidden="true" /><h3 className="font-semibold text-slate-950">Volumes validés</h3></div>
          <p className="mt-1 text-xs text-slate-500">Glissez pour tourner · molette pour zoomer · cliquez une pièce pour sa mesure</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-medium text-slate-600" htmlFor="plan-volume-level">Niveau</label>
          <select id="plan-volume-level" value={level} onChange={(event) => setLevel(event.target.value)} className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-950">
            <option value="all">Tous</option>
            {scene.levels.map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
          </select>
          <Button type="button" variant={top ? 'primary' : 'outline'} size="sm" onClick={() => setTop((current) => !current)} aria-pressed={top}>
            <View className="mr-1 h-4 w-4" />Dessus
          </Button>
          <Button type="button" variant="outline" size="icon" onClick={() => setZoom((current) => Math.max(.55, current - .15))} aria-label="Réduire"><Minus className="h-4 w-4" /></Button>
          <Button type="button" variant="outline" size="icon" onClick={() => setZoom((current) => Math.min(2.2, current + .15))} aria-label="Agrandir"><Plus className="h-4 w-4" /></Button>
          <Button type="button" variant="outline" size="icon" onClick={() => { setYaw(-28); setZoom(1); setTop(false); }} aria-label="Réinitialiser la vue"><RotateCcw className="h-4 w-4" /></Button>
        </div>
      </header>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="relative min-h-[360px] overflow-hidden bg-[radial-gradient(circle_at_top,#ecfeff,#f8fafc_55%,#e2e8f0)]">
          <svg viewBox="-320 -245 640 490" className={cn('h-[430px] w-full select-none touch-none', top ? 'cursor-default' : 'cursor-grab active:cursor-grabbing')}
            onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerEnd} onWheel={wheel}>
            <g transform={`scale(${zoom})`}>
              {visibleRooms.map((room, index) => <RoomShape key={room.id} room={room} project={project} color={PALETTE[index % PALETTE.length]}
                selected={room.measurementId === selectedId} onSelect={() => select(room)} />)}
            </g>
          </svg>
          <div className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-white/90 px-3 py-1 text-xs text-slate-600 shadow-sm">Repère métrique partagé · {visibleRooms.length} pièce{visibleRooms.length > 1 ? 's' : ''}</div>
        </div>
        <aside className="border-t border-slate-200 bg-white p-4 lg:border-l lg:border-t-0">
          {selected ? <div>
            <Badge className="mb-3">{selected.level}</Badge>
            <h4 className="text-lg font-semibold text-slate-950">{selected.label}</h4>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm text-slate-950">
              <div><dt className="text-xs text-slate-500">Surface</dt><dd className="font-semibold">{format(selected.calculatedAreaSquareMeters, 'm²')}</dd></div>
              <div><dt className="text-xs text-slate-500">Volume</dt><dd className="font-semibold">{format(selected.calculatedVolumeCubicMeters, 'm³')}</dd></div>
              <div><dt className="text-xs text-slate-500">Hauteur</dt><dd className="font-semibold">{format(selected.heightMeters, 'm')}</dd></div>
              <div><dt className="text-xs text-slate-500">Altitude</dt><dd className="font-semibold">{format(selected.levelElevationMeters, 'm')}</dd></div>
            </dl>
            <p className="mt-4 break-words border-t border-slate-100 pt-3 text-xs text-slate-500">Source : {selected.sourceLabel}</p>
            <Button type="button" variant="outline" size="sm" className="mt-3 w-full" onClick={() => select(selected)}>Voir la mesure liée</Button>
          </div> : <div className="py-8 text-center text-sm text-slate-500">Sélectionnez une pièce pour consulter ses valeurs et sa mesure liée.</div>}
          {scene.rejected.length > 0 && <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <strong>{scene.rejected.length} géométrie{scene.rejected.length > 1 ? 's' : ''} non affichée{scene.rejected.length > 1 ? 's' : ''}</strong>
            <p className="mt-1">Données incomplètes ou incohérentes, sans extrapolation.</p>
          </div>}
        </aside>
      </div>
    </section>
  );
}

export default PlanVolumeView;
