import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canCreateProject } from '../lib/subscription-helper';

const query = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: query }));

const available = { limit: 5, used: 1, remaining: 4, tier_name: 'Free', has_reached_limit: false };

describe('vérification du plafond avant création de chantier', () => {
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
  ])('ne déduit aucune autorisation d’un résultat indisponible ou incohérent %#', async response => {
    query.rpc.mockResolvedValue(response);
    const permission = await canCreateProject('fixture');
    expect(permission.allowed).toBe(false);
    expect(permission.upgrade_url).toBeUndefined();
    expect(permission.message).toMatch(/vérifier/i);
  });

  it('conserve les plafonds connus et la décision du serveur', async () => {
    query.rpc.mockResolvedValueOnce({ data: available, error: null }).mockResolvedValueOnce({
      data: { ...available, used: 6, remaining: 0, has_reached_limit: true }, error: null,
    });
    expect((await canCreateProject('fixture')).allowed).toBe(true);
    expect(await canCreateProject('fixture')).toMatchObject({ allowed: false, upgrade_url: '/pricing/new' });
  });
});
