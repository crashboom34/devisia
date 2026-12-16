/**
 * Compatibilité interne uniquement.
 *
 * L'ancien composant changeait réellement user_subscriptions. Tout import
 * résiduel reçoit désormais le même aperçu en lecture seule que la Super
 * Administration, sans RPC de changement d'offre.
 */
export { default } from './AdminPlanPreview';
