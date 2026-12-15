'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { demoKnowledgeAnswers, type KnowledgeFact } from '@/lib/plans-metres/project-knowledge';
import { mergeProjectKnowledge } from '@/supabase/functions/_shared/project-knowledge-refinement';
import type { RefinementState } from '@/supabase/functions/_shared/btp-refinement';

export function ProjectKnowledgeDemoRefinement({ facts, projectId }: { facts: KnowledgeFact[]; projectId: string }) {
  const [opened, setOpened] = useState(false);
  const initial: RefinementState = {
    project_id: projectId, version: 1, status: 'REFINEMENT', facts: [],
    questions: [
      { id: 'surface-projet-m2', module: 'btp-takeoff', text: 'Quelle est la surface totale des travaux ?', why: '', impact: 'BLOCKING', affectedLots: [], status: 'OPEN' },
      { id: 'acces-chantier', module: 'btp-planning', text: 'Quelles sont les contraintes d’accès au chantier ?', why: '', impact: 'HIGH', affectedLots: [], status: 'OPEN' },
    ],
  };
  const { state, applied } = mergeProjectKnowledge(initial, demoKnowledgeAnswers(facts));
  return (
    <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/30 p-4" aria-labelledby="knowledge-demo-refine">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="knowledge-demo-refine" className="text-sm font-semibold text-white">Affinage du dossier témoin</h2>
        <Button type="button" size="sm" variant="outline" aria-expanded={opened} onClick={() => setOpened(!opened)}>
          {opened ? 'Replier l’affinage' : 'Préparer l’affinage'}
        </Button>
      </div>
      {opened && <>
        {applied.map((item) => <p key={item.answerKey} className="text-xs text-emerald-200">
          Repris dans l’affinage · {item.value} · {item.provenance.sources.map((source) => (
            source.label + (source.pageNumber ? ' · p. ' + source.pageNumber : '')
          )).join(' / ')}
        </p>)}
        <ul className="grid gap-1 text-xs text-slate-300" aria-label="Questions à renseigner">
          {state.questions.filter((question) => question.status === 'OPEN').map((question) => (
            <li key={question.id}>{question.text}</li>
          ))}
        </ul>
      </>}
    </section>
  );
}
