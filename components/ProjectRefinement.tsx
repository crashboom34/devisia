'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Check, ClipboardList, List, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import type { RefinementState } from '@/supabase/functions/_shared/btp-refinement';
import { mergeProjectKnowledge } from '@/supabase/functions/_shared/project-knowledge-refinement';
import { toast } from 'sonner';
import AiRoutingSelector from '@/components/AiRoutingSelector';
import RefinementRecoveryNotice from '@/components/refinement/RefinementRecoveryNotice';
import {
  AiClientError,
  areSubmittedAnswersPersisted,
  aiErrorFromResponse,
  beginAiOperation,
  connectionAiError,
  createAiRequestId,
  endAiOperation,
  isValidAiOperationResult,
  shouldRetainAiRequestId,
  type AiRequestPreference,
} from '@/lib/ai-client';

interface Props {
  projectId: string;
  organizationId: string;
  planKnowledgeEnabled?: boolean;
  deferInitialAnalysis?: boolean;
  onEstimateCreated: () => void;
  onStateChanged?: (version: number) => void;
}

const knowledgeLabels: Record<string, string> = {
  'surface-projet-m2': 'Surface totale des travaux du projet',
  'nombre-niveaux': 'Nombre de niveaux de la zone de travaux',
  'nombre-fenetres': 'Nombre de fenêtres du périmètre des travaux',
  'hauteur-sous-plafond-m': 'Hauteur sous plafond à l’échelle du projet',
};

