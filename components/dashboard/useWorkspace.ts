'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { checkProjectLimit, type ProjectLimitInfo } from '@/lib/subscription-helper';
import {
  organizationFilter, pageRows, parseWorkspace, workspaceLink, type ActionKey, type ProjectSummary, type QuoteSummary, type Workspace,
} from '@/lib/workspace';

interface Overview {
  userId: string;
  scope: Workspace;
  projects: ProjectSummary[];
  quotes: QuoteSummary[];
  admin: string | null;
  plan: ProjectLimitInfo | null;
}

async function readScope(organization: string | null, signal: AbortSignal) {
  const { data, error } = await supabase.rpc('workspace_context', { p_organization_id: organization }).abortSignal(signal);
  if (error) throw error;
  return parseWorkspace(data, organization);
}

export async function resolveWorkspace(signal: AbortSignal) {
  const requested = organizationFilter(new URLSearchParams(location.search));
  const scope = await readScope(requested ?? null, signal);
  const org = scope.organization_id;
  return { org, name: scope.organizations.find(item => item.id === org)?.name, enabled: scope.enabled };
}

export function useCreationScope(userId: string | undefined) {
  const [scope, setScope] = useState<{ actor: string; org: string; name?: string; quote: boolean } | null>();
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const quote = new URLSearchParams(location.search).get('mode') === 'devis';
    void resolveWorkspace(controller.signal).then(({ org, name }) => {
      if (!controller.signal.aborted) setScope({ actor: userId, org, name, quote });
    }).catch(() => { if (!controller.signal.aborted) setScope(null); });
    return () => controller.abort();
  }, [userId]);
  return scope && scope.actor !== userId ? undefined : scope;
}

async function loadOverview(userId: string, organization: string | null, signal: AbortSignal): Promise<Overview> {
  const scope = await readScope(organization, signal);
  const org = scope.organization_id;
  const [projects, quotes, { data: role, error: roleError }, plan] = await Promise.all([
    pageRows<ProjectSummary>((lo, hi) => supabase.from('projects')
      .select('id,title,status,created_at,updated_at,client_name')
      .eq('user_id', userId).eq('organization_id', org)
      .order('updated_at', { ascending: false, nullsFirst: false }).order('id')
      .range(lo, hi).abortSignal(signal)),
    pageRows<QuoteSummary>((lo, hi) => supabase.from('estimates')
      .select('id,project_id,quote_status,quote_title,estimate_number,client_name,created_at,total_ttc,discount_amount')
      .eq('user_id', userId).eq('organization_id', org).eq('estimate_kind', 'quote')
      .order('created_at', { ascending: false }).order('id')
      .range(lo, hi).abortSignal(signal)),
    supabase.from('admin_users').select('role').eq('user_id', userId).abortSignal(signal).maybeSingle(),
    checkProjectLimit(userId, true).catch(() => null),
  ]);
  return { userId, scope, projects, quotes, admin: roleError ? null : role?.role ?? null, plan };
}

export function useWorkspace(userId: string) {
  const [requested, selectOrganization] = useState<string | null | undefined>(() => {
    if (typeof location === 'undefined') return null;
    try { return organizationFilter(new URLSearchParams(location.search)) ?? null; }
    catch { return undefined; }
  });
  const setRequested = useCallback((org: string | null) => {
    history.replaceState(null, '', workspaceLink('/dashboard', org ?? undefined));
    selectOrganization(org);
  }, []);
  const [version, setVersion] = useState(0);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const pending = useRef(false);
  const epoch = useRef(0);
  const refresh = useCallback(() => setVersion(v => v + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    ++epoch.current;
    setError(false);
    setSaveError('');
    setData(null);
    if (requested === undefined) { setError(true); return; }
    void loadOverview(userId, requested, controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [userId, requested, version]);

  const view = data?.userId === userId && (!requested || requested === data.scope.organization_id) ? data : null;
  const org = view?.scope.organization_id;
  useEffect(() => {
    if (!org) return;
    let check: AbortController | null = null;
    function recheck() {
      if (!org || document.hidden || pending.current || check) return;
      const controller = new AbortController();
      check = controller;
      const current = epoch.current;
      void readScope(org, controller.signal).then(scope => {
        if (controller.signal.aborted || current !== epoch.current) return;
        setData(previous => previous?.scope.organization_id === org ? { ...previous, scope } : previous);
      }).catch(() => {
        if (!controller.signal.aborted && current === epoch.current) { setData(null); setError(true); }
      }).finally(() => { check = null; });
    }
    const timer = window.setInterval(recheck, 60_000);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      check?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [org]);

  async function save(change: { project: string; pinned: boolean } | { actions: ActionKey[] }) {
    if (pending.current || !org) return false;
    pending.current = true;
    const current = ++epoch.current;
    setSaving(true);
    setSaveError('');
    try {
      const { data: result, error: writeError } = await supabase.rpc('save_workspace', {
        p_organization_id: org,
        p_project_id: 'project' in change ? change.project : null,
        p_pinned: 'pinned' in change ? change.pinned : null,
        p_shortcuts: 'actions' in change ? change.actions : null,
      });
      if (current !== epoch.current) return false;
      if (writeError) throw writeError;
      const scope = parseWorkspace(result, org);
      setData(previous => previous?.scope.organization_id === org ? { ...previous, scope } : previous);
      return true;
    } catch {
      if (current === epoch.current) setSaveError('Enregistrement non confirmé. Actualisez pour vérifier vos droits et vos choix.');
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return { view, error, refresh, setRequested, requested, save, saveError, saving };
}
