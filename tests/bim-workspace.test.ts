import { describe, expect, it } from 'vitest';
import { syntheticSheets } from '../lib/vision/workspace';
import { parseBimWorkspace, verifiedConfirmation } from '../lib/bim/workspace';

const uid = (n: number) => '13800000-0000-4000-8000-' + String(n).padStart(12, '0');
const projectId = uid(1), organizationId = uid(2);
const measurement = { measurementMm: 6400, expectedMm: 6400, toleranceMm: 10 };
const receipt = {
  status: 'confirmed', projectId, workspaceRevision: 2, confirmationId: uid(9),
  ...measurement, idempotentReplay: false,
};
const payload = () => ({
  projectId, organizationId, accessEnabled: true, blockedReason: null, permission: 'plan_bim_reconstruction',
  requiredPermissions: ['plans_metres', 'plans_3d'], switches: { reconstructionEnabled: true, confirmationEnabled: true },
  importEnabled: false, exportEnabled: false, workspaceRevision: 2,
  sources: (['plan', 'facade'] as const).map((role, i) => ({
    sourceId: uid(i + 11), role, name: role + '.pdf', versionId: uid(i + 15), documentId: uid(i + 17),
    version: 1, page: 1, sha256Hex: syntheticSheets[role], status: 'validated',
  })),
  authorizedRevision: {
    revision: 1, sourceFingerprint: 'd'.repeat(64), createdAt: '2026-12-14T12:15:00Z',
    geometry: { schemaVersion: 1, fixture: 'RIVE-03', widthMm: 10800, depthMm: 6400, ceilingMm: 2800, topMm: 3280 },
  },
  controlMeasurement: {
    status: 'verified', scaleReferencePoints: 594, scaleReferenceMm: 10800, controlReferencePoints: 352,
    expectedMm: 6400, toleranceMm: 10, latestMeasurementMm: 6400, confirmed: true,
  },
  corrections: [{ confirmationId: uid(9), revision: 1, workspaceRevision: 2, previousMeasurementMm: null,
    ...measurement, createdAt: '2026-12-14T12:30:00Z' }],
});

const parse = (v: unknown) => parseBimWorkspace(v, projectId, organizationId);
describe('BIM server contract', () => {
  it('keeps reconstruction separate from exchange and checks revision, tenant and measurement continuity', () => {
    const input = payload();
    expect(parse(input)?.latest).toBe(6400);
    expect(parse({ ...input, switches: { ...input.switches, confirmationEnabled: false } })?.canConfirm).toBe(false);
    for (const patch of [
      { organizationId: uid(5) }, { projectId: uid(6) }, { blockedReason: 'scale_missing' },
      { permission: 'plans_3d' }, { requiredPermissions: ['plans_metres'] },
      { switches: { ...input.switches, reconstructionEnabled: false } },
      { accessEnabled: false }, { exportEnabled: true }, { importEnabled: true }, { workspaceRevision: 3 },
      { corrections: [] }, { corrections: [...input.corrections, ...input.corrections] },
      { authorizedRevision: { ...input.authorizedRevision, geometry: { ...input.authorizedRevision.geometry, widthMm: 99 } } },
      { controlMeasurement: { ...input.controlMeasurement, latestMeasurementMm: 6401 } },
      { controlMeasurement: { ...input.controlMeasurement, scaleReferencePoints: 595 } },
      { controlMeasurement: { ...input.controlMeasurement, expectedMm: 6401 } },
      { controlMeasurement: { ...input.controlMeasurement, toleranceMm: 100 } },
      { sources: [...input.sources].reverse() }, { sources: [input.sources[0]] },
      { sources: [{ ...input.sources[0], status: 'quarantined' }, input.sources[1]] },
      { sources: [input.sources[0], { ...input.sources[1], versionId: input.sources[0].versionId }] },
    ]) expect(parse({ ...input, ...patch })).toBeNull();
  });
  it('allows the operator to start without recording a measurement by default', () => {
    const x = payload();
    const first = parse({ ...x, workspaceRevision: 1, corrections: [],
      controlMeasurement: { ...x.controlMeasurement, confirmed: false, latestMeasurementMm: null } });
    expect(first?.latest).toBeNull();
    expect(first?.workspaceRevision).toBe(1);
  });
  it('checks the returned confirmation against the original request, including an idempotent retry', () => {
    expect(verifiedConfirmation(receipt, projectId, 1, 6400)).toBe(uid(9));
    expect(verifiedConfirmation({ ...receipt, idempotentReplay: true }, projectId, 1, 6400)).toBe(uid(9));
    for (const patch of [{ projectId: uid(99) }, { measurementMm: 6401 }, { workspaceRevision: 4 },
      { status: 'pending' }, { idempotentReplay: 'yes' }]) {
      expect(verifiedConfirmation({ ...receipt, ...patch }, projectId, 1, 6400)).toBeNull();
    }
  });
});
