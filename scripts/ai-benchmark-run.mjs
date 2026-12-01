/** Local benchmark only. Prints a plan unless the operator explicitly enables 12 bounded attempts. */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cases, instructions, models, schema, score, summarize } from './ai-benchmark.mjs';

const rates = {
  'gpt-6-luna': [0.1, 0.01, 0.5], 'gpt-6.1-terra': [1, 0.05, 5],
  'gpt-6.2-sol': [2, 0.1, 10], 'gpt-6.2-astra': [8, 0.4, 40],
};
const maxOutputTokens = 400;
const maxInputTokens = 4096;
function requestFor(item) {
  return {
    instructions, input: item.brief, reasoningEffort: 'low', maxOutputTokens,
    responseFormat: { type: 'json_schema', json_schema: { name: 'dossier_btp', strict: true, schema } },
  };
}

export function measureUsage(model, usage) {
  if (!usage?.usageReported) return {};
  const [input, cache, output] = rates[model];
  const estimatedUsd = ((usage.tokensInput - usage.tokensCached) * input + usage.tokensCached * cache +
    usage.tokensOutput * output) / 1e6;
  return { inputTokens: usage.tokensInput, cachedTokens: usage.tokensCached, outputTokens: usage.tokensOutput,
    reasoningTokens: usage.tokensReasoning, estimatedUsd };
}

export function budgetPlan() {
  const calls = models.flatMap(model => cases.map(item => {
    const bytes = new TextEncoder().encode(JSON.stringify(requestFor(item))).length;
    if (bytes + 1024 > maxInputTokens) throw new Error('Dossier hors enveloppe.');
    const [input, , output] = rates[model];
    // Allow Standard short-context cache writes and a 10% regional surcharge.
    const maxUsd = Math.ceil(1.1 * (maxInputTokens * input * 2.5 + maxOutputTokens * output)) / 1e6;
    return { model, caseId: item.id, maxUsd };
  }));
  const totalMaxUsd = calls.reduce((sum, item) => sum + item.maxUsd, 0);
  if (totalMaxUsd > 1) throw new Error('Plafond cumulé de 1 USD dépassé.');
  return { calls, totalMaxUsd, maxInputTokens, maxOutputTokens };
}

if (import.meta.main) {
  const plan = budgetPlan();
  if (Deno.args.length === 0) {
    console.log(JSON.stringify(plan, null, 2));
  } else if (Deno.args.length === 1 && Deno.args[0] === '--live-verified-rates') {
    if (!Deno.env.get('OPENAI_API_KEY')) throw new Error('Clé du projet absente.');
    const providerModule = new URL('../supabase/functions/_shared/ai-provider.ts', import.meta.url);
    const { callAiProvider } = await import(providerModule.href);
    const dir = join(homedir(), '.devisia', 'benchmark-v1');
    await Deno.mkdir(dir, { recursive: true, mode: 0o700 });
    const results = [];
    for (const {model, caseId} of plan.calls) {
      const file = join(dir, model + '-' + caseId + '.json');
      // Atomically consume this attempt before dispatch. A crash or competing run cannot replay it.
      let claim;
      try { claim = await Deno.open(file, { write: true, createNew: true, mode: 0o600 }); }
      catch (error) {
        if (!(error instanceof Deno.errors.AlreadyExists)) throw error;
        const previous = await Deno.readTextFile(file);
        if (previous) results.push(JSON.parse(previous));
        continue;
      }
      const started = performance.now();
      let row = { model, caseId, status: 'error' };
      try {
        const item = cases.find(record => record.id === caseId);
        const result = await callAiProvider({ id: model, model_id: model, display_name: model, provider: 'openai', reasoning_efforts: ['low'] }, requestFor(item));
        row = { ...row, ...measureUsage(model, result) };
        row.output = JSON.parse(result.content);
        row.status = 'success';
      } catch (error) {
        if (error?.usage) row = { ...row, ...measureUsage(model, error.usage) };
        // Keep only reported metrics. The durable claim covers ambiguous provider outcomes.
      } finally {
        row.latencyMs = Math.round(performance.now() - started);
        const writer = claim.writable.getWriter();
        await writer.write(new TextEncoder().encode(JSON.stringify(row)));
        await writer.close();
      }
      results.push(row);
      if (row.status === 'error') break;
    }
    const measurements = score(results);
    console.log(JSON.stringify({ plan, measurements, summary: summarize(measurements) }, null, 2));
  } else {
    throw new Error('Argument inconnu.');
  }
}
