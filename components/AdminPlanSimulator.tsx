'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Shield, FileText, Users, Crown, Eye, Zap, Loader2, ChevronDown } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getPlanSwitchError, isSuccessfulPlanSwitch } from '@/lib/admin-plan';
import { toast } from 'sonner';

const PLANS = [
  {
    id: 'unlimited',
    tierName: 'pro',
    name: 'Admin Illimite',
    icon: Shield,
    color: 'bg-purple-600',
    description: 'Mode administrateur sans simulation d offre',
  },
  {
    id: 'starter',
    tierName: 'starter',
    name: 'Starter (Simulation)',
    icon: FileText,
    color: 'bg-emerald-600',
    description: '10 generations IA de devis/mois',
  },
  {
    id: 'business',
    tierName: 'business',
    name: 'Business (Simulation)',
    icon: Users,
    color: 'bg-sky-600',
    description: '30 generations IA de devis/mois',
  },
  {
    id: 'pro',
    tierName: 'pro',
    name: 'Pro (Simulation)',
    icon: Crown,
    color: 'bg-amber-600',
    description: 'Generations IA illimitees sous fair use',
  },
];

interface AdminPlanSimulatorProps {
  userId?: string;
}

export default function AdminPlanSimulator({ userId }: AdminPlanSimulatorProps) {
  const [currentMode, setCurrentMode] = useState<string>('unlimited');
  const [switching, setSwitching] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const storedMode = localStorage.getItem('admin_current_mode');
    if (storedMode && PLANS.some((plan) => plan.id === storedMode)) {
      setCurrentMode(storedMode);
    }
  }, []);

  const switchMode = async (modeId: string) => {
    if (switching) return;
    setSwitching(true);

    const plan = PLANS.find(p => p.id === modeId);
    if (!plan) {
      setSwitching(false);
      return;
    }

    try {
      let currentUserId = userId;
      if (!currentUserId) {
        const { data: { user } } = await supabase.auth.getUser();
        currentUserId = user?.id;
      }

      if (currentUserId) {
        const { data, error } = await supabase.rpc('switch_admin_plan', {
          p_user_id: currentUserId,
          p_tier_name: plan.tierName,
        });

        if (error) throw error;
        if (!isSuccessfulPlanSwitch(data)) throw new Error(getPlanSwitchError(data));
      } else {
        throw new Error('Session administrateur introuvable.');
      }
    } catch (err) {
      console.error('Admin plan switch failed');
      toast.error(err instanceof Error ? err.message : 'Impossible de changer de formule.');
      setSwitching(false);
      return;
    }

    setCurrentMode(modeId);
    localStorage.setItem('admin_current_mode', modeId);
    toast.success(`Simulation ${plan.name} activée`);
    setSwitching(false);
  };

  const currentPlan = PLANS.find((p) => p.id === currentMode) || PLANS[0];
  const Icon = currentPlan.icon;

  return (
    <Card className="border-purple-500/30 bg-gradient-to-br from-purple-50/5 to-purple-100/5">
      <CardHeader className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Eye className="h-5 w-5 text-purple-500" />
              Mode Administrateur
            </CardTitle>
            <CardDescription className="mt-1.5">
              Choisissez votre mode de navigation
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="gap-1.5">
              {switching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icon className="h-3.5 w-3.5" />}
              {currentPlan.name}
            </Badge>
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              className="inline-flex min-h-9 items-center gap-1 rounded-md border border-purple-500/30 px-3 text-xs font-semibold text-purple-200 hover:bg-purple-500/10"
            >
              {expanded ? 'Masquer' : 'Changer'}
              <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          </div>
        </div>
      </CardHeader>
      {expanded && (
      <CardContent>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {PLANS.map((plan) => {
            const PlanIcon = plan.icon;
            const isActive = currentMode === plan.id;
            return (
              <button
                type="button"
                key={plan.id}
                onClick={() => switchMode(plan.id)}
                disabled={switching}
                aria-pressed={isActive}
                className={`relative group rounded-lg border-2 p-4 text-left transition-all ${
                  isActive
                    ? `${plan.color} border-transparent text-white shadow-lg`
                    : 'border-gray-700 bg-slate-900/40 hover:border-gray-600 hover:bg-slate-900/60'
                } ${switching ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <div className="flex items-center gap-2 mb-2">
                  <PlanIcon className={`h-5 w-5 ${isActive ? 'text-white' : 'text-gray-400'}`} />
                  {plan.id === 'unlimited' && (
                    <Zap className={`h-4 w-4 ${isActive ? 'text-white' : 'text-purple-400'}`} />
                  )}
                </div>
                <h3 className={`font-semibold text-sm mb-1 ${isActive ? 'text-white' : 'text-gray-200'}`}>
                  {plan.name}
                </h3>
                <p className={`text-xs ${isActive ? 'text-white/90' : 'text-gray-400'}`}>
                  {plan.description}
                </p>
                {isActive && (
                  <div className="absolute top-2 right-2">
                    <div className="w-2 h-2 bg-white rounded-full animate-pulse" />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 p-3 bg-purple-900/20 border border-purple-500/30 rounded-lg">
          <div className="flex items-start gap-2">
            <Shield className="h-4 w-4 text-purple-400 mt-0.5 flex-shrink-0" />
            <div className="text-xs text-purple-200">
              {currentMode === 'unlimited' ? (
                <span>
                  Vous etes en mode <strong>administrateur</strong>, sans simulation d&apos;offre.
                </span>
              ) : (
                <span>
                  Vous simulez le plan <strong>{currentPlan.name}</strong>. Ses limites IA sont appliquees pour tester l&apos;experience utilisateur.
                </span>
              )}
            </div>
          </div>
        </div>
      </CardContent>
      )}
    </Card>
  );
}
