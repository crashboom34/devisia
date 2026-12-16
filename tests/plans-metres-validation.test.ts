import { describe, expect, it, vi } from 'vitest';
import { inspectPlanFile, parsePlansCommand, sanitizePlanFileName, verifyGeometricQuantity } from '../lib/plans-metres/validation';
import { assertPlansBackendTarget, plansApiError } from '../lib/plans-metres/server-auth';
import { mapMeasurement } from '../lib/plans-metres/server-mappers';

const encoder = new TextEncoder();
const versionId = '11111111-1111-4111-8111-111111111111';

describe('Plans and measurements input boundaries', () => {
  it('sanitizes untrusted names and restricts upload metadata', () => {
    expect(sanitizePlanFileName('../plan\u0000.pdf')).toBe('.._plan_.pdf');
    expect(parsePlansCommand({ action: 'createDocument', fileName: 'plan.pdf', mediaType: 'application/pdf', sizeBytes: 1200, classification: 'floor_plan' }, 2000))
      .toMatchObject({ fileName: 'plan.pdf', mediaType: 'application/pdf' });
    expect(() => parsePlansCommand({ action: 'createDocument', fileName: 'plan.svg', mediaType: 'image/svg+xml', sizeBytes: 1200, classification: 'floor_plan' }, 2000)).toThrow('Type de fichier refusé');
    expect(() => parsePlansCommand({ action: 'createDocument', fileName: 'plan.pdf', mediaType: 'application/pdf', sizeBytes: 2001, classification: 'floor_plan' }, 2000)).toThrow('Taille de fichier refusée');
  });

  it('accepts only a bounded recovery identity and no client-controlled file metadata', () => {
    const documentId = '22222222-2222-4222-8222-222222222222';
    const requestId = '33333333-3333-4333-8333-333333333333';
    expect(parsePlansCommand({
      action: 'prepareExpiredScanRecovery', documentId, expiredVersionId: versionId, requestId,
      fileName: 'ignored.pdf', sizeBytes: 1,
    }, 2000)).toEqual({ action: 'prepareExpiredScanRecovery', documentId, expiredVersionId: versionId, requestId });
    expect(() => parsePlansCommand({
      action: 'prepareExpiredScanRecovery', documentId, expiredVersionId: versionId, requestId: 'not-a-uuid',
    }, 2000)).toThrow('Demande de reprise invalide');
  });

  it('requires true page dimensions and normalized finite geometry', () => {
    const valid = {
      action: 'saveMeasurement', documentVersionId: versionId, pageNumber: 1, kind: 'length', label: 'Mur nord',
      quantity: 3.2, unit: 'm', method: 'geometric', assumptions: [],
      source: { page: 1, pageSize: { width: 842, height: 595, unit: 'pt' }, normalizedPoints: [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.2 }], scale: { referencePoints: [{ x: 0.1, y: 0.1 }, { x: 0.6, y: 0.1 }], drawingUnits: 421, realUnits: 4, unit: 'm' } },
    };
    expect(parsePlansCommand(valid, 1000)).toMatchObject({ label: 'Mur nord', source: { pageSize: { width: 842, height: 595 } } });
    expect(() => parsePlansCommand({ ...valid, source: { ...valid.source, pageSize: { width: 0, height: 595, unit: 'pt' } } }, 1000)).toThrow('Source géométrique invalide');
    expect(() => parsePlansCommand({ ...valid, source: { ...valid.source, normalizedPoints: [{ x: 1.1, y: 0 }] } }, 1000)).toThrow('Source géométrique invalide');
  });

  it('maps the Edge/Postgres measurement contract to the client shape', () => {
    expect(mapMeasurement({
      id: versionId, document_version_id: versionId, page_number: 2, kind: 'count',
      label: 'Fenêtres', quantity: '3.000000', unit: 'u', method: 'manual',
      source: { page: 2, lot: 'Menuiserie', pageSize: { width: 100, height: 100, unit: 'px' }, normalizedPoints: [] },
      assumptions: [], status: 'needs_review', validated_at: null,
      created_at: '2026-12-04T00:00:00Z', updated_at: '2026-12-04T00:00:01Z',
    })).toMatchObject({
      documentVersionId: versionId, pageNumber: 2, quantity: 3,
      source: { lot: 'Menuiserie' }, status: 'needs_review', validatedAt: null,
    });
  });

  it('does not expose untyped server error messages', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const response = plansApiError(new Error('secret third-party diagnostic'));
      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toEqual({ error: 'Opération impossible.' });
      expect(logged).toHaveBeenCalledWith('Plans API failure', 'Error');
    } finally {
      logged.mockRestore();
    }
  });

  it('recomputes contractual geometry and rejects forged or crossed measurements', () => {
    const command = parsePlansCommand({
      action: 'saveMeasurement', documentVersionId: versionId, pageNumber: 1, kind: 'length', label: 'Mur', quantity: 4, unit: 'm', method: 'geometric', assumptions: [],
      source: { page: 1, pageSize: { width: 1000, height: 500, unit: 'px' }, normalizedPoints: [{ x: 0.1, y: 0.2 }, { x: 0.5, y: 0.2 }], scale: { referencePoints: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }], drawingUnits: 400, realUnits: 4, unit: 'm' } },
    }, 1000);
    if (command.action !== 'saveMeasurement') throw new Error('Unexpected command');
    expect(verifyGeometricQuantity(command)).toBeCloseTo(4, 8);
    expect(() => verifyGeometricQuantity({ ...command, quantity: 5 })).toThrow('quantité ne correspond pas');
    const crossed = { ...command, kind: 'area' as const, unit: 'm²', quantity: 8, source: { ...command.source, normalizedPoints: [{x:0.1,y:0.1},{x:0.5,y:0.5},{x:0.1,y:0.5},{x:0.5,y:0.1}] } };
    expect(() => verifyGeometricQuantity(crossed)).toThrow('se croise');
  });

  it('keeps volume semantics and verifies the height factor', () => {
    const command = parsePlansCommand({
      action: 'saveMeasurement', documentVersionId: versionId, pageNumber: 1, kind: 'volume', label: 'Volume séjour', quantity: 250, unit: 'm³', method: 'geometric', assumptions: ['Hauteur écrite : 2,50 m.'],
      source: {
        page: 1, pageSize: { width: 1000, height: 1000, unit: 'px' }, heightMeters: 2.5,
        normalizedPoints: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.5 }, { x: 0.1, y: 0.5 }],
        scale: { referencePoints: [{ x: 0.1, y: 0.05 }, { x: 0.5, y: 0.05 }], drawingUnits: 400, realUnits: 10, unit: 'm' },
      },
    }, 1000);
    if (command.action !== 'saveMeasurement') throw new Error('Unexpected command');
    expect(verifyGeometricQuantity(command)).toBeCloseTo(250, 8);
    expect(() => verifyGeometricQuantity({ ...command, source: { ...command.source, heightMeters: undefined } })).toThrow('Unité géométrique invalide');
  });

  it('validates bounded pricing inputs tied to selected measurements', () => {
    const operationKey = '22222222-2222-4222-8222-222222222222';
    expect(parsePlansCommand({
      action: 'createQuoteProposal', measurementIds: [versionId], operationKey,
      pricingInputs: { [versionId]: { wastePercent: 8, packSize: 1.44, unitsPerHour: 4.5 } },
    }, 1000)).toMatchObject({ pricingInputs: { [versionId]: { wastePercent: 8, packSize: 1.44, unitsPerHour: 4.5 } } });
    expect(() => parsePlansCommand({
      action: 'createQuoteProposal', measurementIds: [versionId], operationKey,
      pricingInputs: { [versionId]: { wastePercent: 101 } },
    }, 1000)).toThrow('Taux de perte invalide');
    expect(() => parsePlansCommand({
      action: 'createQuoteProposal', measurementIds: [versionId], operationKey,
      pricingInputs: { [operationKey]: { packSize: 2 } },
    }, 1000)).toThrow('Paramètres de préchiffrage invalides');
  });

  it('rejects suspicious PDFs and accepts bounded passive files', () => {
    const passive = encoder.encode('%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n%%EOF');
    expect(inspectPlanFile(passive, 'application/pdf', 3)).toEqual({ valid: true, pageCount: 1, reason: null });
    const active = encoder.encode('%PDF-1.7\n1 0 obj << /Type /Page /OpenAction 4 0 R >> endobj');
    expect(inspectPlanFile(active, 'application/pdf', 3)).toMatchObject({ valid: false, reason: 'Contenu PDF actif ou incorporé refusé.' });
    const tooMany = encoder.encode('%PDF-1.7\n/Type /Page\n/Type /Page\n');
    expect(inspectPlanFile(tooMany, 'application/pdf', 1)).toMatchObject({ valid: false, pageCount: 2 });
  });

  it('refuses production and requires one explicit isolated Supabase target', () => {
    const previousEnabled = process.env.PLAN_MEASUREMENTS_BACKEND_ENABLED;
    const previousRef = process.env.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF;
    try {
      process.env.PLAN_MEASUREMENTS_BACKEND_ENABLED = 'true';
      process.env.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF = 'isolated-test-ref';
      expect(() => assertPlansBackendTarget('https://isolated-test-ref.supabase.co')).not.toThrow();
      expect(() => assertPlansBackendTarget('https://fwuwzoxanrmsobwfnbxe.supabase.co')).toThrow('Cible de qualification refusée');
      expect(() => assertPlansBackendTarget('https://another-ref.supabase.co')).toThrow('Cible de qualification refusée');
      process.env.PLAN_MEASUREMENTS_BACKEND_ENABLED = 'false';
      expect(() => assertPlansBackendTarget('https://isolated-test-ref.supabase.co')).toThrow('Module de qualification désactivé');
    } finally {
      if (previousEnabled === undefined) delete process.env.PLAN_MEASUREMENTS_BACKEND_ENABLED;
      else process.env.PLAN_MEASUREMENTS_BACKEND_ENABLED = previousEnabled;
      if (previousRef === undefined) delete process.env.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF;
      else process.env.PLAN_MEASUREMENTS_ALLOWED_SUPABASE_REF = previousRef;
    }
  });
});
