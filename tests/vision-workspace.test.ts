import { describe, expect, it, vi } from 'vitest';
import {
  blockedReason, localRenderer, matchSelection, matchesDraft, sameStudy, syntheticSheets,
  validVariant, verifyWorkspace, type Draft, type Role, type Workspace, type Variant,
} from '../lib/vision/workspace';
import { isolatedStudyTarget } from '../lib/vision/project-api';
import { presets, demo } from '../prototype/vision/dossier';
import { simulationReading } from '../lib/vision/simulation-reading';
vi.mock('@/lib/supabase', () => ({ getSupabaseClient: vi.fn(), supabaseConfiguration: { valid: false } }));

const id = (n: number) => '14000000-0000-4000-8000-' + String(n).padStart(12, '0');
const now = '2026-12-01T00:00:00.000Z';
const sources = (['plan', 'facade'] as Role[]).map((role, i) => ({
  documentVersionId: id(10 + i), documentId: id(30 + i), pageCount: 1, version: 1, name: role + '.pdf',
  sha256Hex: syntheticSheets[role], classification: i ? 'facade' : 'floor_plan', compatibleRoles: [role],
}));
const selection = sources.map(s => ({ documentVersionId: s.documentVersionId, role: s.compatibleRoles[0], page: 1 }));
const draft: Draft = {
  operationKey: id(4), label: 'Sable', viewKind: 'exterior', sources: selection,
  parameters: { model: 'sunburst', finish: presets[0].style, imageCount: 1, schemaVersion: 1 },
};
const variant: Variant = {
  ...draft, id: id(5), createdAt: now, mode: 'simulation',
  sources: sources.map(({ compatibleRoles, ...s }) => ({ ...s, role: compatibleRoles[0], page: 1, validatedAt: now })),
  cost: { kind: 'simulated', estimatedMicros: 39508, actualMicros: null },
};
const workspace: Workspace = {
  projectId: id(1), organizationId: id(2), accessEnabled: true, aiStopped: true, providerCallsAllowed: false,
  quota: { periodStart: now, limit: 12, used: 1, remaining: 11 },
  simulatedBudget: { limitMicros: 400000, usedMicros: 39508, remainingMicros: 360492 },
  sources, variants: [variant],
};
const parse = (data: unknown) => verifyWorkspace(data, id(1), id(2));

