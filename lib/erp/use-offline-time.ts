'use client';

import { useEffect, useRef, useState } from 'react';
import { TICKET_MS, resumeTime, timeTicket, type ErpSite, type OfflineTime, type TimeTicket } from './workspace';

interface Slip {
  ticket: TimeTicket;
  draft: OfflineTime | null;
  phase: 'offline' | 'checking' | 'ready';
}

/** Only an already opened study may prepare one entry. No worker, browser storage or automatic POST. */
export function useOfflineTime(
  scope: ErpSite | null, enabled: boolean, refresh: () => Promise<ErpSite | null | undefined>,
) {
  const [slip, setSlip] = useState<Slip | null>(null);
  const [expired, setExpired] = useState(false);
  // A later poll can withdraw access while confirmation is on screen.
  // Discard the entry now so a second outage cannot bring it back.
  if (slip?.phase === 'ready' && !scope?.controls.time) setSlip(null);
  const epoch = useRef(0);
  useEffect(() => () => { epoch.current++; }, []);

  useEffect(() => {
    const offline = () => {
      epoch.current++;
      const ticket = enabled ? timeTicket(scope, Date.now()) : null;
      setExpired(false);
      setSlip(previous => previous
        ? { ...previous, phase: 'offline' }
        : ticket && { ticket, draft: null, phase: 'offline' });
      void refresh(); // Drop the cost view. The service refuses to contact an offline backend.
    };
    const online = async () => {
      const reading = ++epoch.current;
      setSlip(previous => previous && { ...previous, phase: 'checking' });
      const confirmed = await refresh();
      if (reading !== epoch.current || !navigator.onLine) return;
      setSlip(previous => {
        if (!previous?.draft || !confirmed?.canSave || !confirmed.controls.time) return null;
        return { ...previous, phase: 'ready' };
      });
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, [scope, enabled, refresh]);

  const since = slip?.ticket.openedAt;
  useEffect(() => {
    if (since === undefined) return;
    const expire = () => { setSlip(null); setExpired(true); };
    const check = () => {
      const age = Date.now() - since;
      if (age < 0 || age >= TICKET_MS) expire();
    };
    const timer = window.setTimeout(expire, Math.max(0, TICKET_MS - (Date.now() - since)));
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [since]);

  const hasDraft = !!slip?.draft;
  useEffect(() => {
    if (!hasDraft) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDraft]);

  const keep = (entry: OfflineTime) => {
    if (navigator.onLine) return;
    setSlip(previous => previous?.phase === 'offline' && !previous.draft &&
      previous.ticket.workers.includes(entry.worker) && Number.isInteger(entry.minutes) &&
      entry.minutes >= 1 && entry.minutes <= 240 ? { ...previous, draft: entry } : previous);
  };

  const request = () => slip?.draft && slip.phase === 'ready' && navigator.onLine
    ? resumeTime(slip.ticket, slip.draft, scope, Date.now()) : null;
  return { slip, keep, request, discard: () => setSlip(null), expired, dismiss: () => setExpired(false) };
}
