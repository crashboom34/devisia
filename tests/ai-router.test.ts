import { describe, expect, it } from 'vitest';
import { selectAiRoute } from '../supabase/functions/_shared/ai-router';

const tiers = [
  { id: 'starter', name: 'starter', is_active: true, ai_model_id: 'luna', ai_allow_manual_model: false, ai_max_reasoning_effort: 'low' },
  { id: 'business', name: 'business', is_active: true, ai_model_id: 'terra', ai_allow_manual_model: false, ai_max_reasoning_effort: 'high' },
  { id: 'pro', name: 'pro', is_active: true, ai_model_id: 'sol', ai_allow_manual_model: true, ai_max_reasoning_effort: 'max' },
];
const models = [
  { id: 'luna', model_id: 'openai/gpt-5.6-luna', provider: 'openrouter', is_active: true, input_cost_usd_per_million: 0.2, supports_structured_outputs: true },
  { id: 'terra', model_id: 'openai/gpt-5.6-terra', provider: 'openrouter', is_active: true, input_cost_usd_per_million: 2, supports_structured_outputs: true },
  { id: 'sol', model_id: 'openai/gpt-5.6-sol', provider: 'openrouter', is_active: true, input_cost_usd_per_million: 10, supports_structured_outputs: true },
  { id: 'astra', model_id: 'openai/gpt-5.6-astra', provider: 'openrouter', is_active: true, input_cost_usd_per_million: 20, supports_structured_outputs: true },
];
const policies = [
  { id: 'p1', tier_id: 'pro', task_type: 'quote_generation', complexity_min: 1, complexity_max: 1, primary_model_id: 'luna', fallback_model_id: null, reasoning_effort: 'low', max_output_tokens: 6000, priority: 10, enabled: true },
  { id: 'p2', tier_id: 'pro', task_type: 'quote_generation', complexity_min: 2, complexity_max: 2, primary_model_id: 'terra', fallback_model_id: 'luna', reasoning_effort: 'medium', max_output_tokens: 8000, priority: 10, enabled: true },
  { id: 'p3', tier_id: 'pro', task_type: 'quote_generation', complexity_min: 3, complexity_max: 3, primary_model_id: 'sol', fallback_model_id: 'terra', reasoning_effort: 'high', max_output_tokens: 12000, priority: 10, enabled: true, routing_mode: 'performance' },
];

function fakeDb(tierId = 'pro', adminRole?: 'admin' | 'super_admin', overrides: Record<string, any[]> = {}) {
  const rows: Record<string, any[]> = {
    admin_users: adminRole ? [{ id: 'admin', user_id: 'user', role: adminRole }] : [], organizations: [{ id: 'org', owner_user_id: 'owner' }],
    organization_members: [{ organization_id: 'org', user_id: 'user', role: 'member' }],
    user_subscriptions: [{ user_id: 'owner', tier_id: tierId, status: 'active' }],
    subscription_tiers: tiers, ai_models: models, plan_ai_policies: policies,
    ai_providers: [{ key: 'openrouter', is_active: true }],
    feature_entitlements: [
      { id: 'fg', tier_id: 'pro', feature_key: 'quote_generation', enabled: true },
      { id: 'fc', tier_id: 'pro', feature_key: 'cost_analysis', enabled: true },
      { id: 'bc', tier_id: 'business', feature_key: 'cost_analysis', enabled: true },
      { id: 'sc', tier_id: 'starter', feature_key: 'cost_analysis', enabled: true },
      { id: 'sg', tier_id: 'starter', feature_key: 'quote_generation', enabled: true },
    ],
    ai_user_preferences: [], subscription_tier_ai_models: [
      { tier_id: 'pro', model_id: 'luna', enabled: true, is_premium: false },
      { tier_id: 'pro', model_id: 'terra', enabled: true, is_premium: false },
      { tier_id: 'pro', model_id: 'sol', enabled: true, is_premium: true },
      { tier_id: 'business', model_id: 'terra', enabled: true, is_premium: false },
      { tier_id: 'starter', model_id: 'luna', enabled: true, is_premium: false },
    ],
    ai_usage_events: [],
    ai_system_settings: [{ id: true, default_routing_mode: 'automatic' }],
    ...overrides,
  };
  return {
    async rpc(name: string) {
      if (name !== 'get_ai_commercial_feature_access') throw new Error('RPC inattendue');
      return { data: true, error: null };
    },
    from(table: string) {
    const filters: Array<(row: any) => boolean> = [];
    let limit = Infinity;
    const query: any = {
      select(columns?: string) {
        if (table === 'ai_models' && columns === '*') throw new Error('restricted api_key must not be selected');
        return query;
      },
      eq(key: string, value: unknown) { filters.push(row => row[key] === value); return query; },
      lte(key: string, value: number) { filters.push(row => row[key] <= value); return query; },
      gte(key: string, value: number) { filters.push(row => row[key] >= value); return query; },
      order() { return query; }, limit(value: number) { limit = value; return Promise.resolve({ data: rows[table].filter(row => filters.every(fn => fn(row))).slice(0, limit), error: null }); },
      async maybeSingle() { return { data: rows[table].find(row => filters.every(fn => fn(row))) ?? null, error: null }; },
    };
    return query;
  }};
}

