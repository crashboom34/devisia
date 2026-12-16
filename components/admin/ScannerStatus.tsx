'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock3, RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { parseBlockedPlanScanAlerts, type BlockedPlanScanAlert } from '@/lib/plans-metres/scanner-status';
import { cn } from '@/lib/utils';
import { Chip, surfaceClass } from './CommercialControls';

export type ScannerStatusRow = {
  organization_id: string;
  reachability: 'reachable' | 'stale' | 'offline';
  last_poll_at: string;
  last_job_claimed_at: string | null;
  pending_jobs: number;
  scanning_jobs: number;
  failed_jobs: number;
};

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', dateStyle: 'medium', timeStyle: 'short',
});

function parseTimestamp(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  const daysInMonth = month >= 1 && month <= 12
    ? new Date(Date.UTC(year, month, 0)).getUTCDate()
    : 0;
  if (day < 1 || day > daysInMonth || hour > 23 || minute > 59 || second > 59) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function parseScannerStatus(value: unknown): ScannerStatusRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows: ScannerStatusRow[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>;
    const lastPollAt = parseTimestamp(row.last_poll_at);
    const lastJobClaimedAt = row.last_job_claimed_at === null
      ? null
      : parseTimestamp(row.last_job_claimed_at);
    if (
      typeof row.organization_id !== 'string' || !uuid.test(row.organization_id)
      || !['reachable', 'stale', 'offline'].includes(String(row.reachability))
      || lastPollAt === null
      || !(row.last_job_claimed_at === null || lastJobClaimedAt !== null)
      || (lastJobClaimedAt !== null && lastJobClaimedAt > lastPollAt)
      || ![row.pending_jobs, row.scanning_jobs, row.failed_jobs]
        .every(count => typeof count === 'number' && Number.isSafeInteger(count) && count >= 0)
    ) return null;
    rows.push(row as ScannerStatusRow);
  }
  return rows;
}

const labels = {
  reachable: { label: 'File interrogée', detail: 'Le consommateur a consulté la file il y a moins de 3 minutes.', tone: 'positive' as const },
  stale: { label: 'À vérifier', detail: 'Le dernier passage remonte à plus de 3 minutes.', tone: 'warning' as const },
  offline: { label: 'Sans signal', detail: 'Aucune consultation de la file depuis au moins 10 minutes.', tone: 'warning' as const },
};

export default function ScannerStatus() {
  const [rows, setRows] = useState<ScannerStatusRow[] | null>(null);
  const [blocked, setBlocked] = useState<BlockedPlanScanAlert[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const active = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    const timeout = window.setTimeout(() => request.abort(), 12_000);
    setLoading(true);
    setError(false);
    try {
      const [fleetResult, blockedResult] = await Promise.all([
        supabase.rpc('get_plan_scanner_status').abortSignal(request.signal),
        supabase.rpc('list_blocked_plan_scan_alerts').abortSignal(request.signal),
      ]);
      if (request !== active.current) return;
      const parsedRows = parseScannerStatus(fleetResult.data);
      const parsedBlocked = parseBlockedPlanScanAlerts(blockedResult.data);
      if (fleetResult.error || blockedResult.error || !parsedRows || !parsedBlocked || request.signal.aborted) {
        throw new Error('Invalid scanner status');
      }
      setRows(parsedRows);
      setBlocked(parsedBlocked);
    } catch {
      if (request !== active.current) return;
      // An unreadable heartbeat is unknown, never healthy.
      setRows(null);
      setBlocked(null);
      setError(true);
    } finally {
      clearTimeout(timeout);
      if (active.current === request) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const reload = () => { if (!document.hidden) void refresh(); };
    reload();
    const timer = window.setInterval(reload, 60_000);
    document.addEventListener('visibilitychange', reload);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', reload);
      active.current?.abort();
      active.current = null;
    };
  }, [refresh]);

  return (
    <section className={cn(surfaceClass, 'space-y-4 p-4 sm:p-5')} aria-labelledby="scanner-status-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="scanner-status-title" className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="h-4 w-4 text-cyan-300" aria-hidden="true" />
            Scanner documentaire
          </h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            Dernier contact avec la file. Seul le verdict de chaque fichier confirme son analyse.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => void refresh()}>
          <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} aria-hidden="true" />
          Actualiser
        </Button>
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          État indisponible. Le scanner est considéré comme non vérifié.
        </p>
      )}
      {!error && loading && !rows && <p role="status" className="text-sm text-muted-foreground">Lecture de l’état…</p>}
      {!error && blocked && blocked.length > 0 && (
        <div role="alert" className="rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-red-100">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold">{blocked.length} {blocked.length === 1 ? 'demande bloquée' : 'demandes bloquées'}</p>
              <p className="mt-1 text-xs leading-5 text-red-100/80">
                Intervention manuelle requise. Aucun contrôle ni import n’est relancé automatiquement.
              </p>
            </div>
          </div>
          <ul className="mt-3 space-y-2">
            {blocked.map(alert => (
              <li key={alert.version_id} className="rounded-md border border-red-300/20 bg-background/30 p-2 text-xs">
                <p className="font-medium">
                  Entreprise {alert.organization_id.slice(0, 8)} · version {alert.version_id.slice(0, 8)} · {
                    alert.scan_state === 'expired' ? 'contrôle expiré' : alert.scan_state === 'failed' ? 'contrôle en échec' : 'en attente prolongée'
                  }
                </p>
                <p className="mt-1 text-red-100/75">
                  Bloquée depuis {dateFormat.format(new Date(alert.blocked_since))} · {
                    alert.last_poll_at
                      ? `dernier passage ${dateFormat.format(new Date(alert.last_poll_at))}`
                      : 'aucun passage du scanner enregistré'
                  }
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!error && rows?.length === 0 && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-100">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Aucun passage du scanner n’a encore été enregistré.
        </p>
      )}
      {rows && rows.length > 0 && (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.map(row => {
            const state = labels[row.reachability];
            return (
              <li key={row.organization_id} className="rounded-lg border border-border bg-background/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Entreprise {row.organization_id.slice(0, 8)}</p>
                  <Chip tone={row.failed_jobs ? 'warning' : state.tone}>{state.label}</Chip>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{state.detail}</p>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                  <div><dt className="text-xs text-muted-foreground">En attente</dt><dd className="font-semibold tabular-nums">{row.pending_jobs}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">En cours</dt><dd className="font-semibold tabular-nums">{row.scanning_jobs}</dd></div>
                  <div><dt className="text-xs text-muted-foreground">Échecs</dt><dd className="font-semibold tabular-nums">{row.failed_jobs}</dd></div>
                </dl>
                <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Dernier passage : {dateFormat.format(new Date(row.last_poll_at))}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
