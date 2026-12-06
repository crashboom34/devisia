import { strict as assert } from 'node:assert';
import {
  PROJECT_KNOWLEDGE_FACT_MAP,
  listProjectKnowledgeAnswers,
  mergeProjectKnowledge,
  refreshPlanKnowledgeForNewEstimate,
} from '../_shared/project-knowledge-refinement.ts';
import { buildRefinedDescription, reviseAnswers, type RefinementState } from '../_shared/btp-refinement.ts';

const factId = '00000000-0000-4000-8000-000000000001';
const documentId = '00000000-0000-4000-8000-000000000002';
const versionId = '00000000-0000-4000-8000-000000000003';

function row(overrides: Record<string, unknown> = {}) {
  return {
    answer_key: 'surface-projet-m2', answer_value: '42.5', answer_unit: 'm²', fact_ids: [factId],
    sources: [{
      fact_id: factId, source_type: 'plan', document_id: documentId,
      document_version_id: versionId, page_number: 2, label: 'Plan RDC validé',
    }],
    validated_at: '2026-12-06T09:00:00.000Z',
    ...overrides,
  };
}

function state(): RefinementState {
  return {
    project_id: 'project', version: 4, status: 'REFINEMENT', facts: [],
    questions: [{
      id: 'surface-projet-m2', module: 'btp-takeoff',
      text: 'Quelle est la surface totale des travaux de ce projet ?',
      why: 'La quantité change le chiffrage.', impact: 'HIGH', affectedLots: ['Projet'], status: 'OPEN',
    }],
  };
}

Deno.test('project knowledge exports only the four exact project-wide mappings', () => {
  assert.deepEqual(PROJECT_KNOWLEDGE_FACT_MAP, {
    project_surface: 'surface-projet-m2', levels: 'nombre-niveaux',
    window_count: 'nombre-fenetres', ceiling_height: 'hauteur-sous-plafond-m',
  });
  const noWindow = mergeProjectKnowledge(state(), [row({
    answer_key: 'nombre-fenetres', answer_value: '0', answer_unit: null,
  })]);
  assert.equal(noWindow.state.facts[0].value, '0');
});

Deno.test('validated project knowledge answers an exact open question with provenance', () => {
  const merged = mergeProjectKnowledge(state(), [row()]);
  assert.equal(merged.ignored, 0);
  assert.equal(merged.applied.length, 1);
  assert.equal(merged.state.version, 4);
  assert.deepEqual(merged.state.questions[0], {
    ...state().questions[0], status: 'ANSWERED', answer: '42,5 m²', answerSource: 'knowledge',
  });
  assert.equal(merged.state.facts[0].source, 'knowledge');
  assert.equal(merged.state.facts[0].revision, 5);
  assert.deepEqual(merged.state.facts[0].provenance?.factIds, [factId]);
  assert.match(buildRefinedDescription('Rénovation', merged.state), /42,5 m²/);
});

Deno.test('an authoritative withdrawal removes only knowledge and reopens only its answer', () => {
  const applied = mergeProjectKnowledge(state(), [row()]).state;
  const withdrawn = mergeProjectKnowledge(applied, []);
  assert.equal(withdrawn.state.facts.length, 0);
  assert.equal(withdrawn.state.questions[0].status, 'OPEN');
  assert.equal(withdrawn.state.questions[0].answer, undefined);
  assert.equal(withdrawn.state.questions[0].answerSource, undefined);

  const unavailable = mergeProjectKnowledge(applied, null);
  assert.deepEqual(unavailable.state, applied);
});

