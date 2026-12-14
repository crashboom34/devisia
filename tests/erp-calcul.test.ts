import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  SITE_EVENT_LIMIT,
  SiteCalculationError,
  calculateSite,
  previewSiteAction,
  validSiteEvent,
  type SiteDecision,
  type SiteEvent,
  type SiteState,
} from '../lib/erp/calcul';

const TRANSFER_ID = 'a'.repeat(64);

function event(
  revision: number,
  action: SiteEvent['action'],
  payload: Record<string, unknown>,
  hourlyCents: number | null = null,
): SiteEvent {
  return {
    revision,
    requestId: `00000000-0000-4000-8000-${revision.toString(16).padStart(12, '0')}`,
    createdAt: '2026-12-14T10:00:00.000Z',
    action,
    payload,
    hourlyCents,
  } as SiteEvent;
}

function referenceEvents(): SiteEvent[] {
  return [
    event(1, 'schedule', { day: '2026-12-11', start: 480 }),
    event(2, 'approve', { document: 'AV-01' }),
    event(3, 'time', { worker: 'A', day: '2026-12-11', minutes: 195 }, 4600),
    event(4, 'correct', { worker: 'A', day: '2026-12-11', minutes: 180, reason: 'pause' }, 4600),
    event(5, 'time', { worker: 'B', day: '2026-12-11', minutes: 180 }, 4200),
    event(6, 'order', { quantity: 30 }),
    event(7, 'receive', { quantity: 30 }),
    event(8, 'reserve', { quantity: 25 }),
    event(9, 'issue', { quantity: 25 }),
    event(10, 'return', { quantity: 2 }),
    event(11, 'count', { quantity: 7 }),
    event(12, 'document', { document: 'FA-01' }),
    event(13, 'document', { document: 'BT-01' }),
    event(14, 'close', { confirmed: true }),
    event(15, 'simulate', { consent: true, transferId: TRANSFER_ID }),
  ];
}

function expectCode(events: readonly SiteEvent[], code: SiteCalculationError['code']): void {
  try {
    calculateSite(events);
    throw new Error('Le calcul devait échouer.');
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(SiteCalculationError);
    expect((error as SiteCalculationError).code).toBe(code);
  }
}

describe('contrat public du moteur ERP', () => {
  it('expose des types stables pour le navigateur', () => {
    expectTypeOf(calculateSite).parameter(0).toEqualTypeOf<readonly SiteEvent[]>();
    expectTypeOf(calculateSite).returns.toEqualTypeOf<SiteState>();
    expectTypeOf<SiteDecision>().toHaveProperty('action');
    expect(SITE_EVENT_LIMIT).toBe(1_000_000);
  });

  it('accepte les formes contractuelles et refuse toute clé supplémentaire', () => {
    const valid = referenceEvents();
    for (const item of valid) expect(validSiteEvent(item)).toBe(true);

    expect(validSiteEvent({ ...valid[0], unexpected: true })).toBe(false);
    expect(validSiteEvent({ ...valid[0], payload: { day: '2026-12-11', start: 480, unexpected: true } })).toBe(false);
    expect(validSiteEvent({ ...valid[0], hourlyCents: 0 })).toBe(false);
    expect(validSiteEvent({ ...valid[2], hourlyCents: null })).toBe(false);
  });

  it.each([
    [event(1, 'schedule', { day: '2026-12-10', start: 480 }), false],
    [event(1, 'schedule', { day: '2026-12-11', start: 419 }), false],
    [event(1, 'schedule', { day: '2026-12-11', start: 435 }), false],
    [event(1, 'schedule', { day: '2026-12-14', start: 840 }), true],
    [event(1, 'time', { worker: 'A', day: '2026-12-11', minutes: 0 }, 4600), false],
    [event(1, 'time', { worker: 'B', day: '2026-12-11', minutes: 240 }, 4200), true],
    [event(1, 'correct', { worker: 'A', day: '2026-12-11', minutes: 1, reason: 'autre' }, 4600), false],
    [event(1, 'reserve', { quantity: 1.5 }), false],
    [event(1, 'count', { quantity: 0 }), true],
    [event(1, 'count', { quantity: 1_000_001 }), false],
    [event(1, 'simulate', { consent: true, transferId: 'A'.repeat(64) }), false],
  ])('borne strictement les payloads %#', (candidate, expected) => {
    expect(validSiteEvent(candidate)).toBe(expected);
  });

  it('refuse les identifiants, dates, révisions et nombres non finis invalides', () => {
    const base = referenceEvents()[0];
    expect(validSiteEvent({ ...base, revision: 0 })).toBe(false);
    expect(validSiteEvent({ ...base, revision: Number.NaN })).toBe(false);
    expect(validSiteEvent({ ...base, requestId: 'pas-un-uuid' })).toBe(false);
    expect(validSiteEvent({ ...base, createdAt: '2026-12-14' })).toBe(false);
    expect(validSiteEvent({ ...base, payload: { day: '2026-12-11', start: Number.POSITIVE_INFINITY } })).toBe(false);
  });
});

