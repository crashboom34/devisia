import { supabase } from './supabase';

/**
 * Subscription Helper Functions
 * These functions abstract AI model details from the frontend
 */

export interface SubscriptionInfo {
  tier_name: string;
  tier_level: number;
  max_projects_per_month: number;
  max_estimates_per_project: number;
  priority_support: boolean;
  ai_capability_level: string;
}

export interface ProjectLimitInfo {
  limit: number;
  used: number;
  remaining: number;
  has_reached_limit: boolean;
  tier_name: string;
}

function isProjectLimit(data: unknown): data is ProjectLimitInfo {
  if (!data || typeof data !== 'object' || 'error' in data) return false;
  const { limit, used, remaining, has_reached_limit: reached, tier_name: tier } = data as ProjectLimitInfo;
  if (![limit, used, remaining].every(Number.isSafeInteger) || limit < -1 || used < 0 ||
      typeof reached !== 'boolean' || typeof tier !== 'string' || !tier.trim()) return false;
  return limit === -1
    ? !reached && remaining === -1
    : remaining === Math.max(0, limit - used) && reached === (used >= limit);
}

/**
 * Get user's current subscription information
 * Returns generic capability info WITHOUT exposing AI model details
 */
export async function getUserSubscriptionInfo(userId: string): Promise<SubscriptionInfo | null> {
  try {
    const { data, error } = await supabase
      .from('user_subscriptions')
      .select(`
        *,
        subscription_tiers:tier_id (
          name,
          display_name,
          tier_level,
          max_projects_per_month,
          max_estimates_per_project,
          priority_support
        )
      `)
      .eq('user_id', userId)
      .eq('status', 'active')
      .single();

    if (error || !data) {
      // Return free tier defaults
      return {
        tier_name: 'Free',
        tier_level: 0,
        max_projects_per_month: 5,
        max_estimates_per_project: 3,
        priority_support: false,
        ai_capability_level: 'Standard AI Intelligence',
      };
    }

    const tier = data.subscription_tiers as any;

    return {
      tier_name: tier.display_name,
      tier_level: tier.tier_level,
      max_projects_per_month: tier.max_projects_per_month,
      max_estimates_per_project: tier.max_estimates_per_project,
      priority_support: tier.priority_support,
      ai_capability_level: getAICapabilityLabel(tier.tier_level),
    };
  } catch (error) {
    console.error('Error fetching subscription info:', error);
    return null;
  }
}

/**
 * Check if user is an admin
 */
export async function isUserAdmin(userId: string): Promise<boolean> {
  try {
    const { data: adminData } = await supabase
      .from('admin_users')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    return !!adminData;
  } catch (error) {
    console.error('Error checking admin status:', error);
    return false;
  }
}

/**
 * Check if user has reached their project limit
 * Uses database function for secure calculation
 * Admins see their simulated plan limits OR unlimited if no plan simulation
 */
export async function checkProjectLimit(userId: string): Promise<ProjectLimitInfo> {
  const { data, error } = await supabase.rpc('check_project_limit', { p_user_id: userId });
  if (error || !isProjectLimit(data)) throw new Error('Limites indisponibles');
  return data;
}

/**
 * Convert tier level to user-friendly AI capability label
 * This is what users see instead of specific model names
 */
export function getAICapabilityLabel(tierLevel: number): string {
  switch (tierLevel) {
    case 1:
      return 'IA du plan Starter';
    case 2:
      return 'IA du plan Business';
    case 3:
      return 'IA du plan Pro';
    default:
      return 'AI-Powered';
  }
}

/**
 * Get AI capability description for marketing
 */
export function getAICapabilityDescription(tierLevel: number): string {
  switch (tierLevel) {
    case 1:
      return 'Génération de devis avec le modèle du plan Starter';
    case 2:
      return 'Génération de devis avec le modèle du plan Business';
    case 3:
      return 'Génération de devis avec le modèle du plan Pro';
    default:
      return 'AI-powered construction estimates';
  }
}

/**
 * Check if user can create a new project
 * Returns both permission and helpful message
 * Respects simulated plan limits for admins
 */
export async function canCreateProject(userId: string): Promise<{
  allowed: boolean;
  message?: string;
  upgrade_url?: string;
  isAdmin?: boolean;
}> {
  const limitInfo = await checkProjectLimit(userId).catch(() => null);
  if (!limitInfo) {
    return { allowed: false, message: 'Impossible de vérifier le plafond de chantiers. Réessayez dans un instant.' };
  }
  const isAdmin = await isUserAdmin(userId);

  if (limitInfo.has_reached_limit) {
    return {
      allowed: false,
      message: `Vous avez atteint votre limite de ${limitInfo.limit} chantiers pour cette période (${limitInfo.tier_name}).`,
      upgrade_url: '/pricing/new',
      isAdmin: isAdmin,
    };
  }

  const remainingText = limitInfo.limit === -1
    ? 'Projets illimites'
    : `${limitInfo.remaining} projet${limitInfo.remaining > 1 ? 's' : ''} restant${limitInfo.remaining > 1 ? 's' : ''} ce mois`;

  return {
    allowed: true,
    message: remainingText,
    isAdmin: isAdmin,
  };
}

/**
 * Get upgrade suggestion message based on current tier
 */
export function getUpgradeSuggestion(tierLevel: number): string | null {
  switch (tierLevel) {
    case 0:
    case 1:
      return 'Passez à Business pour augmenter vos limites de projets';
    case 2:
      return 'Passez à Pro pour davantage de projets et le support prioritaire';
    case 3:
      return null; // Already on highest tier
    default:
      return null;
  }
}
