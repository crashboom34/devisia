import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('invariants du lecteur Plans et métrés', () => {
  const source = readFileSync(join(process.cwd(), 'components/plans-metres/PlansMetresWorkspace.tsx'), 'utf8');

  it('conserve la géométrie PDF lorsque l’OCR remplace les textes absents', () => {
    const scannedPdfFallback = source.slice(
      source.indexOf("setTakeoffStatus('Page scannée détectée"),
      source.indexOf("setPageText(ocr.textRuns", source.indexOf("setTakeoffStatus('Page scannée détectée")),
    );
    expect(scannedPdfFallback).toContain('input = mergeOcrTextRuns(input, ocr.textRuns)');
    expect(scannedPdfFallback).toContain("setTextOrigin('ocr')");
    expect(scannedPdfFallback).not.toContain('vectorPaths: undefined');
    expect(scannedPdfFallback).not.toContain('pageSize:');
  });

  it('garde le dossier derrière les droits Plans et la lecture automatique', () => {
    expect(source).toContain('capabilityEnabled && localCapabilities.autoTakeoff');
    expect(source).toContain('localOcr={localCapabilities.localOcr === true}');
  });

  it('expose le parcours en huit étapes et le retour immédiat à la source', () => {
    for (const label of ['Documents', 'Analyse intelligente', 'Métrés', 'Vérifications', 'Affinage', 'Achats', 'Visualisation 3D', 'Transfert vers le devis']) {
      expect(source).toContain(`['${label}',`);
    }
    expect(source).toContain('Retrouver la source de ${measurement.label}');
    expect(source).toContain('goToPlan(measurement.documentVersionId, measurement.pageNumber)');
  });
});
