import { describe, expect, it } from 'vitest';
import { aperture, camera, panel, points } from '../prototype/vision/projection';
import { referenceCost, visionOperations } from '../lib/vision/rules';
import { analyze, demo, presets } from '../prototype/vision/dossier';
import { allowed, sampleRules, sameSources, simulate, spent, type Ledger, type Order } from '../prototype/vision/simulator';

const now = Date.UTC(2026, 11, 13);
const ledger: Ledger = { company: sampleRules.company, history: [] };
const order: Order = { style: presets[0].style, view: 'exterior', model: 'sunburst' };

describe('Vision — dossier synthétique', () => {
  it('rapproche les trois pièces et calcule une emprise, sans inventer de surface habitable', () => {
    const analysis = analyze(demo);
    if (!analysis.ok) throw new Error(analysis.reason);
    expect(analysis.footprint).toBeCloseTo(69.12);
    expect(analysis.apertureArea).toBeCloseTo(15.8968);
    expect(analysis.refs).toEqual(['P01 · C', 'F02 · B', 'V03 · A']);
  });
  it.each([
    { depth: NaN }, { width: 9.7 }, { top: 2.4 }, { openings: [] },
    { openings: [demo.openings[0], { ...demo.openings[1], x: 4.1 }] },
    { openings: [{ ...demo.openings[0], sill: 0.6 }] },
    { sheets: [demo.sheets[0], demo.sheets[0], demo.sheets[1]] },
  ])('refuse un dossier incomplet ou des ouvertures incompatibles %#', change => {
    const invalid = { ...demo, ...change };
    expect(analyze(invalid).ok).toBe(false);
    expect(simulate(sampleRules, ledger, invalid, order, now).ok).toBe(false);
  });
});

describe('Vision — simulation sans facturation', () => {
  it('lie toutes les opérations aux deux capacités fermées du catalogue', () => {
    expect(visionOperations.map(x => [x.key, x.feature])).toEqual([
      ['analysis', 'plan_vision'], ['palette', 'plan_vision'], ['exterior', 'architectural_render'],
      ['interior', 'architectural_render'], ['compare', 'plan_vision'], ['history', 'plan_vision'],
    ]);
  });
  it('sépare les jetons entrants et sortants, sans inventer de cache', () => {
    expect(referenceCost('flare', 4)).toBe(158032);
    expect(referenceCost('sunburst', 1)).toBe(39508);
    expect(referenceCost('gemini', 1)).toBe(36654);
    expect(() => referenceCost('invalid' as never, 1)).toThrow();
    for (const n of [0, -1, 1.5, 5, NaN, Infinity]) expect(() => referenceCost('flare', n)).toThrow();
  });
  it.each(['starter', 'business', 'pro'] as const)('accepte une affectation explicite de l’offre %s', plan => {
    const rules = structuredClone(sampleRules);
    rules.plan = plan;
    rules.features.architectural_render.tiers = [plan];
    expect(allowed(rules, 'architectural_render', now)).toBe(true);
    rules.features.architectural_render.denied = true;
    expect(allowed(rules, 'architectural_render', now)).toBe(false);
  });
  it('fait primer la suspension et le refus sur le cadeau temporaire sans altérer l’historique', () => {
    const rules = structuredClone(sampleRules);
    const permission = rules.features.architectural_render;
    permission.tiers = [];
    permission.grant = { company: rules.company, from: now, until: now + 100, revoked: false };
    const accepted = simulate(rules, ledger, demo, order, now);
    if (!accepted.ok) throw new Error(accepted.reason);
    const history = accepted.ledger;
    const saved = structuredClone(history);
    const blocked = (at = now) => expect(simulate(rules, history, demo, order, at).ok).toBe(false);
    blocked(now - 1);
    blocked(now + 100);
    permission.suspended = true;
    blocked();
    permission.suspended = false;
    permission.denied = true;
    blocked();
    permission.denied = false;
    permission.grant.revoked = true;
    blocked();
    permission.grant.revoked = false;
    permission.grant.company = 'autre';
    blocked();
    permission.grant.company = rules.company;
    rules.features.plan_vision.suspended = true;
    blocked();
    expect(history).toEqual(saved);
    expect(simulate(sampleRules, { ...history, company: 'autre' }, demo, order, now).ok).toBe(false);
  });
  it('applique le cumul au micro-dollar, le quota et le refus sans nouvelle écriture', () => {
    const rules = { ...sampleRules, limitMicroUsd: 76162 };
    const first = simulate(rules, ledger, demo, order, now);
    if (!first.ok) throw new Error(first.reason);
    const current = first.ledger;
    expect(simulate(rules, current, demo, order, now).ok).toBe(false);
    const next = { ...order, model: 'gemini', view: 'interior' } as const;
    const second = simulate(rules, current, demo, next, now);
    if (!second.ok) throw new Error(second.reason);
    expect(spent(second.ledger)).toBe(76162);
    expect(spent(current)).toBe(39508);
    for (const patch of [{ limitMicroUsd: 76161 }, { limitMicroUsd: NaN }, { quota: Infinity }, { quota: 1 }]) {
      expect(simulate({ ...rules, ...patch }, current, demo, next, now).ok).toBe(false);
    }
    expect(ledger.history).toHaveLength(0);
  });
  it('fige les paramètres, les cotes, la révision et le point de vue de la variante', () => {
    const original = structuredClone(order);
    const result = simulate(sampleRules, ledger, demo, original, now);
    if (!result.ok) throw new Error(result.reason);
    const entry = result.ledger.history[0];
    original.style.tone = 'sage';
    expect(entry.style.tone).toBe('sand');
    expect(entry.view).toBe('exterior');
    expect(sameSources(demo, entry)).toBe(true);
    expect(sameSources({ ...demo, depth: 6.5 }, entry)).toBe(false);
    expect(sameSources({ ...demo, sheets: demo.sheets.slice(0, 2) }, entry)).toBe(false);
    expect(sameSources({ ...demo, sheets: demo.sheets.map(s => ({ ...s, ref: s.ref + '-D' })) }, entry)).toBe(false);
    expect(simulate(sampleRules, ledger, demo, { ...order, model: 'toString' as never }, now).ok).toBe(false);
  });
});

describe('Vision — vues recalées', () => {
  it('conserve les ouvertures et inverse la gauche et la droite depuis le séjour', () => {
    const out = camera(demo, 'exterior');
    const inside = camera(demo, 'interior');
    for (const opening of demo.openings) {
      const corners = aperture(opening);
      expect(corners[0]).toEqual([opening.x, opening.sill, 0]);
      expect(corners[2]).toEqual([opening.x + opening.width, opening.sill + opening.height, 0]);
      for (const view of [out, inside]) {
        const [a, b, c, d] = corners.map(p => view(...p));
        expect(a[0]).toBeCloseTo(d[0]);
        expect(c[0]).toBeCloseTo(b[0]);
        expect(b[1]).toBeGreaterThan(c[1]);
        expect(Math.sign(b[0] - a[0])).toBe(view === out ? 1 : -1);
        for (const [x, y] of [a, b, c, d]) {
          expect(x).toBeGreaterThan(0);
          expect(x).toBeLessThan(1080);
          expect(y).toBeGreaterThan(0);
          expect(y).toBeLessThan(680);
        }
        expect(points(view, corners)).not.toMatch(/NaN|Inf/);
      }
    }
    const south = panel(0, 0, 0, demo.width, demo.top);
    expect(points(out, south)).not.toBe(points(inside, south));
  });
});
