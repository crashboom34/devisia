import { referenceCost, referenceModels, type ReferenceModel, type VisionFeature } from '../../lib/vision/rules';
import { analyze, decors, facades, frames, tones, type Dossier, type Finish, type View } from './dossier';

// Synthetic, memory-only actor. These objects are never accepted as server entitlements.
type Plan = 'starter' | 'business' | 'pro';
type Grant = { company: string; from: number; until: number; revoked: boolean };
export type Access = {
  suspended: boolean;
  denied: boolean;
  tiers: Plan[];
  grant?: Grant;
};
export type Rules = {
  company: string;
  plan: Plan;
  features: Record<VisionFeature, Access>;
  limitMicroUsd: number;
  quota: number;
};
export type Projection = {
  index: number;
  sourceId: string;
  sourceRefs: readonly string[];
  sourceGeometry: string;
  style: Finish;
  view: View;
  model: ReferenceModel;
  createdAt: number;
  microUsd: number;
};
export type Ledger = { company: string; history: readonly Projection[] };
export type Order = { style: Finish; view: View; model: ReferenceModel };
export type Simulation = { ok: true; ledger: Ledger } | { ok: false; reason: string };

export const sampleRules: Rules = {
  company: 'atelier-fictif',
  plan: 'business',
  features: {
    plan_vision: { suspended: false, denied: false, tiers: ['business'] },
    architectural_render: { suspended: false, denied: false, tiers: ['business'] },
  },
  quota: 12,
  limitMicroUsd: 400_000,
};

export function allowed(rules: Rules, key: VisionFeature, now: number): boolean {
  const access = rules.features[key];
  if (!access || access.suspended !== false || access.denied !== false || !rules.company
    || !Number.isSafeInteger(now) || now < 0 || !['starter', 'business', 'pro'].includes(rules.plan)) return false;
  const grant = access.grant;
  return access.tiers.includes(rules.plan) || (!!grant && grant.company === rules.company
    && grant.revoked === false && Number.isSafeInteger(grant.from) && Number.isSafeInteger(grant.until)
    && now >= grant.from && now < grant.until);
}

export const spent = (ledger: Ledger) => ledger.history.reduce((total, item) => total + item.microUsd, 0);
export const geometry = (d: Dossier) => JSON.stringify([d.width, d.depth, d.ceiling, d.top, d.openings]);

export function simulate(rules: Rules, ledger: Ledger, dossier: Dossier, request: Order, now: number): Simulation {
  if (ledger.company !== rules.company || !allowed(rules, 'plan_vision', now)
    || !allowed(rules, 'architectural_render', now)) {
    return { ok: false, reason: 'Accès simulé fermé ou suspendu. Les variantes sont conservées.' };
  }
  const analysis = analyze(dossier);
  if (!analysis.ok) return analysis;
  const value = request.style;
  if (!Object.hasOwn(referenceModels, request.model) || !['exterior', 'interior'].includes(request.view)
    || !Object.hasOwn(facades, value.facade) || !Object.hasOwn(tones, value.tone)
    || !Object.hasOwn(frames, value.frame) || !Object.hasOwn(decors, value.decor)) {
    return { ok: false, reason: 'Paramètres inconnus.' };
  }
  if (!Number.isSafeInteger(rules.quota) || ledger.history.length >= rules.quota) {
    return { ok: false, reason: 'Quota fictif atteint. Les variantes restent consultables.' };
  }
  const microUsd = referenceCost(request.model, 1);
  const total = spent(ledger) + microUsd;
  if (!Number.isSafeInteger(rules.limitMicroUsd) || !Number.isSafeInteger(total)
    || ledger.history.some(entry => !Number.isSafeInteger(entry.microUsd) || entry.microUsd <= 0)
    || total > rules.limitMicroUsd) {
    return { ok: false, reason: 'Plafond fictif insuffisant. Aucune variante ajoutée.' };
  }
  const record: Projection = {
    index: ledger.history.length + 1,
    createdAt: now,
    sourceId: dossier.ref,
    sourceRefs: analysis.refs,
    sourceGeometry: geometry(dossier),
    style: { ...value },
    view: request.view,
    model: request.model,
    microUsd,
  };
  return { ok: true, ledger: { company: ledger.company, history: [record, ...ledger.history] } };
}

export function sameSources(dossier: Dossier, item: Projection) {
  return item.sourceId === dossier.ref && geometry(dossier) === item.sourceGeometry
    && item.sourceRefs.length === dossier.sheets.length
    && dossier.sheets.every((sheet, i) => item.sourceRefs[i] === sheet.ref);
}
