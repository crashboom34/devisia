import { resolveAiPrompt, QUESTION_SCHEMA } from '../_shared/ai-prompts.ts';

Deno.test('la version active du registre et les contraintes BTP suivent la requête', async () => {
  let version = 1;
  const calls: string[] = [];
  const query = {
    select() { return this; },
    eq(key: string, value: unknown) { calls.push(key + '=' + value); return this; },
    order(key: string, options: { ascending: boolean }) { calls.push(key + '=' + options.ascending); return this; },
    limit() { return this; },
    maybeSingle() { return { data: { version, system_prompt: 'Directive du registre' } }; },
  };
  const db = { from(table: string) { if (table !== 'prompt_templates') throw new Error(table); return query; } };
  const first = await resolveAiPrompt(db, 'quote-generation', 'Validation du brouillon obligatoire.');
  version = 2;
  const next = await resolveAiPrompt(db, 'quote-generation', 'Validation du brouillon obligatoire.');
  if (first.version === next.version || !next.instructions.includes('Validation du brouillon obligatoire.') ||
      !next.instructions.includes('Directive du registre') || !calls.includes('enabled=true') || !calls.includes('version=false')) {
    throw new Error('Résolution de version invalide');
  }
  if (QUESTION_SCHEMA.json_schema.schema.properties.questions.items.properties.module.enum.length !== 10) {
    throw new Error('Modules documentaires BTP manquants.');
  }
});
