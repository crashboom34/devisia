'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Eye, FileText, Users, Crown, Check, Zap, type LucideIcon } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { readAdminPlanPreviews, type AdminPlanPreview as Preview, type PreviewTierName } from '@/lib/admin-plan-preview';

const PRESENTATION: Record<PreviewTierName, {
  label: string;
  icon: LucideIcon;
  color: string;
  borderColor: string;
}> = {
  starter: { label: 'Aperçu Starter', icon: FileText, color: 'bg-emerald-500', borderColor: 'border-emerald-500/30' },
  business: { label: 'Aperçu Business', icon: Users, color: 'bg-sky-500', borderColor: 'border-sky-500/30' },
  pro: { label: 'Aperçu Pro', icon: Crown, color: 'bg-amber-500', borderColor: 'border-amber-500/30' },
};

export default function AdminPlanPreview() {
  const [activePlan, setActivePlan] = useState<PreviewTierName | null>(null);
  const [plans, setPlans] = useState<Preview[] | null>();

  useEffect(() => {
    const controller = new AbortController();
    void supabase.rpc('list_commercial_access_admin').abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (controller.signal.aborted) return;
        const result = error ? null : readAdminPlanPreviews(data);
        setPlans(result?.length === 3 ? result : null);
      });
    return () => controller.abort();
  }, []);

  const selectedPlan = plans?.find((plan) => plan.name === activePlan);
  const style = selectedPlan ? PRESENTATION[selectedPlan.name] : null;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Eye className="h-5 w-5 text-blue-600" aria-hidden="true" />
          <CardTitle>Aperçu des offres</CardTitle>
          <Badge variant="secondary">Lecture seule</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Comparez l&apos;expérience et les fonctionnalités de chaque offre. Cette sélection ne change aucun abonnement,
          droit, période, modèle IA, quota ou facturation.
        </p>
      </CardHeader>
      <CardContent>
        {plans === undefined ? <p role="status">Lecture du catalogue des offres…</p> : plans === null ? (
          <p role="alert" className="work-warning">Le catalogue des offres n&apos;a pas pu être vérifié. Aucun aperçu n&apos;est affiché.</p>
        ) : <>
          <div className="mb-6 flex flex-wrap gap-2" aria-label="Offres à prévisualiser">
            {plans.map((plan) => {
              const { icon: Icon, label, color } = PRESENTATION[plan.name];
              const isActive = activePlan === plan.name;
              return (
                <Button
                  key={plan.name}
                  type="button"
                  variant={isActive ? 'primary' : 'outline'}
                  size="sm"
                  aria-pressed={isActive}
                  onClick={() => setActivePlan(isActive ? null : plan.name)}
                  className={isActive ? `${color} text-white hover:opacity-90` : ''}
                >
                  <Icon className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  {label}
                </Button>
              );
            })}
          </div>

          {selectedPlan && style ? (
            <section aria-live="polite" aria-label={style.label} className={`space-y-5 rounded-xl border-2 ${style.borderColor} bg-white p-4 transition-all sm:p-6`}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className={`rounded-lg p-2 ${style.color}`}>
                    <style.icon className="h-5 w-5 text-white" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-gray-900">{selectedPlan.displayName}</h3>
                    <p className="text-sm text-gray-500">Expérience standard de l&apos;offre</p>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-gray-700">
                  <Zap className="h-4 w-4" aria-hidden="true" />Fonctionnalités standard du Commercial Control Center
                </h4>
                <ul className="space-y-1.5">
                  {selectedPlan.features.map((feature) => (
                    <li key={feature} className="flex items-center gap-2 text-sm text-gray-600">
                      <Check className="h-4 w-4 flex-shrink-0 text-emerald-500" aria-hidden="true" />{feature}
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ) : (
            <div className="rounded-xl border-2 border-dashed border-gray-200 bg-gray-50/50 p-8 text-center">
              <Eye className="mx-auto mb-3 h-8 w-8 text-gray-300" aria-hidden="true" />
              <p className="text-sm text-gray-500">Choisissez Starter, Business ou Pro pour consulter son aperçu.</p>
            </div>
          )}
        </>}
      </CardContent>
    </Card>
  );
}
