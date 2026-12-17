import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('consentement distant dans Plans et métrés', () => {
  const source = readFileSync(join(process.cwd(), 'components/plans-metres/PlansMetresWorkspace.tsx'), 'utf8');

  it('prévisualise le coût avant les deux analyses et utilise le consentement versionné', () => {
    expect(source.match(/action: 'preview'/g)).toHaveLength(2);
    expect(source.match(/action: 'analyze'/g)).toHaveLength(2);
    expect(source).toContain("plan-document-remote-openai-v1");
    expect(source).toContain("version: visualAdmission.requiresConsentVersion");
    expect(source).toContain("version: analysisAdmission.requiresConsentVersion");
    expect(source).not.toContain('consent: true');
  });

  it('affiche séparément estimation non facturée et plafond maximal', () => {
    expect(source.match(/Estimation calculée, non facturée/g)).toHaveLength(2);
    expect(source.match(/Plafond maximal/g)).toHaveLength(2);
  });
});
