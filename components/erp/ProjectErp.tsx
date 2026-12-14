'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ClipboardList, RefreshCw, ShieldCheck } from 'lucide-react';
import { usePrivateStudy } from '@/lib/studies/use-private-study';
import { erpServiceFor } from '@/lib/erp/api';
import type { SiteDecision } from '@/lib/erp/calcul';
import { type Panel } from '@/lib/erp/guidance';
import { useOfflineTime } from '@/lib/erp/use-offline-time';
import { prepareEvent, type ErpRequest, type ErpSite } from '@/lib/erp/workspace';
import { Journal, Overview } from './Overview';
import { OfflinePanel, Team } from './Team';
import Deposit from './Deposit';
import Review from './Review';
import css from './ProjectErp.module.css';

export interface Controls {
  site: ErpSite;
  commit: (decision: SiteDecision) => void;
}

const sections: [Panel, string][] = [
  ['overview', 'Bilan'], ['team', 'Équipe'], ['stock', 'Dépôt'], ['review', 'Clôture'], ['journal', 'Journal'],
];

interface Props { projectId: string; organizationId: string; userId: string; visible: boolean }

export default function ProjectErp({ projectId, organizationId, userId, visible }: Props) {
  const service = useMemo(() => erpServiceFor(userId), [userId]);
  const study = usePrivateStudy(projectId, organizationId, service);
  const { scope: site, busy, pending, expanded } = study;
  const [panel, show] = useState<Panel>('overview');
  const [issue, setIssue] = useState('');
  const offline = useOfflineTime(site, visible && expanded && !busy && !pending, study.refresh);
  const navigate = (next: Panel) => { setIssue(''); show(next); };
  const submit = (op: ErpRequest) => {
    setIssue('');
    void study.save(op);
  };
  if (!visible) return null;
  if (offline.slip && (offline.slip.phase !== 'ready' || site?.controls.time)) {
    return <section className={css.root} aria-label="Suivi d’exécution">
      <OfflinePanel slip={offline.slip} keep={offline.keep} discard={offline.discard}
        possible={offline.slip.phase === 'ready' && !!offline.request()} send={() => {
          const operation = offline.request();
          if (!operation || busy || pending) return;
          offline.discard();
          navigate('team');
          if (!expanded) study.toggle();
          submit(operation);
        }} />
    </section>;
  }
  if (!site) return null;
  const { state } = site;
  const commit = ({ action, payload }: SiteDecision) => {
    if (busy || pending) return;
    try {
      submit(prepareEvent(site, action, payload));
    } catch { setIssue('Action indisponible. Vérifiez le dossier, les quantités et vos droits.'); }
  };

  return <section className={css.root} aria-label="Suivi d’exécution" aria-busy={busy}>
    <button className={css.opener} type="button" aria-expanded={expanded} disabled={busy || !!pending} onClick={study.toggle}>
      <ClipboardList size={23} />
      <span><strong>Suivi d’exécution</strong>
        <small>Étude locale · {state.closed ? 'Chantier clôturé' : '2 tâches terminées sur 3 · Appareillages'}</small>
      </span>
      <ChevronDown size={18} />
    </button>
    {offline.expired && <div role="status" className={css.notice}>
      Le délai de pointage hors connexion a expiré. Vérifiez le journal avant de saisir à nouveau.
      <button type="button" onClick={offline.dismiss}>Fermer</button>
    </div>}
    {expanded && <div className={css.body}>
      <div className={css.heading}>
        <div><small>DEV-TCE-001 · v1 acceptée · 14 déc. 2026</small><h3>Suivi du chantier</h3></div>
        <span className={css.tag}><ShieldCheck size={15} />{site.canSave ? 'Données d’exercice' : 'Lecture seule'}</span>
      </div>
      <nav className={css.tabs} aria-label="Suivi du chantier">
        {sections.map(([key, label]) => <button key={key} type="button" aria-pressed={key === panel}
          onClick={() => navigate(key)}>{label}</button>)}
      </nav>
      <div className={css.feedback} role="status" aria-live="polite">
        <span className={issue || pending ? css.warn : css.good}>
          {busy ? 'Vérification en cours…' : issue || study.notice}
        </span>
        {pending && <button type="button" disabled={busy} onClick={() => submit(pending)}>
          <RefreshCw size={16} />Vérifier l’enregistrement
        </button>}
      </div>
      <fieldset className={css.content} disabled={busy || !!pending}>
        {panel === 'overview' && <Overview site={site} go={navigate} />}
        {panel === 'team' && <Team key={site.revision} site={site} commit={commit} />}
        {panel === 'stock' && <Deposit key={site.revision} site={site} commit={commit} />}
        {panel === 'review' && <Review key={site.revision} site={site} commit={commit} />}
        {panel === 'journal' && <Journal site={site} />}
      </fieldset>
      <div className={css.foot}>
        <small>Étude privée · {site.revision} opération{site.revision === 1 ? '' : 's'} · Montants HT</small>
        <button type="button" onClick={() => { setIssue(''); void study.refresh(); }} disabled={busy || !!pending}>
          <RefreshCw size={14} />Actualiser
        </button>
      </div>
    </div>}
  </section>;
}
