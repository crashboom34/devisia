import type { NormalizedPoint } from './types';
import { displayPointToSource, type PlanRotation } from './view-transform';
import { recognizePlanCanvas } from './ocr';

type Box = { x: number; y: number; width: number; height: number };

export function planZone(width: number, height: number, points: NormalizedPoint[]): Box {
  if (![width, height].every(v => Number.isSafeInteger(v) && v > 0) || points.length !== 2 ||
      points.some(p => ![p.x, p.y].every(v => Number.isFinite(v) && v >= 0 && v <= 1))) {
    throw new Error('Choisissez deux coins sur le plan.');
  }
  const [a, b] = points;
  const x = Math.floor(Math.min(a.x, b.x) * width);
  const y = Math.floor(Math.min(a.y, b.y) * height);
  const w = Math.ceil(Math.max(a.x, b.x) * width) - x;
  const h = Math.ceil(Math.max(a.y, b.y) * height) - y;
  if (Math.min(w, h) < 12) throw new Error('Élargissez la zone à lire.');
  return { x, y, width: w, height: h };
}

export function zoneLineToSource(line: Box, box: Box, width: number, height: number, rotation: PlanRotation): Box {
  const end = { x: line.x + line.width, y: line.y + line.height };
  if (![line.x, line.y, line.width, line.height].every(Number.isFinite) ||
      line.x < 0 || line.y < 0 || line.width <= 0 || line.height <= 0 || end.x > 1 + 1e-9 || end.y > 1 + 1e-9) {
    throw new Error('Repère OCR hors de la zone sélectionnée.');
  }
  const a = displayPointToSource(line, rotation);
  const b = displayPointToSource({ x: Math.min(1, end.x), y: Math.min(1, end.y) }, rotation);
  return {
    x: (box.x + Math.min(a.x, b.x) * box.width) / width,
    y: (box.y + Math.min(a.y, b.y) * box.height) / height,
    width: Math.abs(a.x - b.x) * box.width / width,
    height: Math.abs(a.y - b.y) * box.height / height,
  };
}

// Read the original canvas once. Neither CSS zoom nor the annotation layer
// enters the bitmap. Never merge partial text into billing or quote inputs.
export async function readPlanZone(source: HTMLCanvasElement, points: NormalizedPoint[], rotation: PlanRotation) {
  const { width, height } = source;
  const box = planZone(width, height, points);
  const scale = Math.min(1, Math.sqrt(2_560_000 / (box.width * box.height)), 4096 / Math.max(box.width, box.height));
  const w = Math.floor(box.width * scale);
  const h = Math.floor(box.height * scale);
  if (Math.min(w, h) < 12) throw new Error('Sélectionnez une zone moins étroite.');
  const crop = document.createElement('canvas');
  crop.width = rotation % 180 ? h : w;
  crop.height = rotation % 180 ? w : h;
  try {
    const context = crop.getContext('2d', { alpha: false });
    if (!context) throw new Error('Lecture locale indisponible.');
    context.translate(crop.width / 2, crop.height / 2);
    context.rotate(rotation * Math.PI / 180);
    context.drawImage(source, box.x, box.y, box.width, box.height, -w / 2, -h / 2, w, h);
    const result = await recognizePlanCanvas(
      crop, undefined, 0, { releaseSourceAfterCopy: true },
    );
    return result.textRuns.filter(run => run.confidence >= .5 && run.bounds.width > 0 && run.bounds.height > 0)
      .slice(0, 24).map(run => ({ ...run, bounds: zoneLineToSource(run.bounds, box, width, height, rotation) }));
  } finally {
    crop.width = crop.height = 0;
  }
}
