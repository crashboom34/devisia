const USD_PER_EUR = 1.10;
const VARIABLE_PAYMENT_RATE = 0.029;
const FIXED_PAYMENT_EUR = 0.30;

const MODELS = {
  luna: { input: 0.10, output: 0.50 },
  terra: { input: 1.00, output: 5.00 },
  sol: { input: 2.00, output: 10.00 },
};

const FEATURES = {
  classification: { inputTokens: 1_000, outputTokens: 300 },
  refinement: { inputTokens: 2_500, outputTokens: 600 },
  generation: { inputTokens: 6_000, outputTokens: 2_000 },
};

const PLANS = {
  starter: { model: "luna", monthlyEur: 9.99, annualEur: 99, visibleLimit: 10 },
  business: { model: "terra", monthlyEur: 19.99, annualEur: 199, visibleLimit: 30 },
  pro: { model: "sol", monthlyEur: 29.99, annualEur: 299, fairUse: 400 },
};

const SCENARIOS = {
  prudent: {
    annualShare: 0.70,
    mix: { starter: 0.60, business: 0.30, pro: 0.10 },
    usage: {
      starter: { dossiers: 3, regenerationRate: 0.05 },
      business: { dossiers: 10, regenerationRate: 0.10 },
      pro: { dossiers: 30, regenerationRate: 0.15 },
    },
  },
  central: {
    annualShare: 0.50,
    mix: { starter: 0.35, business: 0.45, pro: 0.20 },
    usage: {
      starter: { dossiers: 8, regenerationRate: 0.10 },
      business: { dossiers: 22, regenerationRate: 0.15 },
      pro: { dossiers: 80, regenerationRate: 0.20 },
    },
  },
  intensif: {
    annualShare: 0.30,
    mix: { starter: 0.20, business: 0.40, pro: 0.40 },
    usage: {
      starter: { dossiers: 10, regenerationRate: 0.25 },
      business: { dossiers: 30, regenerationRate: 0.30 },
      pro: { dossiers: 200, regenerationRate: 0.50 },
    },
  },
};

function featureCost(modelName, featureName, tokenMultiplier = 1) {
  const model = MODELS[modelName];
  const feature = FEATURES[featureName];
  return tokenMultiplier * (
    feature.inputTokens * model.input / 1_000_000
    + feature.outputTokens * model.output / 1_000_000
  );
}

function companyAiCost(planName, usage, tokenMultiplier = 1, modelOverride) {
  const model = modelOverride ?? PLANS[planName].model;
  const dossierCost = featureCost(model, "classification", tokenMultiplier)
    + featureCost(model, "refinement", tokenMultiplier)
    + featureCost(model, "generation", tokenMultiplier);
  const regenerationCost = featureCost(model, "generation", tokenMultiplier);
  return usage.dossiers * dossierCost
    + usage.dossiers * usage.regenerationRate * regenerationCost;
}

function commercialRevenue(plan, annualShare) {
  return (1 - annualShare) * plan.monthlyEur + annualShare * plan.annualEur / 12;
}

function paymentFees(plan, annualShare) {
  const monthlyFee = VARIABLE_PAYMENT_RATE * plan.monthlyEur + FIXED_PAYMENT_EUR;
  const annualFeeMonthlyEquivalent = (
    VARIABLE_PAYMENT_RATE * plan.annualEur + FIXED_PAYMENT_EUR
  ) / 12;
  return (1 - annualShare) * monthlyFee + annualShare * annualFeeMonthlyEquivalent;
}

function scenarioResult(scenario) {
  const perPlan = Object.fromEntries(Object.entries(PLANS).map(([planName, plan]) => {
    const aiUsd = companyAiCost(planName, scenario.usage[planName]);
    const revenueEur = commercialRevenue(plan, scenario.annualShare);
    const paymentEur = paymentFees(plan, scenario.annualShare);
    return [planName, {
      aiUsd,
      revenueEur,
      paymentEur,
      contributionEur: revenueEur - paymentEur - aiUsd / USD_PER_EUR,
    }];
  }));

  const portfolio = Object.entries(scenario.mix).reduce((total, [planName, share]) => {
    const row = perPlan[planName];
    total.aiUsd += share * row.aiUsd;
    total.revenueEur += share * row.revenueEur;
    total.paymentEur += share * row.paymentEur;
    return total;
  }, { aiUsd: 0, revenueEur: 0, paymentEur: 0 });
  portfolio.contributionEur = portfolio.revenueEur - portfolio.paymentEur
    - portfolio.aiUsd / USD_PER_EUR;
  return { perPlan, portfolio };
}

const results = Object.fromEntries(
  Object.entries(SCENARIOS).map(([name, scenario]) => [name, scenarioResult(scenario)]),
);

const businessCentral = SCENARIOS.central.usage.business;
const businessTerraCost = companyAiCost("business", businessCentral);
const businessSolCost = companyAiCost("business", businessCentral, 1, "sol");
const businessUpgrade = Object.fromEntries([0.10, 0.25, 0.50, 1].map((share) => [
  `${share * 100}%`,
  businessTerraCost + share * (businessSolCost - businessTerraCost),
]));

const envelopes = Object.fromEntries([30, 100, 200, 500, 1_000].map((envelope) => [
  envelope,
  Object.fromEntries(Object.entries(results).map(([name, result]) => [name, {
    theoreticalCompanies: Math.floor(envelope / result.portfolio.aiUsd),
    companiesWith20PercentReserve: Math.floor(envelope * 0.8 / result.portfolio.aiUsd),
  }])),
]));

const fairUsePro = {
  noRegeneration: companyAiCost("pro", { dossiers: 400, regenerationRate: 0 }),
  fiftyPercentRegeneration: companyAiCost("pro", { dossiers: 400, regenerationRate: 0.50 }),
  oneRegenerationPerDossier: companyAiCost("pro", { dossiers: 400, regenerationRate: 1 }),
};

// Every regenerated draft consumes one monthly estimate slot for its author.
const servedPro = [0, 0.5, 1].map((rate) => {
  const capacity = PLANS.pro.fairUse;
  const dossiers = Math.round(capacity / (1 + rate));
  const regenerations = capacity - dossiers;
  const aiUsd = companyAiCost("pro", { dossiers, regenerationRate: regenerations / dossiers });
  return { dossiers, regenerations, savedVersions: capacity, aiUsd };
});

const output = {
  assumptions: {
    usdPerEur: USD_PER_EUR,
    variablePaymentRate: VARIABLE_PAYMENT_RATE,
    fixedPaymentEur: FIXED_PAYMENT_EUR,
    models: MODELS,
    features: FEATURES,
  },
  scenarios: results,
  businessCentralUpgradeToSol: businessUpgrade,
  proDemandBeforeLimits: fairUsePro,
  proServedAtMonthlyQuota: servedPro,
  envelopes,
};

const close = (actual, expected, tolerance = 1e-12) => {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`Expected ${expected}, received ${actual}`);
  }
};

close(results.prudent.portfolio.aiUsd, 0.239664);
close(results.central.portfolio.aiUsd, 1.138928);
close(results.intensif.portfolio.aiUsd, 5.4712);
close(results.central.perPlan.business.aiUsd, 0.5808);
close(results.central.perPlan.pro.aiUsd, 4.352);
close(fairUsePro.fiftyPercentRegeneration, 25.6);
close(businessUpgrade["25%"], 0.726);
close(servedPro[0].aiUsd, 19.2);
close(servedPro[1].aiUsd, 17.072);
close(servedPro[2].aiUsd, 16);

console.log(JSON.stringify(output, null, 2));
