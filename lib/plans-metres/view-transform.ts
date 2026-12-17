import type { NormalizedPoint } from './types';

export type PlanRotation = 0 | 90 | 180 | 270;

export interface PlanViewTransform {
  rotation: PlanRotation;
  zoom: number;
  panX: number;
  panY: number;
}

export const MIN_PLAN_ZOOM = 0.5;
export const MAX_PLAN_ZOOM = 4;
export const DEFAULT_PLAN_VIEW: PlanViewTransform = {
  rotation: 0,
  zoom: 1,
  panX: 0,
  panY: 0,
};

export function rotatePlanView(view: PlanViewTransform, direction: -1 | 1): PlanViewTransform {
  const rotation = ((view.rotation + direction * 90 + 360) % 360) as PlanRotation;
  return { ...view, rotation };
}

export function zoomPlanView(view: PlanViewTransform, factor: number): PlanViewTransform {
  if (!Number.isFinite(factor) || factor <= 0) return view;
  const zoom = Math.min(MAX_PLAN_ZOOM, Math.max(MIN_PLAN_ZOOM, view.zoom * factor));
  return { ...view, zoom: Math.round(zoom * 100) / 100 };
}

export function panPlanView(view: PlanViewTransform, deltaX: number, deltaY: number): PlanViewTransform {
  if (![deltaX, deltaY].every(Number.isFinite)) return view;
  return { ...view, panX: view.panX + deltaX, panY: view.panY + deltaY };
}

type FingerPair = readonly [{ x: number; y: number }, { x: number; y: number }];

/** Coordinates in CSS pixels relative to the untransformed plan centre. */
export function pinchPlanView(view: PlanViewTransform, before: FingerPair, after: FingerPair): PlanViewTransform {
  const distance = ([a, b]: FingerPair) => Math.hypot(a.x - b.x, a.y - b.y);
  const oldSpan = distance(before);
  const newSpan = distance(after);
  if (!Number.isFinite(oldSpan + newSpan) || oldSpan < 2 || newSpan < 2) return view;
  const next = zoomPlanView(view, newSpan / oldSpan);
  const ratio = next.zoom / view.zoom;
  const midpoint = ([a, b]: FingerPair, axis: 'x' | 'y') => (a[axis] + b[axis]) / 2;
  return {
    ...next,
    panX: midpoint(after, 'x') - ratio * (midpoint(before, 'x') - view.panX),
    panY: midpoint(after, 'y') - ratio * (midpoint(before, 'y') - view.panY),
  };
}

export function sourcePointToDisplay(point: NormalizedPoint, rotation: PlanRotation): NormalizedPoint {
  switch (rotation) {
    case 90: return { x: 1 - point.y, y: point.x };
    case 180: return { x: 1 - point.x, y: 1 - point.y };
    case 270: return { x: point.y, y: 1 - point.x };
    default: return { ...point };
  }
}

export function displayPointToSource(point: NormalizedPoint, rotation: PlanRotation): NormalizedPoint {
  switch (rotation) {
    case 90: return { x: point.y, y: 1 - point.x };
    case 180: return { x: 1 - point.x, y: 1 - point.y };
    case 270: return { x: 1 - point.y, y: point.x };
    default: return { ...point };
  }
}

export function suggestPlanRotation(
  page: { width: number; height: number } | undefined,
  viewport: { width: number; height: number } | undefined,
): PlanRotation | undefined {
  if (!page || !viewport || page.width <= 0 || page.height <= 0 || viewport.width <= 0 || viewport.height <= 0) {
    return undefined;
  }
  const currentFit = Math.min(viewport.width / page.width, viewport.height / page.height);
  const rotatedFit = Math.min(viewport.width / page.height, viewport.height / page.width);
  return rotatedFit >= currentFit * 1.15 ? 90 : undefined;
}
