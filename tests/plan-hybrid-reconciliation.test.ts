import { describe, expect, it } from 'vitest';
import {
  reconcilePlanDossier,
  type DossierPage,
} from '@/lib/plans-metres/dossier';
import type { HybridRecordedReview } from '@/lib/plans-metres/hybrid-review';
import { recordedHybridReview } from '@/lib/plans-metres/hybrid-review';
import type { TakeoffFact, TakeoffSource } from '@/lib/plans-metres/takeoff';

const source = (versionId: string, bounds: TakeoffSource['bounds']): TakeoffSource => ({
  documentId: versionId,
  documentVersionId: versionId,
  page: 1,
  normalizedPoints: [],
  bounds,
});

function fact(
  versionId: string,
  id: string,
  type: TakeoffFact['type'],
  value: string | number,
  bounds: NonNullable<TakeoffSource['bounds']>,
  unit?: string,
  status: TakeoffFact['status'] = 'proposed',
): TakeoffFact {
  return {
    id,
    type,
    label: id,
    value,
    unit,
    confidence: 1,
    status,
    source: source(versionId, bounds),
    hypotheses: [],
  };
}

function page(name: string, versionId: string, facts: TakeoffFact[], hybridReview?: HybridRecordedReview): DossierPage {
  return {
    key: `${versionId}:1`,
    document: {
      id: versionId,
      versionId,
      version: 1,
      name,
      file: {} as File,
      sizeBytes: 1,
      pageCount: 1,
    },
    page: 1,
    pageSize: { width: 800, height: 560, unit: 'pt' },
    needsOcr: false,
    hybridReview,
    analysis: { facts, measurements: [], missingData: [], contradictions: [] },
  };
}

const review = (observations: HybridRecordedReview['observations']): HybridRecordedReview => ({
  model: 'recorded-provider',
  status: 'completed',
  observations,
});

