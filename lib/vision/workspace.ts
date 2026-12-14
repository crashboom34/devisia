import {
  analyze, demo, decors, facades, frames, tones, type Finish, type View,
} from '../../prototype/vision/dossier';
import { referenceCost, referenceModels, type ReferenceModel } from './rules';

/** These fingerprints bind the two generated sheets to the RIVE-03 geometry.
 * Other plans cannot inherit the example's dimensions or openings. */
export const syntheticSheets = {
  plan: '6d6357657d4392ccc55eae39aced8f8d1a1b789f7d159f71d2bfee7b178eb3bc',
  facade: 'ff41d34cb2290c9707ffdb453cc13c291f009bc7a7088e9ae43316e58c7a7f47',
} as const;
export type Role = keyof typeof syntheticSheets;
export const roles: Role[] = ['plan', 'facade'];

type Sheet = {
  documentVersionId: string; documentId: string; name: string; version: number;
  pageCount: number; classification: string; sha256Hex: string;
};
export type AvailableSheet = Sheet & { compatibleRoles: Role[] };
export type Source = Sheet & { page: number; role: Role; validatedAt: string };
export type Selection = Pick<Source, 'documentVersionId' | 'page' | 'role'>;
export type Parameters = { schemaVersion: 1; finish: Finish; model: ReferenceModel; imageCount: number };
export type Draft = { operationKey: string; label: string; viewKind: View; parameters: Parameters; sources: Selection[] };
export type Variant = Omit<Draft, 'sources'> & {
  id: string; mode: 'simulation'; sources: Source[]; createdAt: string;
  cost: { kind: 'simulated'; estimatedMicros: number; actualMicros: null };
};
export type Workspace = {
  projectId: string; organizationId: string; accessEnabled: true; aiStopped: true; providerCallsAllowed: false;
  quota: { periodStart: string; limit: number; used: number; remaining: number };
  simulatedBudget: { limitMicros: number; usedMicros: number; remainingMicros: number };
  sources: AvailableSheet[]; variants: Variant[];
};

/** A renderer receives local geometry and finish parameters only. There is no
 * document, URL, identity, network transport or credential in this contract. */
export interface StudyRenderer {
  readonly mode: 'simulation';
  prepare(view: View, params: Parameters): {
    view: View; finish: Finish; geometry: typeof demo; estimatedMicros: number;
    actualMicros: null; providerCalls: 0;
  };
}

export const localRenderer: StudyRenderer = {
  mode: 'simulation',
  prepare(view, params) {
    if (!analyze(demo).ok || !validParams(params) || !isView(view)) throw new Error('Dossier incomplet.');
    return { view, finish: { ...params.finish }, geometry: demo,
      estimatedMicros: referenceCost(params.model, params.imageCount), actualMicros: null, providerCalls: 0 };
  },
};

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === 'string' &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const date = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v));
const has = (obj: object, key: unknown) => typeof key === 'string' && Object.hasOwn(obj, key);
const isView = (v: unknown) => v === 'exterior' || v === 'interior';

function validParams(p: unknown): p is Parameters {
  if (!record(p) || Object.keys(p).length !== 4 || p.schemaVersion !== 1 || !has(referenceModels, p.model) ||
    !natural(p.imageCount) || p.imageCount < 1 || p.imageCount > 4 || !record(p.finish)) return false;
  const f = p.finish;
  return Object.keys(f).length === 4 && has(facades, f.facade) && has(tones, f.tone) &&
    has(frames, f.frame) && has(decors, f.decor);
}

function validSheet(s: unknown, role: Role): s is Sheet {
  return record(s) && id(s.documentVersionId) && id(s.documentId) &&
    typeof s.name === 'string' && s.name.trim() !== '' && !/[/\\\x00-\x1f]/.test(s.name) &&
    natural(s.version) && s.version > 0 && s.pageCount === 1 && s.sha256Hex === syntheticSheets[role] &&
    s.classification === (role === 'plan' ? 'floor_plan' : 'facade');
}

function available(s: unknown): s is AvailableSheet {
  return record(s) && Array.isArray(s.compatibleRoles) && s.compatibleRoles.length === 1 &&
    (s.compatibleRoles[0] === 'plan' || s.compatibleRoles[0] === 'facade') && validSheet(s, s.compatibleRoles[0]);
}

