import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const component = readFileSync('components/PlanAnalysisEntitlements.tsx', 'utf8');
const controlCenter = readFileSync('app/admin/ai/page.tsx', 'utf8');

describe('administration de l’analyse documentaire IA', () => {
  it('reste réservée au centre Super Admin existant', () => {
    expect(controlCenter).toContain('requireSuperAdmin: true');
    expect(controlCenter).toContain('<PlanAnalysisEntitlements tiers={tiers} />');
  });

  it('sépare activation distante, droit commercial et voie locale', () => {
    expect(component).toContain('Activation distante');
    expect(component).toContain('droit commercial');
    expect(component).toContain('OCR local reste disponible');
    expect(component).toContain('Aucune activation automatique');
    expect(component).toContain('aucun basculement silencieux');
    expect(component).not.toContain('Starter utilise Luna');
  });

  it('rend le plafond par analyse et la conservation fournisseur visibles', () => {
    expect(component).toContain('Plafond par analyse (USD)');
    expect(component).toContain('store:false');
    expect(component).toContain('jusqu’à 30 jours');
    expect(component).toContain('consentement explicite');
  });

  it('conserve le plafond enregistré jusqu’à une décision explicite et borne le pilote', () => {
    expect(component).toContain("form.get('outputCap')");
    expect(component).toContain("max_output_tokens: outputCap");
    expect(component).toContain("defaultValue={Number(right.limits.max_output_tokens) || ''}");
    expect(component).toContain("outputCap < 1500");
    expect(component).toContain('max={1500}');
  });

  it('enregistre un plafond pour chaque fonction documentaire distante', () => {
    expect(component).toContain('max_cost_usd_micros');
    expect(component).toMatch(/supplierFeatures\.includes\(right\.feature_key\)[\s\S]{0,500}max_cost_usd_micros/);
  });
});
