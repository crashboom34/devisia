'use client';

import { useState } from 'react';
import { compareRoomRectangle } from '@/lib/plans-metres/rectangle-review';
import type { PageCalibration } from '@/lib/plans-metres/geometry';
import type { NormalizedPoint } from '@/lib/plans-metres/types';

const display = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

export function RectangleReview({ points, page, calibration, onPrepare }: {
  points: NormalizedPoint[];
  page: number;
  calibration?: PageCalibration;
  onPrepare: (outline: NormalizedPoint[]) => void;
}) {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [unit, setUnit] = useState<'cm' | 'm'>('cm');
  const row = compareRoomRectangle(points, page, calibration, first, second, unit);
  if (!row) return <p className="w-full text-amber-200">Pour mesurer un rectangle, calibrez la page puis sélectionnez ses deux coins opposés.</p>;
  return <details className="w-full min-w-0 rounded border border-slate-700 p-3">
    <summary className="cursor-pointer py-2 font-medium text-cyan-100">Contrôler une surface rectangulaire</summary>
    <p>Uniquement pour des bords parallèles à la feuille. Pour les décrochements et pièces obliques, tracez le polygone complet. Les cotes saisies servent au contrôle local.</p>
    <div className="my-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {(['Longueur inscrite', 'Largeur inscrite'] as const).map((text, index) =>
        <label key={text}>{text}
          <input inputMode="decimal" maxLength={11} value={index ? second : first}
            className="mt-1 block min-h-11 w-full rounded border border-slate-600 bg-slate-950 px-2 text-base"
            onChange={event => (index ? setSecond : setFirst)(event.target.value)} />
        </label>)}
      <label>Unité des cotes
        <select value={unit} className="mt-1 block min-h-11 w-full rounded bg-slate-950 px-2 text-base"
          onChange={e => { setUnit(e.target.value === 'm' ? 'm' : 'cm'); setFirst(''); setSecond(''); }}>
          <option value="cm">cm</option><option value="m">m</option>
        </select>
      </label>
    </div>
    <div aria-live="polite" className="space-y-1 tabular-nums">
      <p>Contour calibré · {display.format(row.area)} m²</p>
      {row.delta === undefined || row.fromDimensions === undefined
        ? <p>Deux cotes positives sont nécessaires pour comparer.</p>
        : <p>Cotes multipliées · {display.format(row.fromDimensions)} m² · Écart du contour · {display.format(row.delta)} m²</p>}
    </div>
    <button type="button" className="mt-2 min-h-11 rounded border border-cyan-600 px-3 text-cyan-100"
      onClick={() => onPrepare(row.outline)}>Préparer le tracé à vérifier</button>
  </details>;
}
