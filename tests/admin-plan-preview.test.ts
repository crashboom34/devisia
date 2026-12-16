import { describe, expect, it } from 'vitest';
import { PREVIEW_TIER_NAMES, readAdminPlanPreviews } from '../lib/admin-plan-preview';

const tiers = PREVIEW_TIER_NAMES.map((name) => ({
  name,
  display_name: name[0].toUpperCase() + name.slice(1),
}));
const offers = Object.fromEntries(PREVIEW_TIER_NAMES.map(name => [name, [`Fonction ${name}`]]));
const snapshot = { tiers, offers };

describe('catalogue des aperçus d’offre', () => {
  it('conserve uniquement Starter, Business et Pro dans l’ordre commercial', () => {
    expect(readAdminPlanPreviews({ tiers: [...tiers].reverse(), offers })?.map(plan => plan.name)).toEqual(PREVIEW_TIER_NAMES);
  });

  it('normalise les nombres sans inventer de fonctionnalité', () => {
    expect(readAdminPlanPreviews(snapshot)?.[0]).toMatchObject({
      name: 'starter', displayName: 'Starter', features: ['Fonction starter'],
    });
  });

  it.each([
    null,
    { tiers: tiers.slice(0, 2), offers },
    { tiers: [...tiers, tiers[0]], offers },
  ])('refuse un catalogue incomplet ou ambigu', value => {
    const result = readAdminPlanPreviews(value);
    expect(result === null || result.length !== 3).toBe(true);
  });

  it('refuse une matrice commerciale incomplète ou mal formée', () => {
    expect(readAdminPlanPreviews({ tiers, offers: { starter: [], business: [], pro: [false] } })).toBeNull();
    expect(readAdminPlanPreviews({ tiers, offers: { starter: [], business: [] } })).toBeNull();
  });
});