Deno.test('a new estimate rechecks formerly accepted plan facts and leaves saved history alone', async () => {
  const saved = mergeProjectKnowledge(state(), [row()]).state;
  saved.facts.push({ key: 'manual', value: 'Entrée latérale', source: 'user', status: 'KNOWN', scope: 'BASE', revision: 4 });

  const active = await refreshPlanKnowledgeForNewEstimate(saved, async () => ({
    status: 'available', rows: [row({ answer_value: '46' })],
  }));
  assert.match(buildRefinedDescription('Rénovation', active), /46 m²/);

  const denied = await refreshPlanKnowledgeForNewEstimate(saved, async () => ({ status: 'available', rows: [] }));
  assert.equal(denied.questions[0].status, 'OPEN');
  assert.equal(denied.questions[0].answer, undefined);
  assert.equal(denied.facts[0].value, 'Entrée latérale');
  assert.doesNotMatch(buildRefinedDescription('Rénovation', denied), /42,5 m²/);
  assert.equal(saved.questions[0].answer, '42,5 m²');

  const unverified = await refreshPlanKnowledgeForNewEstimate(saved, async () => { throw new Error('inaccessible'); });
  assert.deepEqual(unverified, denied);
});

Deno.test('validated knowledge never overwrites or reopens an explicit artisan answer', () => {
  const explicit = state();
  explicit.questions[0] = {
    ...explicit.questions[0], status: 'ANSWERED', answer: '40 m²', answerSource: 'user',
  };
  explicit.facts = [{
    key: 'surface-projet-m2', value: '40 m²', status: 'KNOWN', scope: 'BASE', source: 'user', revision: 4,
  }];
  const merged = mergeProjectKnowledge(explicit, [row()]);
  assert.deepEqual(merged.applied, []);
  assert.deepEqual(merged.state, explicit);
  assert.deepEqual(mergeProjectKnowledge(explicit, []).state, explicit);
});

Deno.test('an artisan correction replaces an applied knowledge answer at the same saved revision', () => {
  const applied = mergeProjectKnowledge(state(), [row()]).state;
  const corrected = reviseAnswers(applied, [{ id: 'surface-projet-m2', value: '41 m² après relevé' }]);
  const correctedVersion = corrected.version;
  const reconciled = mergeProjectKnowledge({ ...corrected, version: state().version }, []);
  const savedState = { ...reconciled.state, version: correctedVersion };

  assert.equal(savedState.version, 5);
  assert.deepEqual(savedState.questions[0], {
    ...state().questions[0], status: 'ANSWERED', answer: '41 m² après relevé', answerSource: 'user',
  });
  assert.deepEqual(savedState.facts, [{
    key: 'surface-projet-m2', value: '41 m² après relevé', status: 'KNOWN',
    scope: 'UNDECIDED', source: 'user', revision: 5,
  }]);
});

Deno.test('ambiguity, unknown mappings, invalid units and incomplete provenance are rejected', () => {
  const inputs = [
    row(), row({ answer_value: '43' }), row({ answer_key: 'habitable-area' }),
    row({ answer_key: 'hauteur-sous-plafond-m', answer_value: '2.5', answer_unit: 'cm' }),
    row({ answer_key: 'nombre-niveaux', answer_value: '2', answer_unit: null, sources: [] }),
  ];
  const merged = mergeProjectKnowledge(state(), inputs);
  assert.deepEqual(merged.applied, []);
  assert.equal(merged.ignored, inputs.length);
  assert.deepEqual(merged.state, state());
});

Deno.test('missing knowledge RPC is isolated while permission failures propagate', async () => {
  assert.deepEqual(await listProjectKnowledgeAnswers({
    rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'not in schema cache' } }),
  }, 'project'), { status: 'unavailable', rows: [] });
  assert.deepEqual(await listProjectKnowledgeAnswers({
    rpc: async () => ({ data: null, error: { code: '55000', message: 'Project knowledge disabled' } }),
  }, 'project'), { status: 'unavailable', rows: [] });
  await assert.rejects(() => listProjectKnowledgeAnswers({
    rpc: async () => ({ data: null, error: { code: '42501', message: 'forbidden' } }),
  }, 'project'), (error: unknown) => (error as { code?: string }).code === '42501');
});
