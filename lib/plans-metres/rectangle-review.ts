import { calculateArea, type PageCalibration } from './geometry';
import type { NormalizedPoint } from './types';

function side(text: string, unit: 'cm' | 'm') {
  if (!/^\d{1,6}(?:[.,]\d{1,4})?$/.test(text.trim())) return undefined;
  const n = Number(text.trim().replace(',', '.')) / (unit === 'cm' ? 100 : 1);
  return n > 0 ? n : undefined;
}

// Only for a rectangle aligned with the source sheet. Keep the two
// computations independent: typed dimensions never alter calibration.
export function compareRoomRectangle(
  corners: NormalizedPoint[], page: number, calibration: PageCalibration | undefined,
  first: string, second: string, unit: 'cm' | 'm',
) {
  if (corners.length !== 2 || !calibration || calibration.page !== page) return undefined;
  const [a, b] = corners;
  const outline = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  const u = side(first, unit);
  const v = side(second, unit);
  const fromDimensions = u && v ? u * v : undefined;
  try {
    const area = calculateArea(outline, calibration);
    return { outline, area, fromDimensions, delta: fromDimensions === undefined ? undefined : area - fromDimensions };
  } catch {
    return undefined;
  }
}
