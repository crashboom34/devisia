'use client';
/* eslint-disable react/no-unescaped-entities, react-hooks/exhaustive-deps */

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, FileText, Loader2, Pencil, Trash2, ChevronDown, ChevronUp, Sparkles, Camera, ClipboardList, MoreHorizontal, Ruler } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import dynamic from 'next/dynamic';
import { supabase } from '@/lib/supabase';
import UserMenu from '@/components/UserMenu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { toast } from 'sonner';
import ProjectRefinement from '@/components/ProjectRefinement';
import PreliminaryEstimateCard from '@/components/PreliminaryEstimateCard';
import { getOrganizationEntitlements, hasEntitlement } from '@/lib/entitlements';
import { estimateTtcAfterDiscount } from '@/lib/manual-estimate';
import { cn } from '@/lib/utils';
import { getPlanMeasurementCapabilities } from '@/lib/plans-metres/api-client';
import type { PlanCapability } from '@/lib/plans-metres/types';

const EstimateTable = dynamic(() => import('@/components/EstimateTable'), {
  loading: () => <div className="animate-pulse h-64 bg-gray-800 rounded-lg" />,
});

const ProjectRoomsPhotos = dynamic(() => import('@/components/ProjectRoomsPhotos'), {
  loading: () => <div className="animate-pulse h-64 bg-gray-800 rounded-lg" />,
});
const PlansMetresWorkspace = dynamic(() => import('@/components/plans-metres/PlansMetresWorkspace'), {
  loading: () => <div className="animate-pulse h-96 bg-gray-800 rounded-lg" />,
});
const ProjectVision = dynamic(() => import('@/components/vision/ProjectVision'), { ssr: false });
const ProjectTce = dynamic(() => import('@/components/tce/ProjectTce'), { ssr: false });
const ProjectSuppliers = dynamic(() => import('@/components/suppliers/ProjectSuppliers'), { ssr: false });
const ProjectLibrary = dynamic(() => import('@/components/library/ProjectLibrary'), { ssr: false });
const ProjectErp = dynamic(() => import('@/components/erp/ProjectErp'), { ssr: false });
const ProjectBim = dynamic(() => import('@/components/bim/ProjectBim'), { ssr: false });
import type { Project } from '@/lib/supabase';
import type { PlanAction } from '@/lib/workspace';

interface ProjectDetailClientProps {
  projectId: string;
  focusedQuoteId?: string;
  intent?: PlanAction | 'cadrage';
}

