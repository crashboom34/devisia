'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export class StudyFailure extends Error {
  constructor(public kind: 'access' | 'stale' | 'refused' | 'unknown') { super(kind); }
}

export interface StudyIdentity {
  projectId: string;
  organizationId: string;
  revision: number;
  canSave: boolean;
}

export interface StudyService<S extends StudyIdentity, D> {
  read: (projectId: string, organizationId: string, signal: AbortSignal) => Promise<S | null>;
  write: (snapshot: S, action: D, signal: AbortSignal) => Promise<S>;
  success: (before: S, after: S) => string;
}

/** The server remains the authority. Never put a study, a draft or an operation in web storage. */
export function usePrivateStudy<S extends StudyIdentity, D>(
  projectId: string, organizationId: string, service: StudyService<S, D>,
) {
  const [scope, setScope] = useState<S | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, keep] = useState<D | null>(null);
  const [notice, explain] = useState('');
  const [expanded, expand] = useState(false);
  const writing = useRef(false);
  const current = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (writing.current) return;
    current.current?.abort();
    const op = new AbortController();
    current.current = op;
    const value = await service.read(projectId, organizationId, op.signal).catch(() => null);
    if (op.signal.aborted) return;
    setScope(previous => previous && value && JSON.stringify(previous) === JSON.stringify(value) ? previous : value);
    if (!value || !value.canSave) {
      keep(null);
      explain('');
      if (!value) expand(false);
    }
    return value;
  }, [projectId, organizationId, service]);

  useEffect(() => {
    void refresh();
    const visible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pageshow', visible);
    const interval = window.setInterval(visible, 45000);
    return () => {
      current.current?.abort();
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', visible);
      window.clearInterval(interval);
    };
  }, [refresh]);

  async function save(draft: D) {
    if (!scope?.canSave || writing.current || scope.projectId !== projectId || scope.organizationId !== organizationId) return;
    writing.current = true;
    setBusy(true);
    current.current?.abort();
    const op = new AbortController();
    current.current = op;
    explain('');
    // Reuse the original request, including its idempotency key, after a lost response.
    const action = pending ?? draft;
    try {
      const confirmed = await service.write(scope, action, op.signal);
      if (op.signal.aborted) return;
      keep(null);
      setScope(confirmed);
      explain(service.success(scope, confirmed));
    } catch (error) {
      if (op.signal.aborted) return;
      if (!(error instanceof StudyFailure) || error.kind === 'unknown') {
        keep(action);
        explain('Réponse interrompue. Vérifiez le même enregistrement avant de continuer.');
      } else {
        const value = error.kind === 'access' ? null :
          await service.read(projectId, organizationId, op.signal).catch(() => null);
        if (op.signal.aborted) return;
        keep(null);
        setScope(value);
        if (!value) expand(false);
        explain(error.kind === 'stale' ? 'Le dossier a changé. Vérifiez la dernière version avant de poursuivre.'
          : 'Enregistrement refusé. Vérifiez les données et les droits du dossier.');
      }
    } finally {
      writing.current = false;
      if (!op.signal.aborted) setBusy(false);
    }
  }

  return {
    scope: scope?.projectId === projectId && scope.organizationId === organizationId ? scope : null,
    expanded, busy, pending, notice, refresh, save,
    toggle: () => {
      if (!expanded) void refresh();
      expand(!expanded);
    },
  };
}