describe('rejeu de référence', () => {
  it('rejoue les 15 décisions sans double imputation', () => {
    const state = calculateSite(referenceEvents());

    expect(state).toMatchObject({
      revision: 15,
      closed: true,
      closeRevision: 14,
      simulated: true,
      currentSlot: { day: '2026-12-11', start: 480, end: 720 },
      approvedChange: true,
      documents: { invoice: true, workTicket: true },
      requirements: { required: 23, missing: 0, excess: 0 },
      stock: {
        ordered: 30,
        received: 30,
        reserved: 0,
        issued: 25,
        returned: 2,
        netIssued: 23,
        projectStockDelta: 7,
        lastCount: { quantity: 7, revision: 11 },
        freshCount: true,
      },
      committedCents: 13_680,
      times: {
        A: { worker: 'A', day: '2026-12-11', minutes: 180, hourlyCents: 4600, costCents: 13_800, correctionCount: 1 },
        B: { worker: 'B', day: '2026-12-11', minutes: 180, hourlyCents: 4200, costCents: 12_600, correctionCount: 0 },
        totalMinutes: 360,
        costCents: 26_400,
      },
      soldCents: 844_700,
      budgetCents: 110_796,
      actualCents: 114_898,
      varianceCents: 4102,
      contributionDirectCents: 729_802,
      outsideScopeActualCents: 0,
    });
    expect(state.costs).toEqual({ materialCents: 37_500, laborCents: 76_800, otherCents: 598 });
  });

  it('détaille budget, réel et contribution par tâche', () => {
    const { tasks } = calculateSite(referenceEvents());
    expect(tasks['GO-01']).toEqual({
      code: 'GO-01', soldCents: 691_200, budgetCents: 23_616, actualCents: 24_120,
      varianceCents: 504, contributionDirectCents: 667_080, status: 'closed',
    });
    expect(tasks['DB-01']).toEqual({
      code: 'DB-01', soldCents: 96_000, budgetCents: 48_540, actualCents: 52_740,
      varianceCents: 4200, contributionDirectCents: 43_260, status: 'closed',
    });
    expect(tasks['EL-01']).toEqual({
      code: 'EL-01', soldCents: 57_500, budgetCents: 38_640, actualCents: 38_038,
      varianceCents: -602, contributionDirectCents: 19_462, status: 'closed',
    });
  });

  it('garde toute contribution nulle tant que le constat n’est pas clos', () => {
    const state = calculateSite(referenceEvents().slice(0, 13));
    expect(state.contributionDirectCents).toBeNull();
    expect(Object.values(state.tasks).every((task) => task.contributionDirectCents === null)).toBe(true);
    expect(state.tasks['EL-01'].actualCents).toBe(38_038);
  });

  it('sépare l’engagé, la réception et la consommation réelle', () => {
    const ordered = calculateSite([
      event(1, 'order', { quantity: 30 }),
      event(2, 'receive', { quantity: 30 }),
    ]);
    expect(ordered.committedCents).toBe(13_680);
    expect(ordered.tasks['EL-01'].actualCents).toBe(0);

    const issued = calculateSite([
      event(1, 'order', { quantity: 30 }),
      event(2, 'receive', { quantity: 30 }),
      event(3, 'reserve', { quantity: 5 }),
      event(4, 'issue', { quantity: 5 }),
    ]);
    expect(issued.committedCents).toBe(13_680);
    expect(issued.tasks['EL-01'].actualCents).toBe(2280);
  });

  it('remplace le temps corrigé au taux historique sans additionner l’ancienne valeur', () => {
    const state = calculateSite([
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'time', { worker: 'A', day: '2026-12-11', minutes: 195 }, 4600),
      event(3, 'correct', { worker: 'A', day: '2026-12-11', minutes: 180, reason: 'pause' }, 4600),
      event(4, 'correct', { worker: 'A', day: '2026-12-11', minutes: 170, reason: 'erreur' }, 4600),
    ]);
    expect(state.times.A).toMatchObject({ minutes: 170, hourlyCents: 4600, costCents: 13_033, correctionCount: 2 });
    expect(state.times.totalMinutes).toBe(170);
    expect(state.times.costCents).toBe(13_033);
  });

  it('applique le taux daté alternatif du 14 décembre', () => {
    const events = referenceEvents()
      .filter((item) => item.action !== 'correct')
      .map((item, index) => {
        const revision = index + 1;
        if (item.action === 'schedule') return event(revision, 'schedule', { day: '2026-12-14', start: 480 });
        if (item.action === 'time' && item.payload.worker === 'A') {
          return event(revision, 'time', { worker: 'A', day: '2026-12-14', minutes: 180 }, 4800);
        }
        if (item.action === 'time' && item.payload.worker === 'B') {
          return event(revision, 'time', { worker: 'B', day: '2026-12-14', minutes: 180 }, 4200);
        }
        return event(revision, item.action, item.payload as Record<string, unknown>, item.hourlyCents);
      });
    const state = calculateSite(events);
    expect(state.times.costCents).toBe(27_000);
    expect(state.tasks['EL-01'].actualCents).toBe(38_638);
    expect(state.actualCents).toBe(115_498);
    expect(state.contributionDirectCents).toBe(729_202);
  });

  it('clôture aussi sans avenant avec un besoin de 21', () => {
    const events = [
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'time', { worker: 'A', day: '2026-12-11', minutes: 180 }, 4600),
      event(3, 'time', { worker: 'B', day: '2026-12-11', minutes: 180 }, 4200),
      event(4, 'order', { quantity: 30 }),
      event(5, 'receive', { quantity: 30 }),
      event(6, 'reserve', { quantity: 21 }),
      event(7, 'issue', { quantity: 21 }),
      event(8, 'count', { quantity: 9 }),
      event(9, 'document', { document: 'FA-01' }),
      event(10, 'document', { document: 'BT-01' }),
      event(11, 'close', { confirmed: true }),
    ];
    const state = calculateSite(events);
    expect(state.requirements).toEqual({ required: 21, missing: 0, excess: 0 });
    expect(state.soldCents).toBe(839_700);
    expect(state.budgetCents).toBe(107_436);
    expect(state.tasks['EL-01'].actualCents).toBe(37_026);
    expect(state.actualCents).toBe(113_886);
  });
});

