import { describe, expect, it } from 'vitest';
import { inspectPlanFile, parsePlansCommand, sanitizePlanFileName } from '../lib/plans-metres/validation';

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

  it('requires true page dimensions and normalized finite geometry', () => {
    const valid = {
      action: 'saveMeasurement', documentVersionId: versionId, pageNumber: 1, kind: 'length', label: 'Mur nord',
      quantity: 3.2, unit: 'm', method: 'geometric', assumptions: [],
      source: { page: 1, pageSize: { width: 842, height: 595, unit: 'pt' }, normalizedPoints: [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.2 }], scale: { drawingUnits: 100, realUnits: 4, unit: 'm' } },
    };
    expect(parsePlansCommand(valid, 1000)).toMatchObject({ label: 'Mur nord', source: { pageSize: { width: 842, height: 595 } } });
    expect(() => parsePlansCommand({ ...valid, source: { ...valid.source, pageSize: { width: 0, height: 595, unit: 'pt' } } }, 1000)).toThrow('Source géométrique invalide');
    expect(() => parsePlansCommand({ ...valid, source: { ...valid.source, normalizedPoints: [{ x: 1.1, y: 0 }] } }, 1000)).toThrow('Source géométrique invalide');
  });

  it('rejects suspicious PDFs and accepts bounded passive files', () => {
    const passive = encoder.encode('%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n%%EOF');
    expect(inspectPlanFile(passive, 'application/pdf', 3)).toEqual({ valid: true, pageCount: 1, reason: null });
    const active = encoder.encode('%PDF-1.7\n1 0 obj << /Type /Page /OpenAction 4 0 R >> endobj');
    expect(inspectPlanFile(active, 'application/pdf', 3)).toMatchObject({ valid: false, reason: 'Contenu PDF actif ou incorporé refusé.' });
    const tooMany = encoder.encode('%PDF-1.7\n/Type /Page\n/Type /Page\n');
    expect(inspectPlanFile(tooMany, 'application/pdf', 1)).toMatchObject({ valid: false, pageCount: 2 });
  });
});
