import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canCreateProject } from '../lib/subscription-helper';

const query = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: query }));

const available = { limit: 5, used: 1, remaining: 4, tier_name: 'Free', has_reached_limit: false };

describe('séparation du suivi chantier et du quota IA', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    query.from.mockImplementation(() => ({
      select() { return this; }, eq() { return this; },
      maybeSingle: async () => ({ data: null, error: null }),
    }));
  });

  it.each([
    { data: null, error: { code: '42501' } },
    { data: { error: 'Unauthorized' }, error: null },
    { data: { ...available, remaining: null }, error: null },
    { data: { ...available, has_reached_limit: 'false' }, error: null },
    { data: { ...available, used: 5, remaining: 0 }, error: null },
  ])('ne transforme pas un compteur indisponible ou incohérent en restriction chantier %#', async response => {
    query.rpc.mockResolvedValue(response);
    const permission = await canCreateProject('fixture');
    expect(permission.allowed).toBe(true);
    expect(permission.upgrade_url).toBeUndefined();
    expect(permission.message).toMatch(/sans plafond commercial/i);
  });

  it('présente le compteur chantier comme informatif et sans lien de montée en gamme', async () => {
    query.rpc.mockResolvedValue({ data: { ...available, limit: -1, remaining: -1 }, error: null });
    const permission = await canCreateProject('fixture');
    expect(permission.allowed).toBe(true);
    expect(permission.upgrade_url).toBeUndefined();
    expect(permission.message).toMatch(/1 chantier créé ce mois/i);
  });
});