describe('séquence métier', () => {
  it('exige des révisions sans trou et des requestId uniques', () => {
    expectCode([event(2, 'order', { quantity: 30 })], 'INVALID_REVISION');
    const first = event(1, 'order', { quantity: 30 });
    expectCode([first, { ...event(2, 'receive', { quantity: 30 }), requestId: first.requestId }], 'DUPLICATE_EVENT');
  });

  it('préserve une clôture après plus de 128 corrections', () => {
    const events: SiteEvent[] = [
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'time', { worker: 'A', day: '2026-12-11', minutes: 180 }, 4600),
    ];
    for (let revision = 3; revision <= 132; revision += 1) {
      events.push(event(revision, 'correct', {
        worker: 'A', day: '2026-12-11', minutes: revision % 2 === 0 ? 180 : 179, reason: 'erreur',
      }, 4600));
    }
    events.push(
      event(133, 'time', { worker: 'B', day: '2026-12-11', minutes: 180 }, 4200),
      event(134, 'order', { quantity: 30 }),
      event(135, 'receive', { quantity: 30 }),
      event(136, 'reserve', { quantity: 21 }),
      event(137, 'issue', { quantity: 21 }),
      event(138, 'count', { quantity: 9 }),
      event(139, 'document', { document: 'FA-01' }),
      event(140, 'document', { document: 'BT-01' }),
      event(141, 'close', { confirmed: true }),
    );
    const state = calculateSite(events);
    expect(state).toMatchObject({ revision: 141, closed: true });
    expect(state.times.A).toMatchObject({ minutes: 180, correctionCount: 130 });
  });

  it('replanifie seulement vers un créneau différent avant tout pointage', () => {
    expect(calculateSite([
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'schedule', { day: '2026-12-14', start: 540 }),
    ]).currentSlot).toEqual({ day: '2026-12-14', start: 540, end: 780 });
    expectCode([
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'schedule', { day: '2026-12-11', start: 480 }),
    ], 'DUPLICATE_EVENT');
    expectCode([
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'time', { worker: 'A', day: '2026-12-11', minutes: 180 }, 4600),
      event(3, 'schedule', { day: '2026-12-14', start: 540 }),
    ], 'INVALID_SEQUENCE');
  });

  it('refuse le temps sans créneau, au mauvais jour, en doublon ou au mauvais taux', () => {
    expectCode([event(1, 'time', { worker: 'A', day: '2026-12-11', minutes: 180 }, 4600)], 'MISSING_PREREQUISITE');
    expectCode([
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'time', { worker: 'A', day: '2026-12-14', minutes: 180 }, 4800),
    ], 'INVALID_SEQUENCE');
    expectCode([
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'time', { worker: 'A', day: '2026-12-11', minutes: 180 }, 4600),
      event(3, 'time', { worker: 'A', day: '2026-12-11', minutes: 120 }, 4600),
    ], 'DUPLICATE_EVENT');
    expectCode([
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'time', { worker: 'A', day: '2026-12-11', minutes: 180 }, 4800),
    ], 'INVALID_RATE');
  });

  it('exige un pointage antérieur et une valeur différente pour corriger', () => {
    expectCode([
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'correct', { worker: 'A', day: '2026-12-11', minutes: 180, reason: 'pause' }, 4600),
    ], 'MISSING_PREREQUISITE');
    expectCode([
      event(1, 'schedule', { day: '2026-12-11', start: 480 }),
      event(2, 'time', { worker: 'A', day: '2026-12-11', minutes: 180 }, 4600),
      event(3, 'correct', { worker: 'A', day: '2026-12-11', minutes: 180, reason: 'pause' }, 4600),
    ], 'DUPLICATE_EVENT');
  });

  it('applique l’avenant une seule fois', () => {
    expectCode([
      event(1, 'approve', { document: 'AV-01' }),
      event(2, 'approve', { document: 'AV-01' }),
    ], 'DUPLICATE_EVENT');
  });

  it('impose la commande et la réception complètes et uniques', () => {
    expectCode([event(1, 'receive', { quantity: 30 })], 'MISSING_PREREQUISITE');
    expectCode([
      event(1, 'order', { quantity: 30 }),
      event(2, 'order', { quantity: 30 }),
    ], 'DUPLICATE_EVENT');
    expect(validSiteEvent(event(1, 'order', { quantity: 29 }))).toBe(false);
    expect(validSiteEvent(event(1, 'receive', { quantity: 31 }))).toBe(false);
  });

  it('autorise réservation et libération avant le BR du projet', () => {
    const state = calculateSite([
      event(1, 'reserve', { quantity: 25 }),
      event(2, 'release', { quantity: 25 }),
    ]);
    expect(state.stock.reserved).toBe(0);
    expect(state.stock.received).toBe(0);
  });

  it('refuse sortie avant BR, libération excessive, retour excessif et plafond de 30', () => {
    expectCode([
      event(1, 'reserve', { quantity: 1 }),
      event(2, 'issue', { quantity: 1 }),
    ], 'MISSING_PREREQUISITE');
    expectCode([event(1, 'release', { quantity: 1 })], 'STOCK_INVARIANT');
    expectCode([
      event(1, 'order', { quantity: 30 }),
      event(2, 'receive', { quantity: 30 }),
      event(3, 'return', { quantity: 1 }),
    ], 'STOCK_INVARIANT');
    expectCode([
      event(1, 'reserve', { quantity: 30 }),
      event(2, 'release', { quantity: 1 }),
      event(3, 'reserve', { quantity: 2 }),
    ], 'STOCK_INVARIANT');
  });

  it('exige un inventaire après réception et après le dernier mouvement propre', () => {
    expectCode([event(1, 'count', { quantity: 0 })], 'MISSING_PREREQUISITE');
    expectCode([
      event(1, 'order', { quantity: 30 }),
      event(2, 'receive', { quantity: 30 }),
      event(3, 'count', { quantity: 30 }),
      event(4, 'count', { quantity: 30 }),
    ], 'DUPLICATE_EVENT');

    const state = calculateSite([
      event(1, 'order', { quantity: 30 }),
      event(2, 'receive', { quantity: 30 }),
      event(3, 'count', { quantity: 30 }),
      event(4, 'reserve', { quantity: 1 }),
    ]);
    expect(state.stock.freshCount).toBe(false);
  });

  it('exige FA-01 puis les deux temps, zéro réservation et le besoin net pour BT-01', () => {
    expectCode([event(1, 'document', { document: 'FA-01' })], 'MISSING_PREREQUISITE');
    expectCode([
      event(1, 'order', { quantity: 30 }),
      event(2, 'receive', { quantity: 30 }),
      event(3, 'document', { document: 'BT-01' }),
    ], 'MISSING_PREREQUISITE');
    const wrongNeed = referenceEvents().slice(0, 12).map((item) => (
      item.action === 'return' ? event(item.revision, 'return', { quantity: 1 }) : item
    ));
    expectCode([...wrongNeed, event(13, 'document', { document: 'BT-01' })], 'STOCK_INVARIANT');
  });

  it('fige matière et avenant après BT-01 mais laisse une correction horaire avant clôture', () => {
    const beforeBt = referenceEvents().slice(0, 13);
    expectCode([...beforeBt, event(14, 'return', { quantity: 1 })], 'INVALID_SEQUENCE');
    const corrected = calculateSite([
      ...beforeBt,
      event(14, 'correct', { worker: 'B', day: '2026-12-11', minutes: 170, reason: 'oubli' }, 4200),
    ]);
    expect(corrected.times.B?.minutes).toBe(170);
  });

  it('refuse la clôture tant qu’une précondition manque ou que le count est périmé', () => {
    expectCode([event(1, 'close', { confirmed: true })], 'MISSING_PREREQUISITE');
    const staleCount = [
      ...referenceEvents().slice(0, 11),
      event(12, 'reserve', { quantity: 1 }),
      event(13, 'release', { quantity: 1 }),
      event(14, 'document', { document: 'FA-01' }),
      event(15, 'document', { document: 'BT-01' }),
      event(16, 'close', { confirmed: true }),
    ];
    expectCode(staleCount, 'MISSING_PREREQUISITE');
  });

  it('n’accepte après clôture qu’une simulation unique et consentie', () => {
    const closed = referenceEvents().slice(0, 14);
    expectCode([...closed, event(15, 'count', { quantity: 7 })], 'CLOSED');
    expectCode([event(1, 'simulate', { consent: true, transferId: TRANSFER_ID })], 'MISSING_PREREQUISITE');
    expectCode([
      ...closed,
      event(15, 'simulate', { consent: true, transferId: TRANSFER_ID }),
      event(16, 'simulate', { consent: true, transferId: TRANSFER_ID }),
    ], 'DUPLICATE_EVENT');
    expect(validSiteEvent(event(1, 'simulate', { consent: false, transferId: TRANSFER_ID }))).toBe(false);
  });
});