function commercialDb(tierId: string, overrides: Record<string, any[]>) {
  const apiIds = ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.2-astra'];
  return fakeDb(tierId, undefined, {
    ai_models: models.map((model, index) => ({ ...model, provider: 'openai', model_id: apiIds[index] })),
    ai_providers: [{ key: 'openai', is_active: true }],
    ...overrides,
  });
}

describe('AI router', () => {
  it('utilise le droit commercial sans modifier le modèle de l’offre', async () => {
    const request = { taskType: 'quote_generation', organizationId: 'org', complexity: 1 } as const;
    const db = fakeDb('starter', undefined, {
      feature_entitlements: [{ id: 'fg', tier_id: 'starter', feature_key: 'quote_generation', enabled: false }],
    });
    const route = await selectAiRoute(db, 'user', request);
    expect(route.models.map(model => model.id)).toEqual(['luna']);

    await expect(selectAiRoute({ ...db, rpc: async () => ({ data: false, error: null }) }, 'user', request))
      .rejects.toMatchObject({ code: 'AI_FEATURE_NOT_ENTITLED' });
  });

  it.each([[1,'openai/gpt-5.6-luna'],[2,'openai/gpt-5.6-terra'],[3,'openai/gpt-5.6-sol']] as const)
    ('route le Pro selon la complexité %s', async (complexity, expected) => {
      const route = await selectAiRoute(fakeDb(), 'user', { taskType: 'quote_generation', complexity, organizationId: 'org' });
      expect(route.models[0].model_id).toBe(expected);
    });

  it('retourne un fallback borné et distinct', async () => {
    const route = await selectAiRoute(fakeDb(), 'user', { taskType: 'quote_generation', complexity: 3, organizationId: 'org' });
    expect(route.models.map(model => model.model_id)).toEqual(['openai/gpt-5.6-sol','openai/gpt-5.6-terra']);
    expect(route.routingMode).toBe('performance');
  });

  it('utilise une nouvelle affectation du registre dès la demande suivante', async () => {
    const rule = { ...policies[0] };
    const db = fakeDb('pro', undefined, { plan_ai_policies: [rule] });
    const request = { taskType: 'quote_generation', complexity: 1, organizationId: 'org' } as const;
    expect((await selectAiRoute(db, 'user', request)).models[0].id).toBe('luna');
    rule.primary_model_id = 'terra';
    expect((await selectAiRoute(db, 'user', request)).models[0].id).toBe('terra');
  });

  it('applique les profils économique et performance sans sortir du plan', async () => {
    const economic = await selectAiRoute(fakeDb(), 'user', {
      taskType: 'quote_generation', complexity: 3, organizationId: 'org', aiMode: 'economic',
    });
    const performance = await selectAiRoute(fakeDb(), 'user', {
      taskType: 'quote_generation', complexity: 3, organizationId: 'org', aiMode: 'performance',
    });
    expect(economic.models.map(model => model.id)).toEqual(['terra', 'sol']);
    expect(performance.models.map(model => model.id)).toEqual(['sol', 'terra']);
  });

  it('classe performance avec les erreurs et latences réellement observées, jamais avec le prix', async () => {
    const route = await selectAiRoute(fakeDb('pro', undefined, {
      ai_usage_events: [
        { model_id: 'terra', status: 'error', latency_ms: 50 },
        { model_id: 'terra', status: 'success', latency_ms: 100 },
        { model_id: 'luna', status: 'success', latency_ms: 300 },
        { model_id: 'luna', status: 'success', latency_ms: 350 },
      ],
    }), 'user', {
      taskType: 'quote_generation', complexity: 2, organizationId: 'org', aiMode: 'performance',
    });
    expect(route.models.map(model => model.id)).toEqual(['luna', 'terra']);
  });

  it('écarte un modèle dont l’effort minimum dépasse le plafond sélectionné', async () => {
    await expect(selectAiRoute(fakeDb('pro', undefined, {
      ai_models: models.map((model) => model.id === 'luna' ? { ...model, reasoning_efforts: ['high'] } : model),
    }), 'user', {
      taskType: 'quote_generation', complexity: 1, organizationId: 'org',
    })).rejects.toThrow('indisponibles');
  });

  it('se replie sur le modèle du plan quand aucune politique ne correspond', async () => {
    const route = await selectAiRoute(fakeDb('starter'), 'user', { taskType: 'cost_analysis', complexity: 1, organizationId: 'org' });
    expect(route.models[0].model_id).toBe('openai/gpt-5.6-luna');
  });

  it('utilise le mode global sans préférence ni politique et laisse une règle spécifique primer', async () => {
    const noPolicy = await selectAiRoute(fakeDb('starter', undefined, {
      ai_system_settings: [{ id: true, default_routing_mode: 'economic' }],
    }), 'user', { taskType: 'cost_analysis', complexity: 1, organizationId: 'org' });
    const policyRoute = await selectAiRoute(fakeDb('pro', undefined, {
      ai_system_settings: [{ id: true, default_routing_mode: 'economic' }],
    }), 'user', { taskType: 'quote_generation', complexity: 3, organizationId: 'org' });
    expect(noPolicy.routingMode).toBe('economic');
    expect(policyRoute.routingMode).toBe('performance');
  });

  it('applique effort, capacités et sortie maximale au modèle par défaut sans politique', async () => {
    const route = await selectAiRoute(fakeDb('pro', undefined, {
      plan_ai_policies: [],
      ai_models: models.map((model) => model.id === 'sol' ? {
        ...model,
        supports_structured_outputs: true,
        reasoning_efforts: ['low', 'medium'],
        max_output_tokens: 3000,
      } : model),
      feature_entitlements: [
        { id: 'fg', tier_id: 'pro', feature_key: 'quote_generation', enabled: true, limits: {
          required_capabilities: { structured_outputs: true }, reasoning_effort: 'high', max_output_tokens: 5000,
        } },
      ],
    }), 'user', { taskType: 'quote_generation', complexity: 1, organizationId: 'org' });
    expect(route.requiredCapabilities).toEqual(['structured_outputs']);
    expect(route.reasoningEffort).toBe('high');
    expect(route.maxOutputTokens).toBe(3000);
  });

  it.each(['classification', 'quote_review', 'quote_generation'] as const)(
    'impose structured_outputs à %s même si une politique administrateur vide la liste',
    async (taskType) => {
      const policy = {
        ...policies[0],
        task_type: taskType,
        required_capabilities: {},
      };
      const feature = { id: `feature-${taskType}`, tier_id: 'pro', feature_key: taskType, enabled: true };
      const withoutStructuredOutput = models.map((model) => model.id === 'luna'
        ? { ...model, supports_structured_outputs: false, capabilities: {} }
        : model);
      await expect(selectAiRoute(fakeDb('pro', undefined, {
        plan_ai_policies: [policy],
        feature_entitlements: [feature],
        ai_models: withoutStructuredOutput,
      }), 'user', { taskType, complexity: 1, organizationId: 'org' })).rejects.toThrow('indisponibles');

      const route = await selectAiRoute(fakeDb('pro', undefined, {
        plan_ai_policies: [policy],
        feature_entitlements: [feature],
      }), 'user', { taskType, complexity: 1, organizationId: 'org' });
      expect(route.requiredCapabilities).toContain('structured_outputs');
    },
  );

  it('utilise le plan du propriétaire de l’organisation pour un membre', async () => {
    const route = await selectAiRoute(fakeDb('business'), 'user', {
      taskType: 'cost_analysis', complexity: 1, organizationId: 'org',
    });
    expect(route.tier).toBe('business');
    expect(route.models[0].id).toBe('terra');
  });

  it('borne le choix manuel aux modèles autorisés pour la fonctionnalité', async () => {
    const request = { taskType: 'quote_generation', complexity: 3, organizationId: 'org', aiMode: 'manual' } as const;
    await expect(selectAiRoute(fakeDb(), 'user', { ...request, requestedModelId: 'luna' }))
      .rejects.toThrow('Modèle non autorisé pour cette fonctionnalité');
    const route = await selectAiRoute(fakeDb(), 'user', { ...request, requestedModelId: 'terra' });
    expect(route.models.map(model => model.id)).toEqual(['terra']);
  });

  it('refuse une organisation dont l’utilisateur n’est pas membre', async () => {
    await expect(selectAiRoute(fakeDb(), 'intruder', {
      taskType: 'quote_generation', complexity: 1, organizationId: 'org',
    })).rejects.toThrow('accès refusé');
  });

  it('réserve la simulation de plan au Super Administrateur', async () => {
    const regularAdmin = await selectAiRoute(fakeDb('starter', 'admin'), 'user', {
      taskType: 'quote_generation', complexity: 1, organizationId: 'org', adminTier: 'pro',
    });
    const superAdmin = await selectAiRoute(fakeDb('starter', 'super_admin'), 'user', {
      taskType: 'quote_generation', complexity: 1, organizationId: 'org', adminTier: 'pro',
    });
    expect(regularAdmin.tier).toBe('starter');
    expect(superAdmin.tier).toBe('pro');
  });

  it.each(['automatic', 'economic', 'performance'] as const)
    ('maintient Starter sur Luna en mode %s', async (aiMode) => {
      const commercialStarter = {
        ...tiers.find((tier) => tier.name === 'starter')!,
        ai_allow_manual_model: false,
      };
      const route = await selectAiRoute(commercialDb('starter', {
        subscription_tiers: [commercialStarter],
        plan_ai_policies: [{
          ...policies[0], tier_id: 'starter', primary_model_id: 'luna',
          fallback_model_id: null, routing_mode: 'automatic',
        }],
        subscription_tier_ai_models: [
          { tier_id: 'starter', model_id: 'luna', enabled: true, is_premium: false },
        ],
      }), 'user', {
        taskType: 'quote_generation', complexity: 1, organizationId: 'org', aiMode,
      });
      expect(route.models.map((model) => model.id)).toEqual(['luna']);
    });

  it('refuse à Starter une préférence manuelle Terra, Sol ou Astra', async () => {
    const starter = { ...tiers.find((tier) => tier.name === 'starter')!, ai_allow_manual_model: false };
    for (const requestedModelId of ['terra', 'sol', 'astra']) {
      await expect(selectAiRoute(commercialDb('starter', {
        subscription_tiers: [starter],
        plan_ai_policies: [],
        subscription_tier_ai_models: [
          { tier_id: 'starter', model_id: 'luna', enabled: true, is_premium: false },
        ],
      }), 'user', {
        taskType: 'quote_generation', complexity: 1, organizationId: 'org',
        aiMode: 'manual', requestedModelId,
      })).rejects.toThrow('Choix manuel non autorisé');
    }
  });

  it.each(['automatic', 'economic', 'performance'] as const)
    ('maintient Business sur Terra en mode %s et ignore un fallback Luna falsifié', async (aiMode) => {
      const business = {
        ...tiers.find((tier) => tier.name === 'business')!,
        ai_allow_manual_model: true,
      };
      const route = await selectAiRoute(commercialDb('business', {
        subscription_tiers: [business],
        plan_ai_policies: [{
          ...policies[0], tier_id: 'business', primary_model_id: 'terra',
          fallback_model_id: 'luna', routing_mode: 'automatic',
        }],
        subscription_tier_ai_models: [
          { tier_id: 'business', model_id: 'terra', enabled: true, is_premium: false },
        ],
        feature_entitlements: [
          { id: 'bg', tier_id: 'business', feature_key: 'quote_generation', enabled: true },
        ],
      }), 'user', {
        taskType: 'quote_generation', complexity: 1, organizationId: 'org', aiMode,
      });
      expect(route.models.map((model) => model.id)).toEqual(['terra']);
    });

  it('autorise Sol dans Business uniquement après activation administrateur', async () => {
    const business = {
      ...tiers.find((tier) => tier.name === 'business')!,
      ai_allow_manual_model: true,
    };
    const request = {
      taskType: 'quote_generation', complexity: 1, organizationId: 'org',
      aiMode: 'manual', requestedModelId: 'sol',
    } as const;
    const base = {
      subscription_tiers: [business],
      plan_ai_policies: [],
      feature_entitlements: [
        { id: 'bg', tier_id: 'business', feature_key: 'quote_generation', enabled: true },
      ],
    };
    await expect(selectAiRoute(commercialDb('business', {
      ...base,
      subscription_tier_ai_models: [
        { tier_id: 'business', model_id: 'terra', enabled: true, is_premium: false },
      ],
    }), 'user', request)).rejects.toThrow('Modèle non autorisé');
    expect((await selectAiRoute(commercialDb('business', {
      ...base,
      subscription_tier_ai_models: [
        { tier_id: 'business', model_id: 'terra', enabled: true, is_premium: false },
        { tier_id: 'business', model_id: 'sol', enabled: true, is_premium: true },
      ],
    }), 'user', request)).models.map((model) => model.id)).toEqual(['sol']);
  });

  it.each(['astra', 'openai/gpt-6.2-astra', 'openrouter/openai/gpt-6.1-terra'])(
    'refuse à Business Astra ou un alias fournisseur non admis (%s)',
    async (requestedModelId) => {
      const business = {
        ...tiers.find((tier) => tier.name === 'business')!,
        ai_allow_manual_model: true,
      };
      await expect(selectAiRoute(commercialDb('business', {
        subscription_tiers: [business],
        subscription_tier_ai_models: [
          { tier_id: 'business', model_id: 'terra', enabled: true, is_premium: false },
        ],
        feature_entitlements: [
          { id: 'bg', tier_id: 'business', feature_key: 'quote_generation', enabled: true },
        ],
      }), 'user', {
        taskType: 'quote_generation', complexity: 1, organizationId: 'org',
        aiMode: 'manual', requestedModelId,
      })).rejects.toThrow('Modèle non autorisé');
    },
  );

  it.each(['automatic', 'economic', 'performance'] as const)
    ('maintient Pro exclusivement sur Sol en mode %s', async (aiMode) => {
      const pro = { ...tiers.find((tier) => tier.name === 'pro')!, ai_allow_manual_model: false };
      const route = await selectAiRoute(commercialDb('pro', {
        subscription_tiers: [pro],
        plan_ai_policies: [{
          ...policies[0], tier_id: 'pro', primary_model_id: 'sol',
          fallback_model_id: 'terra', routing_mode: 'automatic',
        }],
        subscription_tier_ai_models: [
          { tier_id: 'pro', model_id: 'sol', enabled: true, is_premium: false },
        ],
      }), 'user', {
        taskType: 'quote_generation', complexity: 1, organizationId: 'org', aiMode,
      });
      expect(route.models.map((model) => model.id)).toEqual(['sol']);
    });

  it('refuse toute sélection manuelle sur la configuration Pro initiale', async () => {
    const pro = { ...tiers.find((tier) => tier.name === 'pro')!, ai_allow_manual_model: false };
    for (const requestedModelId of ['luna', 'terra', 'sol', 'astra', 'other-model']) {
      await expect(selectAiRoute(commercialDb('pro', {
        subscription_tiers: [pro],
        plan_ai_policies: [],
        subscription_tier_ai_models: [
          { tier_id: 'pro', model_id: 'sol', enabled: true, is_premium: false },
        ],
      }), 'user', {
        taskType: 'quote_generation', complexity: 1, organizationId: 'org',
        aiMode: 'manual', requestedModelId,
      })).rejects.toThrow('Choix manuel non autorisé');
    }
  });
});
