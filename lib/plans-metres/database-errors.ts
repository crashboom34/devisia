/**
 * Classifies the SQL errors raised by the Plans & Métrés RPCs by their real cause.
 *
 * PostgREST answers every SQLSTATE 55000 with HTTP 500, although the candidate SQL uses it for
 * several business refusals. Only the messages below are reclassified; any other 55000 keeps the
 * previous validation refusal and any unknown error stays a safe, generic 500.
 */
export type PlansDatabaseErrorCause =
  | 'forbidden'
  | 'feature_closed'
  | 'duplicate'
  | 'stale_state'
  | 'capacity_reached'
  | 'validation'
  | 'unexpected';

export interface PlansDatabaseErrorClass {
  status: 403 | 409 | 422 | 500;
  cause: PlansDatabaseErrorCause;
  message: string;
}

const FEATURE_CLOSED = /^(Plans and measurements are disabled|Plans purchasing is disabled|Project knowledge disabled)$/;
const STALE_STATE = /^(Proposal is not applicable|Proposal measurements changed and must be regenerated|Obsolete measurement for this proposal)$/;
const CAPACITY_REACHED = /^Project knowledge capacity reached$/;

export function classifyPlansDatabaseError(error: { code?: string; message?: string } | null | undefined): PlansDatabaseErrorClass {
  const code = error?.code ?? '';
  const message = error?.message ?? '';
  if (code === '42501' || code === '28000') return { status: 403, cause: 'forbidden', message: 'Droits insuffisants.' };
  if (code === '23505') return { status: 409, cause: 'duplicate', message: 'Cette opération existe déjà.' };
  if (code === '55000' && FEATURE_CLOSED.test(message)) {
    return { status: 403, cause: 'feature_closed', message: 'Plans et métrés ne sont pas ouverts pour cette entreprise.' };
  }
  if (code === '55000' && STALE_STATE.test(message)) {
    return { status: 409, cause: 'stale_state', message: 'Les métrés ont changé. Rechargez puis régénérez la proposition.' };
  }
  if (code === '55000' && CAPACITY_REACHED.test(message)) {
    return { status: 409, cause: 'capacity_reached', message: 'Le dossier de connaissances du chantier est complet.' };
  }
  if (code === '23514' && message === 'PLAN_STORAGE_QUARANTINE_LIMIT') {
    return { status: 409, cause: 'capacity_reached', message: 'Quarantaine complète. Attendez la fin des analyses puis vérifiez les documents déjà reçus avant de sélectionner uniquement le fichier absent de la quarantaine.' };
  }
  if (code === '23514' || code === '22023' || code === '55000') {
    return { status: 422, cause: 'validation', message: 'La donnée ne respecte pas les règles de validation.' };
  }
  return { status: 500, cause: 'unexpected', message: 'Enregistrement impossible.' };
}