describe('aide locale à la décision', () => {
  it('prévisualise une décision sans modifier le journal fourni', () => {
    const events = referenceEvents().slice(0, 13);
    const original = JSON.stringify(events);
    const preview = previewSiteAction(events, { action: 'close', payload: { confirmed: true } });
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.state.closed).toBe(true);
      expect(preview.expectedHourlyCents).toBeNull();
    }
    expect(JSON.stringify(events)).toBe(original);
  });

  it('indique le taux attendu et rend les refus métier consultables', () => {
    const events = [event(1, 'schedule', { day: '2026-12-14', start: 480 })];
    const timePreview = previewSiteAction(events, {
      action: 'time', payload: { worker: 'A', day: '2026-12-14', minutes: 180 },
    });
    expect(timePreview).toMatchObject({ ok: true, expectedHourlyCents: 4800 });

    const refusal = previewSiteAction([], { action: 'close', payload: { confirmed: true } });
    expect(refusal).toMatchObject({ ok: false, error: { code: 'MISSING_PREREQUISITE' } });

    const malformed = previewSiteAction([], {
      action: 'reserve', payload: { quantity: Number.NaN, unexpected: true },
    } as unknown as SiteDecision);
    expect(malformed).toMatchObject({ ok: false, error: { code: 'INVALID_EVENT' } });
  });
});