export default function ProjectDetailClient({ projectId, focusedQuoteId, intent }: ProjectDetailClientProps) {
  const [plansAccess, setPlansAccess] = useState<{ projectId: string; capability: PlanCapability | null }>();
  const plansCapability = plansAccess?.projectId === projectId ? plansAccess.capability : null;
  const plansEnabled = plansCapability?.enabled === true;
  const router = useRouter();
  const { user, loading: authLoading } = useAuthGuard();
  const [project, setProject] = useState<Project | null>(null);
  const [estimates, setEstimates] = useState<any[]>([]);
  const plansIntent = intent !== 'cadrage' ? intent : undefined;
  const plansAvailable = process.env.NEXT_PUBLIC_PLANS_METRES_ENABLED === 'true';
  const [activeTab, setActiveTab] = useState(focusedQuoteId ? 'devis' : intent === 'cadrage' ? 'cadrage'
    : plansIntent && plansAvailable ? 'plans' : 'infos');
  const [refinementVersion, setRefinementVersion] = useState<number | undefined>();
  const onRefinementChanged = useCallback((version: number) => setRefinementVersion(version), []);
  const [loading, setLoading] = useState(true);
  const [expandedEstimates, setExpandedEstimates] = useState<Set<string> | null>(
    () => focusedQuoteId ? new Set([focusedQuoteId]) : null,
  );
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showDeleteEstimateDialog, setShowDeleteEstimateDialog] = useState(false);
  const [estimateToDelete, setEstimateToDelete] = useState<string | null>(null);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDeletingEstimate, setIsDeletingEstimate] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [canCreateJob, setCanCreateJob] = useState(false);
  const [canDuplicateQuote, setCanDuplicateQuote] = useState(false);
  const [showAiModelNames, setShowAiModelNames] = useState(false);

  useEffect(() => {
    if (authLoading || !user) return;
    loadProject();
  }, [authLoading, user]);

  useEffect(() => {
    if (!loading && focusedQuoteId) document.getElementById(`devis-${focusedQuoteId}`)?.scrollIntoView();
  }, [loading, focusedQuoteId]);

  useEffect(() => {
    if (!user || authLoading || process.env.NEXT_PUBLIC_PLANS_METRES_ENABLED !== 'true') return;
    const controller = new AbortController();
    let checking = false;
    function checkAccess() {
      if (checking || document.visibilityState === 'hidden') return;
      checking = true;
      void getPlanMeasurementCapabilities(projectId, controller.signal).then((capability) => {
        if (controller.signal.aborted) return;
        setPlansAccess({ projectId, capability });
        if (!capability.enabled) setActiveTab((tab) => tab === 'plans' ? 'infos' : tab);
      }).catch(() => {
        if (controller.signal.aborted) return;
        setPlansAccess({ projectId, capability: null });
        setActiveTab((tab) => tab === 'plans' ? 'infos' : tab);
      }).finally(() => { checking = false; });
    }
    checkAccess();
    const interval = window.setInterval(checkAccess, 15_000);
    document.addEventListener('visibilitychange', checkAccess);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', checkAccess);
    };
  }, [authLoading, projectId, user]);

  const loadProject = async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        router.push('/dashboard');
        return;
      }
      setProject(data);

      const [estimatesResult, access, membership, aiSettings] = await Promise.all([
        supabase.rpc('get_project_estimates_for_client', { p_project_id: projectId }),
        getOrganizationEntitlements(data.organization_id),
        supabase.from('organization_members').select('role')
          .eq('organization_id', data.organization_id).eq('user_id', user.id).maybeSingle(),
        supabase.rpc('get_ai_client_settings', { p_organization_id: data.organization_id }),
      ]);
      if (estimatesResult.error) throw estimatesResult.error;
      const estimatesData = Array.isArray(estimatesResult.data) ? estimatesResult.data : [];
      setEstimates([...estimatesData].sort((left: any, right: any) =>
        String(left.scenario_type || '').localeCompare(String(right.scenario_type || ''))));
      setCanCreateJob(hasEntitlement(access.entitlements, 'job_management'));
      setCanDuplicateQuote(!membership.error && ['owner', 'admin'].includes(membership.data?.role));
      setShowAiModelNames(!aiSettings.error && aiSettings.data?.show_model_names === true);
      const { data: refinement } = await supabase.from('project_refinements').select('version')
        .eq('project_id', projectId).maybeSingle();
      setRefinementVersion(refinement?.version);
    } catch (err) {
      console.error('Error loading project:', err);
      router.push('/dashboard');
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status: string | null | undefined) => {
    switch (status) {
      case 'draft':
        return <Badge variant="outline" className="bg-gray-100 text-gray-900">Brouillon</Badge>;
      case 'processing':
      case 'in_progress':
        return <Badge variant="outline" className="bg-blue-100 text-blue-700">En cours</Badge>;
      case 'active':
        return <Badge variant="outline" className="bg-cyan-100 text-cyan-800">Actif</Badge>;
      case 'completed':
        return <Badge variant="outline" className="bg-green-100 text-green-700">Terminé</Badge>;
      case 'archived':
        return <Badge variant="outline" className="bg-slate-100 text-slate-700">Archivé</Badge>;
      default:
        return <Badge variant="outline" className="bg-gray-100 text-gray-700">Statut à préciser</Badge>;
    }
  };

  const handleEditProject = () => {
    if (project) {
      setEditTitle(project.title);
      setEditDescription(project.description);
      setShowEditDialog(true);
    }
  };

  const handleSaveProject = async () => {
    if (!project || !editTitle.trim() || !editDescription.trim()) return;

    setIsSaving(true);
    try {
      const { error } = await supabase
        .from('projects')
        .update({
          title: editTitle.trim(),
          description: editDescription.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', project.id);

      if (error) throw error;

      setProject({
        ...project,
        title: editTitle.trim(),
        description: editDescription.trim(),
      });
      setShowEditDialog(false);
    } catch (err) {
      console.error('Error updating project:', err);
      toast.error('Erreur lors de la mise à jour du projet');
    } finally {
      setIsSaving(false);
    }
  };

  const expandedIds = expandedEstimates ?? new Set(
    estimates.filter((estimate) => ['eco', 'standard'].includes(estimate.scenario_type)).map((estimate) => estimate.id),
  );
  const commercialEstimates = estimates.filter((estimate) => estimate.estimate_kind !== 'preliminary');
  const visibleEstimates = activeTab === 'devis' ? commercialEstimates : estimates;
  const allExpanded = visibleEstimates.length > 0 && visibleEstimates.every((estimate) => expandedIds.has(estimate.id));

  const toggleEstimate = (id: string) => {
    const next = new Set(expandedIds);
    if (!next.delete(id)) next.add(id);
    setExpandedEstimates(next);
  };

  const getScenarioLabel = (type: string) => {
    switch (type) {
      case 'eco': return 'Scénario Économique';
      case 'standard': return 'Scénario Standard';
      case 'premium': return 'Scénario Premium';
      default: return type;
    }
  };

  const getScenarioColor = (type: string) => {
    switch (type) {
      case 'eco': return 'bg-green-100 text-green-800 border-green-300';
      case 'standard': return 'bg-blue-100 text-blue-800 border-blue-300';
      case 'premium': return 'bg-purple-100 text-purple-800 border-purple-300';
      default: return 'bg-gray-100 text-gray-800 border-gray-300';
    }
  };

  const handleDeleteProject = async () => {
    if (!project) return;
    if (estimates.some((estimate) => estimate.quote_status === 'accepted')) {
      toast.error('Ce projet contient un devis accepté : son historique ne peut pas être supprimé.');
      return;
    }

    setIsDeleting(true);
    try {
      const { error: estimatesError } = await supabase
        .from('estimates')
        .delete()
        .eq('project_id', project.id);

      if (estimatesError) throw estimatesError;

      const { error: projectError } = await supabase
        .from('projects')
        .delete()
        .eq('id', project.id);

      if (projectError) throw projectError;

      router.push('/dashboard');
    } catch (err) {
      console.error('Error deleting project:', err);
      toast.error('Erreur lors de la suppression du projet');
      setIsDeleting(false);
    }
  };

  const handleDeleteEstimate = async () => {
    if (!estimateToDelete) return;

    setIsDeletingEstimate(true);
    try {
      const { error } = await supabase
        .from('estimates')
        .delete()
        .eq('id', estimateToDelete);

      if (error) throw error;

      setEstimates(estimates.filter(e => e.id !== estimateToDelete));
      setShowDeleteEstimateDialog(false);
      setEstimateToDelete(null);
    } catch (err) {
      console.error('Error deleting estimate:', err);
      toast.error('Erreur lors de la suppression du scénario');
    } finally {
      setIsDeletingEstimate(false);
    }
  };

  const confirmDeleteEstimate = (estimateId: string) => {
    if (estimates.some((estimate) => estimate.id === estimateId && estimate.quote_status === 'accepted')) {
      toast.error('Un devis accepté est figé et ne peut pas être supprimé.');
      return;
    }
    setEstimateToDelete(estimateId);
    setShowDeleteEstimateDialog(true);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-brand-dark flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-brand-green" />
      </div>
    );
  }

  if (!project) {
    return null;
  }

  return (
    <div className="min-h-screen bg-brand-dark">
      <header className="bg-brand-darkCard border-b border-gray-800 sticky top-0 z-10 shadow-lg">
        <div className="container mx-auto px-3 sm:px-4 py-3 sm:py-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <Button asChild variant="ghost" size="icon" className="h-11 w-11 flex-shrink-0 text-gray-300 hover:text-white hover:bg-brand-darkLight">
              <Link href="/dashboard" aria-label="Retour au tableau de bord">
                <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
              </Link>
            </Button>
            <div className="flex items-center gap-1 sm:gap-2 min-w-0">
              <div className="p-1.5 rounded-lg bg-brand-green">
                <FileText className="h-5 w-5 sm:h-6 sm:w-6 text-white flex-shrink-0" />
              </div>
              <span className="text-lg sm:text-2xl font-bold text-white truncate">Devisia</span>
            </div>
          </div>
          <UserMenu />
        </div>
      </header>

      <main className="container mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-8">
        <div className="mb-6 rounded-2xl bg-brand-darkCard/60 p-4 ring-1 ring-white/5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {getStatusBadge(project.status)}
                {project.work_type && <span className="text-xs font-medium text-gray-400">{project.work_type}</span>}
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{project.title}</h1>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button type="button" variant="ghost" onClick={() => setActiveTab('photos')} aria-label="Photos du chantier" aria-pressed={activeTab === 'photos'} className={`min-h-[44px] min-w-[44px] px-3 text-gray-300 hover:bg-brand-darkLight hover:text-white ${activeTab === 'photos' ? 'bg-brand-darkLight text-white' : ''}`}><Camera className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">Photos</span></Button>
              <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Actions du chantier" className="min-h-[44px] min-w-[44px] shrink-0 text-gray-300 hover:bg-brand-darkLight hover:text-white"><MoreHorizontal className="h-5 w-5" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={handleEditProject}><Pencil className="mr-2 h-4 w-4" />Modifier le chantier</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-red-500 focus:text-red-400" onClick={() => setShowDeleteDialog(true)} disabled={estimates.some((estimate) => estimate.quote_status === 'accepted')}><Trash2 className="mr-2 h-4 w-4" />Supprimer le chantier</DropdownMenuItem>
              </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <p className="mt-3 text-sm text-gray-400">
            Créé le {new Date(project.created_at).toLocaleDateString('fr-FR', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
          {estimates.some((estimate) => estimate.quote_status === 'accepted') && <p className="mt-3 text-xs text-amber-300">Ce chantier est conservé car il contient un devis accepté.</p>}
        </div>

        <div className="space-y-4 sm:space-y-6">
          <div className="space-y-4 sm:space-y-6">
            {plansIntent && !plansEnabled && <p role="status" className="rounded-lg border border-slate-700 p-3 text-sm text-slate-300">
              {plansAvailable && !plansAccess ? 'Vérification de l’accès aux plans…' : 'Accès aux plans indisponible pour ce dossier. Le reste du chantier reste consultable.'}
            </p>}
            <Tabs value={activeTab} onValueChange={(value) => {
              setActiveTab(value);
              if (value === 'devis') {
                const targetId = commercialEstimates.some((estimate) => estimate.id === focusedQuoteId)
                  ? focusedQuoteId
                  : commercialEstimates[0]?.id;
                if (targetId) setExpandedEstimates(new Set([targetId]));
              }
            }} className="w-full">
              <TabsList className={cn("grid h-auto w-full rounded-xl bg-brand-darkCard p-1 ring-1 ring-white/5", plansEnabled ? "grid-cols-5" : "grid-cols-4")}>
                <TabsTrigger value="infos" className="min-h-[44px] gap-2 rounded-lg text-xs data-[state=active]:bg-brand-green data-[state=active]:text-slate-950 sm:text-sm">
                  <FileText className="hidden h-4 w-4 mr-2 sm:inline" />
                  Description
                </TabsTrigger>
                <TabsTrigger value="cadrage" className="min-h-[44px] gap-2 rounded-lg text-xs data-[state=active]:bg-brand-green data-[state=active]:text-slate-950 sm:text-sm">
                  <ClipboardList className="hidden h-4 w-4 mr-2 sm:inline" />Affinage
                </TabsTrigger>
                <TabsTrigger value="chiffrage" className="min-h-[44px] gap-2 rounded-lg text-xs data-[state=active]:bg-brand-green data-[state=active]:text-slate-950 sm:text-sm">
                  <Sparkles className="hidden h-4 w-4 mr-2 sm:inline" />
                  Chiffrage
                </TabsTrigger>
                <TabsTrigger value="devis" className="min-h-[44px] gap-2 rounded-lg text-xs data-[state=active]:bg-brand-green data-[state=active]:text-slate-950 sm:text-sm">
                  <FileText className="hidden h-4 w-4 mr-2 sm:inline" />
                  Devis
                </TabsTrigger>
                {plansEnabled && <TabsTrigger value="plans" className="min-h-[44px] gap-2 rounded-lg text-xs data-[state=active]:bg-brand-green data-[state=active]:text-slate-950 sm:text-sm">
                  <Ruler className="hidden h-4 w-4 mr-2 sm:inline" />
                  Plans
                </TabsTrigger>}
              </TabsList>

              <TabsContent value="cadrage" className="mt-4">
                <ProjectRefinement projectId={projectId} organizationId={project.organization_id} deferInitialAnalysis={intent === 'cadrage'} planKnowledgeEnabled={plansEnabled && plansCapability?.refinement === true} onEstimateCreated={() => {
                  if (user) void loadProject();
                  setActiveTab('chiffrage');
                }} onStateChanged={onRefinementChanged} />
              </TabsContent>

              {process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_ERP_STUDY_ENABLED === 'true' &&
                user && project.id === projectId && project.organization_id && <ProjectErp
                  key={['erp', user.id, projectId, project.organization_id].join('/')}
                  projectId={projectId} organizationId={project.organization_id} userId={user.id} visible={activeTab === 'infos'} />}
              <TabsContent value="infos" className="space-y-4">
                <Card className="border-0 bg-brand-darkCard/70 shadow-sm ring-1 ring-white/5">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-lg text-white">Description des travaux</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="whitespace-pre-wrap text-sm leading-6 text-gray-300 sm:text-base">{project.description}</p>
                  </CardContent>
                </Card>

                {project.client_name && (
                  <Card className="border-0 bg-brand-darkCard/70 shadow-sm ring-1 ring-white/5">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-lg text-white">Client et chantier</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {project.client_name && (
                        <div>
                          <span className="font-medium text-gray-300">Client :</span>{' '}
                          <span className="text-gray-400">{project.client_name}</span>
                        </div>
                      )}
                      {project.client_address && (
                        <div>
                          <span className="font-medium text-gray-300">Adresse :</span>{' '}
                          <span className="text-gray-400 whitespace-pre-wrap">{project.client_address}</span>
                        </div>
                      )}
                      {project.work_type && (
                        <div>
                          <span className="font-medium text-gray-300">Type de travaux :</span>{' '}
                          <span className="text-gray-400">{project.work_type}</span>
                        </div>
                      )}
                      {project.notes && (
                        <div>
                          <span className="font-medium text-gray-300">Notes :</span>{' '}
                          <span className="text-gray-400 whitespace-pre-wrap">{project.notes}</span>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}

                {estimates.length === 0 && (
                  <Card className="bg-brand-green/10 border-brand-green/30">
                    <CardContent className="py-8 text-center">
                      <Sparkles className="h-12 w-12 mx-auto mb-4 text-brand-green" />
                      <h3 className="font-semibold mb-2 text-white">Aucun chiffrage pour ce projet</h3>
                      <p className="text-sm text-gray-300 mb-4">
                        Précisez les travaux puis demandez une estimation lorsque vous serez prêt.
                      </p>
                        <Button onClick={() => setActiveTab('cadrage')} className="bg-brand-green hover:bg-green-600 text-white">
                          <Sparkles className="h-4 w-4 mr-2" />
                          Affiner ce chantier
                        </Button>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              {(activeTab === 'chiffrage' || activeTab === 'devis') && <div role="tabpanel" aria-label={activeTab === 'devis' ? 'Devis commercial' : 'Chiffrage interne'} className="space-y-4 pt-4">

            {activeTab === 'chiffrage' && process.env.NODE_ENV !== 'production' &&
              process.env.NEXT_PUBLIC_TCE_STUDY_ENABLED === 'true' && plansCapability?.volumeView === true &&
              user && project.id === projectId && project.organization_id && <ProjectTce
                key={['tce', user.id, projectId, project.organization_id].join('/')}
                projectId={projectId} organizationId={project.organization_id} />}
            {activeTab === 'chiffrage' && process.env.NODE_ENV !== 'production' &&
              process.env.NEXT_PUBLIC_SUPPLIER_STUDY_ENABLED === 'true' &&
              user && project.id === projectId && project.organization_id && <ProjectSuppliers
                key={['supplier', user.id, projectId, project.organization_id].join('/')}
                projectId={projectId} organizationId={project.organization_id} />}
            {activeTab === 'chiffrage' && process.env.NODE_ENV !== 'production' &&
              process.env.NEXT_PUBLIC_LIBRARY_STUDY_ENABLED === 'true' &&
              user && project.id === projectId && project.organization_id && <ProjectLibrary
                key={['library', user.id, projectId, project.organization_id].join('/')}
                projectId={projectId} organizationId={project.organization_id} />}
            {visibleEstimates.length === 0 ? (
              <Card className="bg-brand-darkCard border-gray-800">
                <CardHeader>
                  <CardTitle className="text-white">{activeTab === 'devis' ? 'Devis commercial' : 'Chiffrages'}</CardTitle>
                  <CardDescription className="text-gray-400">{activeTab === 'devis' ? 'Aucun devis commercial disponible' : 'Aucun chiffrage disponible'}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="text-center py-8">
                    <p className="text-gray-400 mb-4">{activeTab === 'devis' ? 'Finalisez un chiffrage pour préparer sa présentation client.' : 'Les réponses du dossier servent à préparer votre premier chiffrage.'}</p>
                    <Button onClick={() => setActiveTab(activeTab === 'devis' ? 'chiffrage' : 'cadrage')} variant="outline" className="border-cyan-600 text-cyan-200">{activeTab === 'devis' ? 'Ouvrir le chiffrage' : 'Préciser le chantier'}</Button>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-semibold text-white">{activeTab === 'devis' ? 'Devis commercial' : 'Chiffrage interne'}</h2>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setExpandedEstimates(allExpanded ? new Set() : new Set(visibleEstimates.map((estimate) => estimate.id)));
                    }}
                    className="min-h-[44px] text-xs border-gray-700 text-gray-300 hover:bg-brand-darkCard"
                  >
                    {allExpanded ? 'Tout replier' : 'Tout déplier'}
                  </Button>
                </div>
                {visibleEstimates.map((estimate) => {
                  const isExpanded = expandedIds.has(estimate.id);
                  return (
                    <div key={estimate.id} id={`devis-${estimate.id}`} className="scroll-mt-24 border border-gray-800 bg-brand-darkCard rounded-lg overflow-hidden">
                      <div className="flex items-center gap-1 pr-2">
                        <button type="button" onClick={() => toggleEstimate(estimate.id)}
                          aria-expanded={isExpanded} aria-controls={`estimate-panel-${estimate.id}`}
                          className="min-w-0 flex-1 px-3 sm:px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-brand-darkLight transition-colors">
                          <span className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
                            <span className={`px-3 py-1 rounded-full border ${getScenarioColor(estimate.scenario_type)}`}>{getScenarioLabel(estimate.scenario_type)}</span>
                            <span className="font-bold text-base sm:text-lg text-white break-words">{(estimate.estimate_kind === 'preliminary' ? estimate.total_ht : estimateTtcAfterDiscount(estimate)).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })} {estimate.estimate_kind === 'preliminary' && <span className="text-xs text-amber-300">HT · préliminaire</span>}</span>
                            {estimate.quote_title && <span className="min-w-0 break-words text-sm text-white">{estimate.quote_title}</span>}
                            {showAiModelNames && estimate.model_used && <span className="text-xs text-gray-500 hidden sm:inline">• {estimate.model_used}</span>}
                          </span>
                          {isExpanded ? <ChevronUp className="h-5 w-5 shrink-0 text-gray-400" /> : <ChevronDown className="h-5 w-5 shrink-0 text-gray-400" />}
                        </button>
                        {estimate.quote_status !== 'accepted' && <Button type="button" variant="ghost" size="icon" aria-label="Supprimer ce devis"
                          onClick={() => confirmDeleteEstimate(estimate.id)} className="h-[44px] w-[44px] min-h-[44px] min-w-[44px] text-red-400 hover:text-red-300 hover:bg-red-500/10">
                          <Trash2 className="h-4 w-4" />
                        </Button>}
                      </div>

                      {isExpanded && (
                        <div id={`estimate-panel-${estimate.id}`} className="border-t border-gray-800">
                          {estimate.estimate_kind === 'preliminary' ? <PreliminaryEstimateCard estimate={estimate} currentVersion={refinementVersion} projectDescription={project.description} onFinalized={() => user && loadProject()} /> : <EstimateTable
                            estimate={{
                              id: estimate.id,
                              revision: estimate.revision,
                              scenario_type: estimate.scenario_type,
                              estimate_number: estimate.estimate_number,
                              quote_title: estimate.quote_title,
                              client_name: estimate.client_name,
                              estimate_date: estimate.estimate_date,
                              validity_days: estimate.validity_days,
                              payment_terms: estimate.payment_terms,
                              execution_delay: estimate.execution_delay,
                              deposit_required: estimate.deposit_required,
                              special_conditions: estimate.special_conditions,
                              categories: estimate.categories || [],
                              total_ht: estimate.total_ht ?? 0,
                              total_tva: estimate.total_tva ?? 0,
                              total_ttc: estimate.total_ttc ?? estimate.total_amount ?? 0,
                              discount_amount: estimate.discount_amount,
                              discount_percent: estimate.discount_percent,
                              model_used: estimate.model_used,
                              scenario_justification: estimate.scenario_justification,
                              quote_status: estimate.quote_status,
                            }}
                            projectTitle={project.title}
                            projectId={project.id}
                            projectClientName={project.client_name}
                            canDuplicateQuote={canDuplicateQuote}
                            projectDescription={project.description}
                            onRegenerate={() => user && loadProject()}
                            canCreateJob={canCreateJob}
                            showAiModelName={showAiModelNames}
                            initialView={activeTab === 'devis' ? 'client' : 'detailed'}
                          />}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
              </div>}

              <TabsContent value="photos">
                <ProjectRoomsPhotos projectId={projectId} />
              </TabsContent>
              {plansEnabled && <TabsContent value="plans">
                {process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_BIM_STUDY_ENABLED === 'true'
                  && plansCapability?.volumeView === true && user && project.id === projectId && project.organization_id && (
                  <ProjectBim key={['bim', user.id, projectId, project.organization_id].join('/')}
                    projectId={projectId} organizationId={project.organization_id} />
                )}
                {process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_VISION_SIMULATION_ENABLED === 'true'
                  && user && project.id === projectId && project.organization_id && (
                  <ProjectVision key={[user.id, projectId, project.organization_id].join('/')}
                    projectId={projectId} organizationId={project.organization_id} />
                )}
                <PlansMetresWorkspace key={projectId} projectId={projectId} intent={plansIntent} liveCapability={plansCapability ?? undefined} />
              </TabsContent>}
            </Tabs>
          </div>

        </div>
      </main>

      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <DialogContent className="sm:max-w-[600px] bg-brand-darkCard border-gray-800">
          <DialogHeader>
            <DialogTitle className="text-white">Modifier le Projet</DialogTitle>
            <DialogDescription className="text-gray-400">
              Mettez à jour les informations de votre projet
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="title" className="text-gray-300">Titre du projet</Label>
              <Input
                id="title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Ex: Rénovation salle de bain"
                className="bg-brand-darkLight border-gray-700 text-white placeholder:text-gray-500"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description" className="text-gray-300">Description</Label>
              <Textarea
                id="description"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                placeholder="Décrivez votre projet en détail..."
                rows={8}
                className="bg-brand-darkLight border-gray-700 text-white placeholder:text-gray-500"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setShowEditDialog(false)}
              disabled={isSaving}
              className="border-gray-700 text-gray-300 hover:bg-brand-darkLight"
            >
              Annuler
            </Button>
            <Button
              onClick={handleSaveProject}
              disabled={isSaving || !editTitle.trim() || !editDescription.trim()}
              className="bg-brand-green hover:bg-green-600 text-white"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Enregistrement...
                </>
              ) : (
                'Enregistrer'
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent className="bg-brand-darkCard border-gray-800">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-white">Êtes-vous sûr?</AlertDialogTitle>
            <AlertDialogDescription className="text-gray-400">
              Cette action est irréversible. Le projet et tous ses devis seront définitivement supprimés.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting} className="border-gray-700 text-gray-300 hover:bg-brand-darkLight">Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteProject}
              disabled={isDeleting}
              className="bg-red-600 hover:bg-red-700"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Suppression...
                </>
              ) : (
                'Supprimer'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showDeleteEstimateDialog} onOpenChange={setShowDeleteEstimateDialog}>
        <AlertDialogContent className="bg-brand-darkCard border-gray-800">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-white">Supprimer ce scénario?</AlertDialogTitle>
            <AlertDialogDescription className="text-gray-400">
              Cette action est irréversible. Ce devis sera définitivement supprimé.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingEstimate} className="border-gray-700 text-gray-300 hover:bg-brand-darkLight">Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteEstimate}
              disabled={isDeletingEstimate}
              className="bg-red-600 hover:bg-red-700"
            >
              {isDeletingEstimate ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Suppression...
                </>
              ) : (
                'Supprimer'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