describe('rapprochement hybride local et multimodal enregistré', () => {
  it('réutilise uniquement une réponse enregistrée dont le SHA-256 correspond', () => {
    expect(recordedHybridReview('7058d037a3565a7f6ea8a94e8d971675137c698401cbd2099dc232d87f26b590'))
      .toMatchObject({ model: 'gpt-6.2-sol', observations: expect.any(Array) });
    expect(recordedHybridReview('sha-inconnu')).toBeUndefined();
  });

  it('décompose une observation groupée sans changer les catégories ni créer de quantité', () => {
    const floor = page('Villa A RDC.pdf', 'floor', [
      fact('floor', 'room-salon', 'room', 'SALON', { x: .24, y: .54, width: .08, height: .04 }),
      fact('floor', 'dimension-5m', 'dimension', 5, { x: .25, y: .91, width: .08, height: .04 }, 'm'),
    ], review([{ kind: 'room', text: 'SALON ; 5.00 m', zone: [.22, .52, .35, .98], evidence: 'written' }]));

    const result = reconcilePlanDossier([floor]);

    expect(result.hybridProposals).toEqual([
      expect.objectContaining({
        ouvrageId: 'floor:1:room-salon',
        localFactId: 'room-salon',
        observationText: 'SALON',
        status: 'corroborated',
        categoryMismatch: false,
        requiresHumanReview: true,
      }),
      expect.objectContaining({
        ouvrageId: 'floor:1:dimension-5m',
        localFactId: 'dimension-5m',
        observationText: '5.00 m',
        status: 'corroborated',
        categoryMismatch: true,
        requiresHumanReview: true,
      }),
    ]);
    expect(result.hybridProposals.every(item => !('quantity' in item))).toBe(true);
    expect(floor.analysis.measurements).toEqual([]);
  });

  it('reprend la source locale quand la zone visuelle est trop large', () => {
    const section = page('Villa A RDC Coupe.pdf', 'section', [
      fact('section', 'height-salon', 'height', 2.5, { x: .52, y: .52, width: .08, height: .04 }, 'm'),
    ], review([{ kind: 'dimension', text: 'HSP SALON: 2.50 m', zone: [0, 0, 1, 1], evidence: 'written' }]));

    const [proposal] = reconcilePlanDossier([section]).hybridProposals;

    expect(proposal).toMatchObject({
      localFactId: 'height-salon',
      status: 'relocated',
      zoneStatus: 'invalid',
      source: { bounds: { x: .52, y: .52, width: .08, height: .04 } },
    });
  });

  it('ne transforme pas une ambiguïté narrative en fait local', () => {
    const floor = page('Villa A RDC.pdf', 'narrative', [
      fact('narrative', 'room-salon', 'room', 'SALON', { x: .25, y: .25, width: .08, height: .04 }),
    ], review([{
      kind: 'ambiguity',
      text: 'Le contour du SALON reste à confirmer.',
      zone: [.2, .2, .4, .4],
      evidence: 'uncertain',
    }]));

    const [proposal] = reconcilePlanDossier([floor]).hybridProposals;

    expect(proposal).toMatchObject({ status: 'unmatched', localFactId: undefined, categoryMismatch: false });
  });

  it('décompose aussi les faits unitaires enregistrés sur plusieurs lignes', () => {
    const floor = page('Villa A RDC.pdf', 'multiline', [
      fact('multiline', 'dimension-4m', 'dimension', 4, { x: .03, y: .58, width: .04, height: .03 }, 'm'),
      fact('multiline', 'dimension-5m', 'dimension', 5, { x: .25, y: .76, width: .04, height: .03 }, 'm'),
      fact('multiline', 'dimension-3m', 'dimension', 3, { x: .54, y: .76, width: .04, height: .03 }, 'm'),
    ], review([{
      kind: 'dimension',
      text: '4.00 m\n5.00 m\n3.00 m',
      zone: [.01, .57, .64, .98],
      evidence: 'written',
    }]));

    const proposals = reconcilePlanDossier([floor]).hybridProposals;

    expect(proposals.map(item => item.localFactId)).toEqual(['dimension-4m', 'dimension-5m', 'dimension-3m']);
  });

  it('compare une échelle entière sans confondre 1:50 et 1:500', () => {
    const wrongScale = page('Villa A RDC.pdf', 'scale-500', [
      fact('scale-500', 'scale-50', 'scale', '1:50', { x: .8, y: .04, width: .1, height: .04 }),
    ], review([{ kind: 'scale', text: 'ECHELLE 1:500', zone: [.75, .02, .95, .1], evidence: 'written' }]));
    const exactScale = page('Villa A RDC.pdf', 'scale-50', [
      fact('scale-50', 'scale-50', 'scale', '1:50', { x: .8, y: .04, width: .1, height: .04 }),
    ], review([{ kind: 'scale', text: 'ECHELLE 1 / 50', zone: [.75, .02, .95, .1], evidence: 'written' }]));
    const decimalScale = page('Villa A RDC.pdf', 'scale-decimal', [
      fact('scale-decimal', 'scale-50', 'scale', '1:50', { x: .8, y: .04, width: .1, height: .04 }),
    ], review([{ kind: 'scale', text: 'ECHELLE 1:50.5', zone: [.75, .02, .95, .1], evidence: 'written' }]));

    expect(reconcilePlanDossier([wrongScale]).hybridProposals[0]).toMatchObject({ status: 'unmatched', localFactId: undefined });
    expect(reconcilePlanDossier([decimalScale]).hybridProposals[0]).toMatchObject({ status: 'unmatched', localFactId: undefined });
    expect(reconcilePlanDossier([exactScale]).hybridProposals[0]).toMatchObject({ localFactId: 'scale-50' });
  });

  it('lie chaque unité à sa valeur et refuse les surfaces ou volumes comme longueurs', () => {
    const area = page('Villa A RDC.pdf', 'area-unit', [
      fact('area-unit', 'length-5m', 'dimension', 5, { x: .2, y: .2, width: .1, height: .04 }, 'm'),
    ], review([{ kind: 'dimension', text: 'Surface: 5 m²', zone: [.1, .1, .4, .3], evidence: 'written' }]));
    const volume = page('Villa A RDC.pdf', 'volume-unit', [
      fact('volume-unit', 'length-5m', 'dimension', 5, { x: .2, y: .2, width: .1, height: .04 }, 'm'),
    ], review([{ kind: 'dimension', text: 'Volume: 5 m³', zone: [.1, .1, .4, .3], evidence: 'written' }]));
    const unitPrefix = page('Villa A RDC.pdf', 'unit-prefix', [
      fact('unit-prefix', 'length-5m', 'dimension', 5, { x: .2, y: .2, width: .1, height: .04 }, 'm'),
    ], review([{ kind: 'dimension', text: '5 matériaux', zone: [.1, .1, .4, .3], evidence: 'written' }]));
    const mixed = page('Villa A RDC.pdf', 'mixed-units', [
      fact('mixed-units', 'length-5m', 'dimension', 5, { x: .2, y: .2, width: .1, height: .04 }, 'm'),
      fact('mixed-units', 'length-2m', 'dimension', 2, { x: .5, y: .2, width: .1, height: .04 }, 'm'),
    ], review([{ kind: 'dimension', text: '5 cm x 2 m', zone: [.1, .1, .7, .3], evidence: 'written' }]));

    expect(reconcilePlanDossier([area]).hybridProposals[0]).toMatchObject({ status: 'unmatched', localFactId: undefined });
    expect(reconcilePlanDossier([volume]).hybridProposals[0]).toMatchObject({ status: 'unmatched', localFactId: undefined });
    expect(reconcilePlanDossier([unitPrefix]).hybridProposals[0]).toMatchObject({ status: 'unmatched', localFactId: undefined });
    expect(reconcilePlanDossier([mixed]).hybridProposals[0]).toMatchObject({ localFactId: 'length-2m' });
  });

  it('donne la priorité altimétrique à NGF et vérifie son unité éventuelle', () => {
    const collision = page('Villa A Plan de masse.pdf', 'ngf-collision', [
      fact('ngf-collision', 'length-113', 'dimension', 113.7, { x: .2, y: .2, width: .1, height: .04 }, 'm'),
      fact('ngf-collision', 'altitude-113', 'altitude', 113.7, { x: .5, y: .2, width: .1, height: .04 }, 'm'),
    ], review([{ kind: 'dimension', text: '+113.70 m NGF', zone: [.1, .1, .7, .3], evidence: 'written' }]));
    const wrongUnit = page('Villa A Plan de masse.pdf', 'ngf-cm', [
      fact('ngf-cm', 'altitude-113', 'altitude', 113.7, { x: .5, y: .2, width: .1, height: .04 }, 'm'),
    ], review([{ kind: 'level', text: '+113.70 cm NGF', zone: [.1, .1, .7, .3], evidence: 'written' }]));
    const ngfArea = page('Villa A Plan de masse.pdf', 'ngf-area', [
      fact('ngf-area', 'altitude-5', 'altitude', 5, { x: .5, y: .2, width: .1, height: .04 }, 'm'),
    ], review([{ kind: 'level', text: '5 m² NGF', zone: [.1, .1, .7, .3], evidence: 'written' }]));
    const ngfMillimeterArea = page('Villa A Plan de masse.pdf', 'ngf-mm-area', [
      fact('ngf-mm-area', 'altitude-5', 'altitude', 5, { x: .5, y: .2, width: .1, height: .04 }, 'm'),
    ], review([{ kind: 'level', text: '5 mm² NGF', zone: [.1, .1, .7, .3], evidence: 'written' }]));

    expect(reconcilePlanDossier([collision]).hybridProposals[0]).toMatchObject({
      localFactId: 'altitude-113',
      localFactType: 'altitude',
      categoryMismatch: true,
    });
    expect(reconcilePlanDossier([wrongUnit]).hybridProposals[0]).toMatchObject({ status: 'unmatched', localFactId: undefined });
    expect(reconcilePlanDossier([ngfArea]).hybridProposals[0]).toMatchObject({ status: 'unmatched', localFactId: undefined });
    expect(reconcilePlanDossier([ngfMillimeterArea]).hybridProposals[0]).toMatchObject({ status: 'unmatched', localFactId: undefined });
  });

  it('laisse deux faits locaux équivalents sans rapprochement arbitraire', () => {
    const duplicateFacts = page('Villa A RDC.pdf', 'equivalent', [
      fact('equivalent', 'room-salon-a', 'room', 'SALON', { x: .2, y: .2, width: .1, height: .04 }),
      fact('equivalent', 'room-salon-b', 'room', 'SALON', { x: .5, y: .2, width: .1, height: .04 }),
    ], review([{ kind: 'room', text: 'SALON', zone: [.1, .1, .7, .3], evidence: 'written' }]));

    expect(reconcilePlanDossier([duplicateFacts]).hybridProposals[0])
      .toMatchObject({ status: 'unmatched', localFactId: undefined });
  });

  it('conserve NGF comme altitude même si le fournisseur l’a classé comme niveau', () => {
    const site = page('Villa A Plan de masse.pdf', 'site', [
      fact('site', 'altitude-ngf', 'altitude', 113.7, { x: .55, y: .39, width: .14, height: .04 }, 'm'),
    ], review([{ kind: 'level', text: '+113.70 NGF', zone: [.44, .23, .73, .37], evidence: 'written' }]));

    const [proposal] = reconcilePlanDossier([site]).hybridProposals;

    expect(proposal).toMatchObject({
      localFactId: 'altitude-ngf',
      localFactType: 'altitude',
      categoryMismatch: true,
      status: 'relocated',
    });
    expect(proposal.localFactType).not.toBe('dimension');
  });

  it('distingue une cote en attente de revue d’une contradiction documentée', () => {
    const floor = page('Villa A RDC.pdf', 'floor', [
      fact('floor', 'edge', 'dimension', 5, { x: .20, y: .73, width: .08, height: .04 }, 'm', 'blocked'),
    ], review([{ kind: 'dimension', text: '5 m', zone: [.17, .70, .31, .79] }]));

    const result = reconcilePlanDossier([floor]);
    expect(result.hybridProposals).toEqual([
      expect.objectContaining({ localFactId: 'edge', status: 'pending_review', requiresHumanReview: true }),
    ]);
    expect(floor.analysis.measurements).toHaveLength(0);
    expect(floor.analysis.facts[0].status).toBe('blocked');
  });

  it('transmet le blocage déterministe des pentes contradictoires du même pan', () => {
    const roof = page('Villa A Toiture.pdf', 'roof', [
      fact('roof', 'slope-30', 'angle', 30, { x: .20, y: .73, width: .08, height: .04 }, '%', 'blocked'),
      fact('roof', 'slope-40', 'angle', 40, { x: .58, y: .47, width: .12, height: .04 }, '%', 'blocked'),
    ], review([
      { kind: 'annotation', text: 'PENTE 30 %', zone: [.17, .70, .31, .79], evidence: 'written' },
      { kind: 'annotation', text: 'PENTE DU MEME PAN 40 %', zone: [.57, .45, .73, .53], evidence: 'written' },
    ]));
    roof.analysis.contradictions = [{
      factIds: ['slope-30', 'slope-40'],
      message: 'Pentes incompatibles pour le même pan : 30 % et 40 %.',
    }];

    const result = reconcilePlanDossier([roof]);

    expect(result.hybridProposals.map(item => item.status)).toEqual(['contradictory', 'contradictory']);
    expect(result.blockedPages).toEqual(new Set(['roof:1']));
    expect(result.issues[0].message).toContain('Pentes incompatibles');
  });

  it('ne croise ni les bâtiments ni une planche dont l’identité spatiale est incomplète', () => {
    const villaA = page('Villa A RDC.pdf', 'a', [], review([
      { kind: 'room', text: 'BUREAU', zone: [.2, .2, .4, .4], evidence: 'written' },
    ]));
    const villaB = page('Villa B RDC.pdf', 'b', [
      fact('b', 'room-bureau', 'room', 'BUREAU', { x: .25, y: .25, width: .08, height: .04 }),
    ]);
    const unidentified = page('Plan.pdf', 'unknown', [
      fact('unknown', 'room-salon', 'room', 'SALON', { x: .25, y: .25, width: .08, height: .04 }),
    ], review([{ kind: 'room', text: 'SALON', zone: [.2, .2, .4, .4], evidence: 'written' }]));

    const result = reconcilePlanDossier([villaA, villaB, unidentified]);

    expect(result.hybridProposals).toEqual([
      expect.objectContaining({ pageKey: 'a:1', status: 'unmatched', localFactId: undefined }),
      expect.objectContaining({ pageKey: 'unknown:1', status: 'blocked_identity', localFactId: 'room-salon' }),
    ]);
    expect(result.hybridProposals.some(item => item.pageKey === 'a:1' && item.localFactId === 'room-bureau')).toBe(false);
  });
});