function snapshot(s: unknown): s is Source {
  return record(s) && (s.role === 'plan' || s.role === 'facade') && s.page === 1 &&
    date(s.validatedAt) && validSheet(s, s.role);
}

export function validVariant(v: unknown): v is Variant {
  if (!record(v) || !id(v.id) || !id(v.operationKey) || typeof v.label !== 'string' ||
    !v.label.trim() || v.label.length > 120 || !date(v.createdAt) || !isView(v.viewKind) ||
    v.mode !== 'simulation' || !validParams(v.parameters) || !record(v.cost) || v.cost.kind !== 'simulated' ||
    v.cost.actualMicros !== null || v.cost.estimatedMicros !== referenceCost(v.parameters.model, v.parameters.imageCount)) return false;
  const sources = v.sources;
  return Array.isArray(sources) && sources.length === 2 && sources.every(snapshot) &&
    new Set(sources.map(s => s.documentVersionId)).size === 2 &&
    roles.every(role => sources.some(s => s.role === role));
}

function counters(limit: unknown, used: unknown, remaining: unknown) {
  return natural(limit) && natural(used) && natural(remaining) && remaining === Math.max(0, limit - used);
}

export function verifyWorkspace(data: unknown, projectId: string, organizationId: string): Workspace | null {
  if (!record(data) || !id(projectId) || !id(organizationId) || data.projectId !== projectId ||
    data.organizationId !== organizationId || data.accessEnabled !== true || data.aiStopped !== true ||
    data.providerCallsAllowed !== false || !record(data.quota) || !record(data.simulatedBudget)) return null;
  const q = data.quota, b = data.simulatedBudget;
  if (!date(q.periodStart) || !counters(q.limit, q.used, q.remaining) ||
    !counters(b.limitMicros, b.usedMicros, b.remainingMicros) ||
    !Array.isArray(data.sources) || !data.sources.every(available) ||
    new Set(data.sources.map(s => s.documentVersionId)).size !== data.sources.length ||
    !Array.isArray(data.variants) || !data.variants.every(validVariant) ||
    new Set(data.variants.map(v => v.id)).size !== data.variants.length) return null;
  return data as Workspace;
}

export function matchSelection(workspace: Workspace, selection: Selection[]) {
  return selection.length === 2 && roles.every(role => selection.some(item =>
    item.role === role && item.page === 1 && workspace.sources.some(sheet =>
      sheet.documentVersionId === item.documentVersionId && sheet.compatibleRoles.includes(role) && validSheet(sheet, role))));
}

/** A different revision or page is a different study, even if its label matches. */
export function sameStudy(variant: Variant, current: Selection[], view: View) {
  return variant.viewKind === view && current.length === variant.sources.length &&
    variant.sources.every(source => current.some(item => item.role === source.role &&
      item.documentVersionId === source.documentVersionId && item.page === source.page));
}

/** Acknowledgement and subsequent read must match the exact submitted variant.
 * The server scopes operation keys per actor, so another member may use the same key. */
export function matchesDraft(variant: Variant, draft: Draft) {
  const a = variant.parameters, b = draft.parameters;
  return variant.operationKey === draft.operationKey && variant.label === draft.label &&
    sameStudy(variant, draft.sources, draft.viewKind) && a.schemaVersion === b.schemaVersion &&
    a.model === b.model && a.imageCount === b.imageCount &&
    a.finish.facade === b.finish.facade && a.finish.tone === b.finish.tone &&
    a.finish.frame === b.finish.frame && a.finish.decor === b.finish.decor;
}

export function blockedReason(workspace: Workspace, selection: Selection[], estimatedMicros: number) {
  if (!matchSelection(workspace, selection)) return 'Choisissez un plan et une façade validés.';
  if (!workspace.quota.remaining) return 'Toutes les variantes de simulation du mois ont été utilisées.';
  if (!natural(estimatedMicros) || estimatedMicros < 1 || estimatedMicros > workspace.simulatedBudget.remainingMicros) {
    return 'Le budget de simulation restant est insuffisant pour cette estimation.';
  }
  return null;
}