export default function ProjectRefinement({ projectId, organizationId, planKnowledgeEnabled, deferInitialAnalysis, onEstimateCreated, onStateChanged }: Props) {
  const [state, setState] = useState<RefinementState | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<'questions' | 'estimate' | 'correction' | 'plans' | null>(null);
  const [error, setError] = useState('');
  const [failedOperation, setFailedOperation] = useState<'questions' | 'estimate' | null>(null);
  const [retryableFailure, setRetryableFailure] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<{
    message: string;
    answersSaved: boolean;
    canRetry: boolean;
  } | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [activeQuestion, setActiveQuestion] = useState(0);
  const [showAllQuestions, setShowAllQuestions] = useState(false);
  const [editingAnswerId, setEditingAnswerId] = useState<string | null>(null);
  const [correctedAnswer, setCorrectedAnswer] = useState('');
  const [complexity, setComplexity] = useState<1 | 2 | 3 | null>(null);
  const [aiPreference, setAiPreference] = useState<AiRequestPreference | null>(null);
  const started = useRef(false);
  const requestIds = useRef(new Map<string, string>());
  const inFlight = useRef(new Set<string>());

  const load = useCallback(async (apply = true): Promise<RefinementState | null | undefined> => {
    setLoading(true);
    const [{ data, error: readError }, { data: classification }] = await Promise.all([
      supabase.from('project_refinements').select('*').eq('project_id', projectId).maybeSingle(),
      supabase.from('quote_classifications').select('complexity').eq('project_id', projectId).maybeSingle(),
    ]);
    if ([1, 2, 3].includes(Number(classification?.complexity))) setComplexity(Number(classification!.complexity) as 1 | 2 | 3);
    if (readError) setError('Le dossier d’affinage est indisponible. Vérifiez que sa mise à jour a été installée.');
    else if (apply) { setState(data as RefinementState | null); if (data) onStateChanged?.(data.version); setError(''); }
    setLoading(false);
    return readError ? undefined : data as RefinementState | null;
  }, [projectId, onStateChanged]);

  useEffect(() => { void load(); }, [load]);

  function operationKeyFor(name: string, payload: Record<string, unknown>) {
    return `${name}:${JSON.stringify({ ...payload, ...aiPreference })}`;
  }

  async function invoke(name: string, payload: Record<string, unknown>) {
    const operationKey = operationKeyFor(name, payload);
    const requestId = requestIds.current.get(operationKey) ?? createAiRequestId();
    if (!beginAiOperation(inFlight.current, operationKey)) {
      throw aiErrorFromResponse(409, { code: 'duplicate_request' });
    }
    requestIds.current.set(operationKey, requestId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Session expirée, reconnectez-vous.');
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      if (!url) throw new Error('Configuration Supabase manquante.');
      let result: Response;
      try {
        result = await fetch(`${url}/functions/v1/${name}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': requestId,
          },
          body: JSON.stringify({ ...payload, ...aiPreference, requestId }),
        });
      } catch {
        throw connectionAiError();
      }
      const body = await result.json().catch(() => ({}));
      if (!result.ok) {
        throw aiErrorFromResponse(result.status, body);
      }
      if (!isValidAiOperationResult(name, body, payload)) {
        throw aiErrorFromResponse(503, {
          code: 'persistence_failed',
          correlationId: result.headers.get('X-Correlation-Id'),
        });
      }
      requestIds.current.delete(operationKey);
      return body;
    } catch (cause) {
      if (!shouldRetainAiRequestId(cause)) requestIds.current.delete(operationKey);
      throw cause;
    } finally {
      endAiOperation(inFlight.current, operationKey);
    }
  }

  async function syncPlanKnowledge() {
    setWorking('plans'); setError('');
    setFailedOperation(null);
    try {
      const result = await invoke('refine-project', {
        projectId, expectedVersion: state?.version ?? 0, syncPlanKnowledge: true,
      });
      setState(result.refinement);
      onStateChanged?.(result.refinement.version);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La reprise des plans a échoué.');
    } finally {
      setWorking(null);
    }
  }

  async function ask(nextAnswers?: { id: string; value: string }[]) {
    setWorking('questions'); setError(''); setRecoveryNotice(null);
    const previousVersion = state?.version ?? 0;
    try {
      const result = await invoke('refine-project', {
        projectId, expectedVersion: state?.version ?? 0,
        ...(nextAnswers ? { answers: nextAnswers } : {}),
      });
      setState(result.refinement);
      if ([1, 2, 3].includes(Number(result.complexity))) setComplexity(Number(result.complexity) as 1 | 2 | 3);
      onStateChanged?.(result.refinement.version);
      setAnswers({});
      setFailedOperation(null);
      setRetryableFailure(false);
      setRecoveryNotice(null);
    } catch (cause) {
      const failure = cause instanceof AiClientError ? cause : null;
      const message = cause instanceof Error ? cause.message : 'Impossible de poursuivre l’analyse.';
      const persisted = await load(false);
      if (persisted && persisted.version > previousVersion) {
        setState(persisted);
        onStateChanged?.(persisted.version);
        if (nextAnswers?.length && areSubmittedAnswersPersisted(persisted, nextAnswers)) {
          requestIds.current.delete(operationKeyFor('refine-project', {
            projectId, expectedVersion: previousVersion, answers: nextAnswers,
          }));
          setAnswers({});
          setFailedOperation(null);
          setRetryableFailure(false);
          setError('');
          setRecoveryNotice({
            message: failure?.message ?? 'La génération de nouvelles questions n’a pas abouti. Vous pouvez reprendre l’analyse sans ressaisir vos réponses.',
            answersSaved: true,
            canRetry: failure?.retryable ?? false,
          });
        } else {
          setFailedOperation(null);
          setRetryableFailure(false);
          setError(failure?.code === 'stale_data'
            ? failure.message
            : 'Le dossier a été actualisé après la demande. Vérifiez les dernières données avant de poursuivre.');
        }
      } else {
        setFailedOperation('questions');
        setRetryableFailure(failure?.retryable ?? false);
        setError(message);
      }
    } finally {
      setWorking(null);
    }
  }

  useEffect(() => {
    if (!deferInitialAnalysis && !loading && aiPreference && !state && !error && !started.current) {
      started.current = true;
      void ask();
    }
  // The initial analysis runs once after the saved dossier has loaded.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, aiPreference, state, error, deferInitialAnalysis]);

  async function createPreliminary() {
    if (!state) return;
    setWorking('estimate'); setError('');
    const payload = { projectId, scenarioType: 'standard', refinementVersion: state.version };
    try {
      await invoke('generate-estimate', payload);
      toast.success('Estimation préliminaire créée. Vérifiez les montants et la TVA avant remise.');
      setFailedOperation(null);
      setRetryableFailure(false);
      setRecoveryNotice(null);
      onEstimateCreated();
    } catch (cause) {
      const failure = cause instanceof AiClientError ? cause : null;
      setFailedOperation('estimate');
      setRetryableFailure(failure?.retryable ?? false);
      setError(failure?.retryable
        ? `${failure.message} Vérifiez la liste des devis avant une nouvelle tentative.`
        : cause instanceof Error ? cause.message : 'Le chiffrage a échoué.');
    } finally { setWorking(null); }
  }

  async function saveCorrection() {
    if (!state || !editingAnswerId || !correctedAnswer.trim()) return;
    setWorking('correction');
    setError('');
    try {
      const result = await invoke('refine-project', {
        projectId,
        expectedVersion: state.version,
        corrections: [{ id: editingAnswerId, value: correctedAnswer.trim() }],
      });
      setState(result.refinement);
      onStateChanged?.(result.refinement.version);
      setEditingAnswerId(null);
      setCorrectedAnswer('');
      toast.success('Réponse mise à jour.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de corriger cette réponse.');
    } finally {
      setWorking(null);
    }
  }

  const activeState = state && !planKnowledgeEnabled ? mergeProjectKnowledge(state, []).state : state;
  const open = activeState?.questions.filter((question) => question.status === 'OPEN') || [];
  const answered = activeState?.questions.filter((question) => question.status === 'ANSWERED') || [];
  const knowledgeFacts = activeState?.facts.filter((fact) => fact.source === 'knowledge' && fact.provenance) || [];
  const ready = open.map((q) => ({ id: q.id, value: answers[q.id]?.trim() || '' })).filter((answer) => answer.value);
  const displayedQuestions = showAllQuestions ? open : open.slice(activeQuestion, activeQuestion + 1);
  const questionProgress = open.length > 0
    ? Math.round((answered.length / (answered.length + open.length)) * 100)
    : 100;

  useEffect(() => {
    if (activeQuestion >= open.length) setActiveQuestion(Math.max(0, open.length - 1));
  }, [activeQuestion, open.length]);

  if (loading) return <div className="rounded-xl border border-slate-700 p-8 text-center text-slate-400"><Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />Chargement du dossier…</div>;

  return (
    <div className="space-y-5" aria-live="polite">
      <div className="rounded-2xl bg-slate-900/70 p-5 shadow-sm ring-1 ring-white/10 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <div className="mb-2 flex items-center gap-2 text-cyan-300"><ClipboardList className="h-4 w-4" /><span className="text-xs font-semibold uppercase tracking-[0.14em]">Affinage du chantier</span></div>
            <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">Les précisions utiles au chiffrage</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">Répondez à votre rythme. Vous pouvez chiffrer avec les informations disponibles et compléter le dossier plus tard.</p>
          </div>
          <div className="flex shrink-0 items-center gap-4 text-sm">
            <div><span className="block text-lg font-semibold text-white">{answered.length}</span><span className="text-xs text-slate-400">enregistrées</span></div>
            <div className="h-8 w-px bg-slate-700" />
            <div><span className="block text-lg font-semibold text-white">{open.length}</span><span className="text-xs text-slate-400">à préciser</span></div>
          </div>
        </div>
        {open.length > 0 && <div className="mt-5" role="progressbar" aria-label="Avancement de l’affinage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={questionProgress}>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-cyan-400 transition-[width]" style={{ width: `${questionProgress}%` }} /></div>
        </div>}
      </div>

      {error && <div role="alert" className="flex flex-col gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200 sm:flex-row sm:items-center"><div className="flex flex-1 gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></div>{failedOperation && retryableFailure && <Button size="sm" variant="outline" disabled={!!working} onClick={() => failedOperation === 'estimate' ? void createPreliminary() : void ask(state ? ready : undefined)}><RefreshCw className="mr-2 h-4 w-4" />Réessayer</Button>}</div>}

      {recoveryNotice && state && <RefinementRecoveryNotice
        message={recoveryNotice.message}
        answersSaved={recoveryNotice.answersSaved}
        canRetry={recoveryNotice.canRetry}
        disabled={!!working}
        onRetry={() => void ask()}
        onContinue={() => void createPreliminary()}
      />}

      {planKnowledgeEnabled && <Button type="button" variant="outline" disabled={!!working} onClick={() => void syncPlanKnowledge()}>
        {working === 'plans' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Reprendre les faits validés des plans
      </Button>}

      {knowledgeFacts.length > 0 && <details className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4 text-sm text-slate-300">
        <summary className="min-h-11 cursor-pointer py-2 font-medium text-white">Données validées réutilisées ({knowledgeFacts.length})</summary>
        <div className="mt-2 space-y-3">{knowledgeFacts.map((fact) => <div key={fact.key} className="rounded-lg bg-slate-950/30 p-3">
          <p className="text-xs text-slate-400">{state?.questions.find((question) => question.id === fact.key)?.text ?? knowledgeLabels[fact.key] ?? fact.key}</p>
          <p className="mt-1 font-medium text-white">{fact.value}</p>
          <ul className="mt-1 space-y-1 text-xs text-slate-400">{fact.provenance!.sources.map((source) => <li key={`${source.factId}-${source.documentVersionId ?? 'artisan'}-${source.pageNumber ?? 0}`}>
            Source : {source.label}{source.pageNumber ? ` · page ${source.pageNumber}` : ''} · validée le {new Date(fact.provenance!.validatedAt).toLocaleDateString('fr-FR')}
          </li>)}</ul>
        </div>)}</div>
      </details>}

      {!state && !error && <Card className="border-slate-700 bg-slate-900"><CardContent className="p-6"><p className="mb-4 text-sm text-slate-300">{working ? 'Recherche des questions utiles…' : 'La description est enregistrée. Lancez l’analyse pour recevoir les premières questions utiles.'}</p><Button disabled={!!working} onClick={() => ask()} className="bg-cyan-600 hover:bg-cyan-500">{working ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}Analyser le chantier</Button></CardContent></Card>}

      {state && open.length > 0 && <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-slate-300">{showAllQuestions ? `${open.length} questions à préciser` : `Question ${activeQuestion + 1} sur ${open.length}`}</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowAllQuestions((value) => !value)} className="min-h-[44px] text-slate-300 hover:bg-slate-800 hover:text-white"><List className="mr-2 h-4 w-4" />{showAllQuestions ? 'Une par une' : 'Voir toutes'}</Button>
        </div>
        {displayedQuestions.map((question) => {
          const index = open.findIndex((candidate) => candidate.id === question.id);
          return <Card key={question.id} className="border-0 bg-slate-900/80 shadow-sm ring-1 ring-white/10"><CardContent className="space-y-4 p-5 sm:p-6">
          <div className="flex items-start gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cyan-500/10 text-xs font-semibold text-cyan-300">{index + 1}</span><div><label htmlFor={`answer-${question.id}`} className="text-base font-medium leading-6 text-white">{question.text}</label>{question.why && <p className="mt-2 text-sm leading-5 text-slate-400">{question.why}</p>}</div></div>
          <Textarea id={`answer-${question.id}`} value={answers[question.id] || ''} maxLength={2000} rows={3} disabled={!!working}
            onChange={(event) => setAnswers((previous) => ({ ...previous, [question.id]: event.target.value }))}
            placeholder="Votre réponse, même approximative…" className="min-h-24 border-slate-700 bg-slate-950/50 text-base text-white placeholder:text-slate-500" />
          <button type="button" disabled={!!working} onClick={() => setAnswers((previous) => ({ ...previous, [question.id]: 'Je ne sais pas' }))} className="inline-flex min-h-[44px] items-center text-sm text-cyan-300 underline-offset-4 hover:underline">Je ne sais pas encore</button>
        </CardContent></Card>})}
        <div className="flex flex-col gap-3 rounded-xl bg-slate-900/40 p-3 sm:flex-row sm:items-center sm:justify-between">
          {!showAllQuestions && <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={activeQuestion === 0 || !!working} onClick={() => setActiveQuestion((index) => Math.max(0, index - 1))} className="min-h-[44px] text-slate-300"><ArrowLeft className="mr-2 h-4 w-4" />Précédente</Button>
            <Button type="button" variant="ghost" size="sm" disabled={activeQuestion >= open.length - 1 || !!working} onClick={() => setActiveQuestion((index) => Math.min(open.length - 1, index + 1))} className="min-h-[44px] text-slate-300">Plus tard<ArrowRight className="ml-2 h-4 w-4" /></Button>
          </div>}
          <Button disabled={!ready.length || !!working} onClick={() => ask(ready)} className="min-h-[44px] w-full bg-cyan-600 hover:bg-cyan-500 sm:ml-auto sm:w-auto">
            {working === 'questions' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
            Enregistrer {ready.length > 1 ? `${ready.length} réponses` : 'la réponse'}
          </Button>
        </div>
      </div>}

      {state && open.length === 0 && <Card className="border-emerald-500/20 bg-emerald-500/5"><CardContent className="flex items-start gap-3 p-5"><Check className="mt-0.5 h-5 w-5 text-emerald-300" /><div><p className="font-medium text-white">Première analyse terminée</p><p className="mt-1 text-sm text-slate-400">Vous pouvez poursuivre l’échange ou lancer une estimation préliminaire.</p><Button variant="ghost" size="sm" disabled={!!working} onClick={() => ask()} className="mt-2 px-0 text-cyan-300 hover:text-white"><RefreshCw className="mr-2 h-4 w-4" />Chercher d’autres points à préciser</Button></div></CardContent></Card>}

      {answered.length > 0 && <details className="rounded-xl bg-slate-900/50 p-4 text-sm text-slate-300 ring-1 ring-white/10"><summary className="min-h-11 cursor-pointer py-2 font-medium text-white">Réponses enregistrées ({answered.length})</summary><div className="mt-2 divide-y divide-slate-800">{answered.map((question) => <div key={question.id} className="py-4">
        <div className="flex items-start justify-between gap-4"><p className="text-slate-400">{question.text}</p>{editingAnswerId !== question.id && <Button type="button" variant="ghost" size="sm" disabled={!!working} onClick={() => { setEditingAnswerId(question.id); setCorrectedAnswer(question.answer || ''); }} className="min-h-[44px] shrink-0 text-cyan-300">Modifier</Button>}</div>
        {editingAnswerId === question.id ? <div className="mt-3 space-y-3">
          <Textarea aria-label={`Modifier la réponse : ${question.text}`} value={correctedAnswer} maxLength={2000} rows={3} disabled={!!working} onChange={(event) => setCorrectedAnswer(event.target.value)} className="border-slate-700 bg-slate-950/50 text-base text-white" />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="ghost" disabled={!!working} onClick={() => { setEditingAnswerId(null); setCorrectedAnswer(''); }} className="min-h-[44px] text-slate-300">Annuler</Button><Button type="button" disabled={!!working || !correctedAnswer.trim() || correctedAnswer.trim() === question.answer} onClick={saveCorrection} className="min-h-[44px] bg-cyan-600 hover:bg-cyan-500">{working === 'correction' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enregistrer la correction</Button></div>
        </div> : <p className="mt-1 whitespace-pre-wrap text-white">{question.answer}</p>}
      </div>)}</div></details>}

      {state && <div className="flex flex-col gap-4 rounded-xl bg-cyan-500/5 p-4 ring-1 ring-cyan-500/20 sm:flex-row sm:items-center sm:justify-between"><p className="max-w-xl text-sm leading-6 text-slate-300"><span className="font-medium text-white">Vous pouvez avancer dès maintenant.</span> Les hypothèses et données à vérifier resteront signalées dans le chiffrage.</p><Button disabled={!!working} onClick={createPreliminary} className="min-h-[44px] shrink-0 bg-cyan-600 text-white hover:bg-cyan-500">{working === 'estimate' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}Générer le chiffrage</Button></div>}

      <AiRoutingSelector
        organizationId={organizationId}
        disabled={!!working}
        onPreferenceChange={setAiPreference}
      />
    </div>
  );
}
