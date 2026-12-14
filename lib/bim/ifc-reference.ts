import { reconstructBim } from './geometry';
import { maisonInput, type SheetBinding } from './maison';
import type { BimModel } from './types';
import { syntheticSheets } from '../vision/workspace';

const bindings: SheetBinding[] = (['plan', 'facade'] as const).map((role, i) => ({
  role, page: 1, versionId: '00000000-0000-4000-8000-00000000000' + (i + 1),
  version: 1, sha256Hex: syntheticSheets[role], name: role + '.pdf',
}));

// Two fixed synthetic oracles. Neither sheet selection nor dimensions come from an IFC.
function example(upper: boolean) {
  const input = maisonInput(bindings, 1, 6400);
  if (upper) {
    input.levels.push({ id: 'r1', label: 'Étage', elevationM: 3, heightM: 2.7 });
    input.rooms.push({ ...input.rooms[0], id: 'chambre', label: 'Chambre', levelId: 'r1',
      measurementId: 'piece-etage', measuredVolumeM3: 186.624 });
    input.plates[1] = { ...input.plates[1], levelId: 'r1', zM: 3, slope: { x: 0, y: .25 } };
    input.plates.push({ ...input.plates[0], kind: 'floor', levelId: 'r1', id: 'plancher',
      label: 'Plancher étage', measurementId: 'plancher-etage' });
  }
  return reconstructBim(input);
}

function matches(expected: unknown, actual: unknown): boolean {
  if (expected === actual) return true;
  if (typeof expected === 'number' && typeof actual === 'number')
    return Number.isFinite(actual) && Math.abs(actual - expected) < 1e-7;
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object') return false;
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length &&
    expected.every((value, i) => matches(value, actual[i]));
  if (Array.isArray(actual)) return false;
  const keys = (value: object) => Object.keys(value).filter(k => Reflect.get(value, k) !== undefined);
  const fields = keys(expected);
  return fields.length === keys(actual).length &&
    fields.every(k => Object.hasOwn(actual, k) && matches(Reflect.get(expected, k), Reflect.get(actual, k)));
}

/** A matching schema or a self-declared profile cannot authorize a different study. */
export function isReferenceStudy(model: BimModel): boolean {
  if (model.revision !== 1 || model.sources.length !== 2 || ![1, 2].includes(model.levels.length)) return false;
  const expected = example(model.levels.length === 2);
  return expected.ok && matches(expected.model, model);
}
