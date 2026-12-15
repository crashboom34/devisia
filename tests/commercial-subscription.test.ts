import { describe, expect, it } from 'vitest';
import { presentAccess, parisDate, readOffers, type MyCommercialAccess } from '@/lib/commercial-subscription';

const feature = {
  feature_key: 'plans_metres', name: 'Plans & Métrés', enabled: true, source: 'campaign_allow',
  expires_at: '2026-12-20T13:00:00Z', higher_tiers: ['business'],
};
const access: MyCommercialAccess = {
  tier: 'starter', organization_name: 'Atelier test', quota_bonuses: [], features: [
    feature,
    { ...feature, feature_key: 'plans_3d', name: '3D', source: 'individual_allow', expires_at: null },
    { ...feature, feature_key: 'blocked', source: 'individual_deny', enabled: false, higher_tiers: [] },
    { ...feature, feature_key: 'jobs', name: 'Chantiers', source: 'excluded', enabled: false },
    { ...feature, feature_key: 'works', name: 'Ouvrages', source: 'plan', expires_at: null },
  ],
};

describe('abonnement et geste commercial', () => {
  it('distingue les avantages, les droits ordinaires et les options supérieures', () => {
    const view = presentAccess(access, Date.parse('2026-12-13T13:00:00Z'));
    expect(view.gifts.map(item => item.name)).toEqual(['Plans & Métrés', '3D']);
    expect(view.included.map(item => item.name)).toEqual(['Ouvrages']);
    expect(view.upgrades.map(item => item.name)).toEqual(['Chantiers']);
    expect(access.tier).toBe('starter');
  });

  it('masque un avantage à la borne de fin sans déduire un nouveau droit du navigateur', () => {
    const view = presentAccess(access, Date.parse(feature.expires_at));
    expect(view.gifts.map(item => item.name)).toEqual(['3D']);
    expect(view.included.map(item => item.name)).toEqual(['Ouvrages']);
  });

  it('affiche aussi un module dont les prérequis sont inclus dans une offre supérieure', () => {
    const view = presentAccess({ ...access, features: [
      { ...feature, enabled: false, source: 'dependency', higher_tiers: ['pro'] },
      { ...feature, enabled: false, source: 'individual_deny', higher_tiers: ['pro'] },
    ] }, 0);
    expect(view.upgrades.map(item => item.source)).toEqual(['dependency']);
  });

  it('affiche l’heure de Paris aux deux saisons', () => {
    expect(parisDate(feature.expires_at)).toMatch(/20 décembre 2026.*14:00/);
    expect(parisDate('2026-07-14T22:15:00Z')).toMatch(/15 juillet 2026.*00:15/);
  });

  it('refuse une grille publique partielle ou mal formée', () => {
    expect(readOffers({ starter: [], business: [], pro: [false] })).toBeNull();
    expect(readOffers({ starter: [], business: [] })).toBeNull();
    expect(readOffers({ starter: [], business: ['Chantiers'], pro: [] })?.business).toEqual(['Chantiers']);
  });
});