describe('Private Vision contracts', () => {
  it('only displays current, aggregate, remote-locked readings in the control centers', () => {
    const reading = {
      periodStart: now, simulationEnabled: true, aiStopped: true, providerCallsAllowed: false,
      remoteRenderClosed: true, visionAvailable: true, visionMode: 'beta', limitPerProject: 12,
      budgetPerProjectMicros: 400000, totalVariants: 1, totalSimulatedMicros: 39508,
    };
    expect(simulationReading(reading, new Date(now))).toEqual(reading);
    for (const diff of [{ periodStart: '2026-11-01' }, { aiStopped: false }, { providerCallsAllowed: true },
      { visionMode: 'all' }, { remoteRenderClosed: false }, { totalVariants: -1 }, { totalSimulatedMicros: 0 },
      { limitPerProject: 101 }, { budgetPerProjectMicros: 0 }, { documentId: id(1) }]) {
      expect(simulationReading({ ...reading, ...diff }, new Date(now))).toBeNull();
    }
  });
  it('only admits an isolated pair of local HTTP origins', () => {
    const local = 'http://127.0.0.1:3114';
    expect(isolatedStudyTarget(local, 'http://localhost:54331')).toBe(true);
    for (const other of ['https://example.test', 'http://localhost.example.test', 'http://localhost@evil.test',
      'http://someone@localhost', 'http://localhost/a', 'http://localhost/?host=evil', 'invalid']) {
      expect(isolatedStudyTarget(local, other)).toBe(false);
      expect(isolatedStudyTarget(other, local)).toBe(false);
    }
  });

  it('requires a separate project, organization, enabled feature and locked provider contract', () => {
    expect(parse(workspace)).toEqual(workspace);
    for (const diff of [{ projectId: id(0) }, { organizationId: id(0) }, { accessEnabled: false },
      { aiStopped: false }, { providerCallsAllowed: true }, { providerCallsAllowed: undefined }]) {
      expect(parse({ ...workspace, ...diff })).toBeNull();
    }
  });

  it('rejects source substitution, wrong page, duplicates and foreign geometries', () => {
    expect(matchSelection(workspace, [...selection].reverse())).toBe(true);
    expect(matchSelection(workspace, [selection[0], selection[0]])).toBe(false);
    for (const diff of [{ page: 2 }, { role: 'facade' as const }, { documentVersionId: id(99) }]) {
      const bad = [{ ...selection[0], ...diff }, selection[1]];
      expect(matchSelection(workspace, bad)).toBe(false);
      expect(sameStudy(variant, bad, 'exterior')).toBe(false);
    }
    for (const diff of [{ name: '../a.pdf' }, { sha256Hex: 'f'.repeat(64) }, { classification: 'facade' },
      { pageCount: 2 }, { compatibleRoles: ['toString'] }]) {
      expect(parse({ ...workspace, sources: [{ ...sources[0], ...diff }, sources[1]] })).toBeNull();
    }
    expect(parse({ ...workspace, sources: [sources[0], sources[0]] })).toBeNull();
    expect(sameStudy(variant, selection, 'interior')).toBe(false);
  });

  it('replays the exact operation, view, sheet pair and finish regardless of JSON key order', () => {
    expect(matchesDraft(variant, draft)).toBe(true);
    const parameters = { ...draft.parameters, finish: { ...draft.parameters.finish, frame: 'white' as const } };
    expect(matchesDraft({ ...variant, parameters }, draft)).toBe(false);
    expect(matchesDraft({ ...variant, operationKey: id(66) }, draft)).toBe(false);
    expect(matchesDraft({ ...variant, label: 'Différent' }, draft)).toBe(false);
    expect(matchesDraft({ ...variant, sources: [...variant.sources].reverse() }, draft)).toBe(true);
    expect(matchesDraft({ ...variant, parameters: { ...draft.parameters, model: 'flare' } }, draft)).toBe(false);
  });

  it('will not accept ambiguous history, impossible counters, hidden parameters or fabricated prices', () => {
    for (const diff of [{ cost: { ...variant.cost, actualMicros: 0 } }, { cost: { ...variant.cost, estimatedMicros: 1 } },
      { mode: 'provider' }, { parameters: { ...variant.parameters, prompt: 'unexpected' } },
      { parameters: { ...variant.parameters, finish: { ...variant.parameters.finish, extra: true } } },
      { parameters: { ...variant.parameters, model: '__proto__' } }]) {
      expect(validVariant({ ...variant, ...diff })).toBe(false);
    }
    expect(parse({ ...workspace, variants: [variant, variant] })).toBeNull();
    // Two members can reuse the same operation key. Identity is the returned variant ID.
    expect(parse({ ...workspace, variants: [variant, { ...variant, id: id(7) }] })).not.toBeNull();
    expect(parse({ ...workspace, quota: { ...workspace.quota, remaining: 99 } })).toBeNull();
    expect(parse({ ...workspace, simulatedBudget: { ...workspace.simulatedBudget, usedMicros: -1 } })).toBeNull();
  });

  it('keeps the geometry fixed while enforcing the two simulation counters', () => {
    const outside = localRenderer.prepare('exterior', draft.parameters);
    const inside = localRenderer.prepare('interior', { ...draft.parameters, finish: presets[1].style });
    expect(outside.geometry).toEqual(demo);
    expect(inside.geometry).toEqual(outside.geometry);
    expect(inside.actualMicros).toBeNull();
    expect(outside.providerCalls).toBe(0);
    expect(blockedReason(workspace, selection, 39508)).toBeNull();
    expect(blockedReason(workspace, [], 39508)).toContain('Choisissez');
    expect(blockedReason(workspace, selection, 360493)).toContain('budget');
    expect(blockedReason({ ...workspace, quota: { ...workspace.quota, remaining: 0 } }, selection, 1)).toContain('mois');
  });
});
