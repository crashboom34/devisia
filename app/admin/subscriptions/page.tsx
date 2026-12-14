'use client';
/* eslint-disable react/no-unescaped-entities, react-hooks/exhaustive-deps */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from '@/components/ui/dialog';
import { Plus, Edit, CreditCard, Sparkles } from 'lucide-react';
import { WorkspaceHeader } from '@/components/WorkspaceHeader';
import { supabase } from '@/lib/supabase';
import { PageHeader } from '@/components/dashboard/PageHeader';
import { PLAN_LABELS } from '@/lib/plan-labels';
import { useAuthGuard } from '@/hooks/use-auth-guard';
interface SubscriptionTier {
  id: string;
  name: string;
  display_name: string;
  description: string;
  price_monthly: number;
  price_yearly: number;
  tier_level: number;
  ai_model_id: string | null;
  max_projects_per_month: number;
  max_estimates_per_project: number;
  priority_support: boolean;
  features: string[];
  is_active: boolean;
  sort_order: number;
}

interface TierWithModel extends SubscriptionTier {
  ai_model_name?: string;
  ai_model_identifier?: string;
  ai_provider?: string;
}

export default function AdminSubscriptionsPage() {
  const { loading, adminRole, error: authError } = useAuthGuard({ requireAdmin: true });
  const [tiers, setTiers] = useState<TierWithModel[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTier, setEditingTier] = useState<SubscriptionTier | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    display_name: '',
    description: '',
    price_monthly: 0,
    price_yearly: 0,
    tier_level: 1,
    max_projects_per_month: 10,
    max_estimates_per_project: 3,
    priority_support: false,
    features: [] as string[],
    is_active: true,
    sort_order: 1,
  });

  useEffect(() => {
    if (loading || !adminRole || authError) return;
    void loadTiers();
  }, [loading, adminRole, authError]);

  const loadTiers = async () => {
    const { data, error } = await supabase
      .from('admin_subscription_tier_models')
      .select('*')
      .order('tier_level', { ascending: true });

    setLoadError(!!error);
    setTiers(error ? [] : data ?? []);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const dataToSubmit = {
      ...formData,
      features: JSON.stringify(formData.features),
    };

    if (editingTier) {
      const { error } = await supabase
        .from('subscription_tiers')
        .update(dataToSubmit)
        .eq('id', editingTier.id);

      if (error) {
        alert('Impossible de modifier l’offre.');
      } else {
        setDialogOpen(false);
        setEditingTier(null);
        loadTiers();
      }
    } else {
      const { error } = await supabase
        .from('subscription_tiers')
        .insert([dataToSubmit]);

      if (error) {
        alert('Impossible de créer l’offre.');
      } else {
        setDialogOpen(false);
        loadTiers();
      }
    }
  };

  const handleEdit = (tier: TierWithModel) => {
    setEditingTier(tier);
    setFormData({
      name: tier.name,
      display_name: tier.display_name,
      description: tier.description || '',
      price_monthly: tier.price_monthly,
      price_yearly: tier.price_yearly,
      tier_level: tier.tier_level,
      max_projects_per_month: tier.max_projects_per_month,
      max_estimates_per_project: tier.max_estimates_per_project,
      priority_support: tier.priority_support,
      features: tier.features || [],
      is_active: tier.is_active,
      sort_order: tier.sort_order,
    });
    setDialogOpen(true);
  };

  const handleToggleActive = async (tier: SubscriptionTier) => {
    const { error } = await supabase
      .from('subscription_tiers')
      .update({ is_active: !tier.is_active })
      .eq('id', tier.id);

    if (error) {
      setLoadError(true);
    } else {
      loadTiers();
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      display_name: '',
      description: '',
      price_monthly: 0,
      price_yearly: 0,
      tier_level: 1,
      max_projects_per_month: 10,
      max_estimates_per_project: 3,
      priority_support: false,
      features: [],
      is_active: true,
      sort_order: 1,
    });
    setEditingTier(null);
  };

  if (authError) return <p role="alert" className="p-6">{authError.message}</p>;
  if (loading || !adminRole) return <p role="status" className="p-6">Vérification de vos droits…</p>;
  return (
    <div className="workspace min-h-screen">
      <div className="work-wrap"><WorkspaceHeader space="admin" superAdmin={adminRole === 'super_admin'} /></div>
      <main className="work-wrap space-y-5 py-6">
        <PageHeader title="Abonnements" subtitle="Offres, limites et paramètres commerciaux" showBackButton={false} />
        {loadError && <p role="alert" className="work-warning">Offres indisponibles. <button onClick={loadTiers}>Réessayer</button></p>}
        <div className="work-panel flex flex-wrap items-center justify-between gap-3 text-sm text-slate-300">
          <span>Le centre IA regroupe les modèles et les autorisations par abonnement.</span>
          {adminRole === 'super_admin' && <Link prefetch={false} href="/admin/ai#abonnements" className="work-link">Gérer les droits IA</Link>}
        </div>

        <Card className="bg-gradient-to-br from-slate-800/90 to-slate-800/50 border border-slate-700/50 shadow-2xl">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-white flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-cyan-400" />
                  Offres disponibles
                </CardTitle>
                <CardDescription className="text-slate-400">
                  Tarifs et limites enregistrés
                </CardDescription>
              </div>
              <Dialog open={dialogOpen} onOpenChange={(open) => {
                setDialogOpen(open);
                if (!open) resetForm();
              }}>
                <DialogTrigger asChild>
                  <Button className="bg-gradient-to-r from-cyan-600 to-cyan-700 hover:from-cyan-700 hover:to-cyan-800 text-white shadow-lg shadow-cyan-600/20">
                    <Plus className="h-4 w-4 mr-2" />
                    Ajouter une offre
                  </Button>
                </DialogTrigger>
                <DialogContent className="bg-slate-900 border-slate-700 text-white max-w-2xl max-h-[90vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>{editingTier ? 'Modifier l’offre' : 'Créer une offre'}</DialogTitle>
                    <DialogDescription className="text-slate-400">
                      Vérifiez les tarifs et les limites avant d’enregistrer.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="name" className="text-slate-300">Identifiant du plan</Label>
                        <Input
                          id="name"
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                          placeholder="ex. professionnel"
                          required
                          className="bg-slate-800/50 border-slate-700 text-white"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="display_name" className="text-slate-300">Nom affiché</Label>
                        <Input
                          id="display_name"
                          value={formData.display_name}
                          onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                          placeholder="ex. Professionnel"
                          required
                          className="bg-slate-800/50 border-slate-700 text-white"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="description" className="text-slate-300">Description</Label>
                      <Textarea
                        id="description"
                        value={formData.description}
                        onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                        placeholder="Description visible par les clients"
                        className="bg-slate-800/50 border-slate-700 text-white"
                        rows={3}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="price_monthly" className="text-slate-300">Tarif mensuel</Label>
                        <Input
                          id="price_monthly"
                          type="number"
                          step="0.01"
                          value={formData.price_monthly}
                          onChange={(e) => setFormData({ ...formData, price_monthly: parseFloat(e.target.value) })}
                          className="bg-slate-800/50 border-slate-700 text-white"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="price_yearly" className="text-slate-300">Tarif annuel</Label>
                        <Input
                          id="price_yearly"
                          type="number"
                          step="0.01"
                          value={formData.price_yearly}
                          onChange={(e) => setFormData({ ...formData, price_yearly: parseFloat(e.target.value) })}
                          className="bg-slate-800/50 border-slate-700 text-white"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="tier_level" className="text-slate-300">Niveau</Label>
                        <Input
                          id="tier_level"
                          type="number"
                          value={formData.tier_level}
                          onChange={(e) => setFormData({ ...formData, tier_level: parseInt(e.target.value) })}
                          min="1"
                          required
                          className="bg-slate-800/50 border-slate-700 text-white"
                        />
                        <p className="text-xs text-slate-500">1=Basic, 2=Pro, 3=Premium, 4+=Enterprise</p>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="sort_order" className="text-slate-300">Ordre d’affichage</Label>
                        <Input
                          id="sort_order"
                          type="number"
                          value={formData.sort_order}
                          onChange={(e) => setFormData({ ...formData, sort_order: parseInt(e.target.value) })}
                          className="bg-slate-800/50 border-slate-700 text-white"
                        />
                      </div>
                    </div>

                    <div className="space-y-2 bg-cyan-500/10 border border-cyan-500/30 rounded-lg p-4">
                      <p className="text-sm text-slate-300">Les changements d’offre conservent les droits IA configurés séparément.</p>
                      {formData.name && PLAN_LABELS[formData.name.toLowerCase()] && (
                        <div className="mt-2 flex items-center gap-2 px-3 py-2 bg-slate-700/40 border border-slate-600 rounded-md">
                          <span className="text-xs text-slate-400">Label affiché aux utilisateurs :</span>
                          <span className="text-xs font-semibold text-cyan-300">
                            {PLAN_LABELS[formData.name.toLowerCase()].label}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="max_projects" className="text-slate-300">Générations IA de devis par mois</Label>
                        <Input
                          id="max_projects"
                          type="number"
                          value={formData.max_projects_per_month}
                          onChange={(e) => setFormData({ ...formData, max_projects_per_month: parseInt(e.target.value) })}
                          className="bg-slate-800/50 border-slate-700 text-white"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="max_estimates" className="text-slate-300">Devis par chantier</Label>
                        <Input
                          id="max_estimates"
                          type="number"
                          value={formData.max_estimates_per_project}
                          onChange={(e) => setFormData({ ...formData, max_estimates_per_project: parseInt(e.target.value) })}
                          className="bg-slate-800/50 border-slate-700 text-white"
                        />
                      </div>
                    </div>

                    <div className="flex items-center space-x-2">
                      <Switch
                        id="priority_support"
                        checked={formData.priority_support}
                        onCheckedChange={(checked) => setFormData({ ...formData, priority_support: checked })}
                      />
                      <Label htmlFor="priority_support" className="text-slate-300">Assistance prioritaire</Label>
                    </div>

                    <div className="flex items-center space-x-2">
                      <Switch
                        id="is_active"
                        checked={formData.is_active}
                        onCheckedChange={(checked) => setFormData({ ...formData, is_active: checked })}
                      />
                      <Label htmlFor="is_active" className="text-slate-300">Active</Label>
                    </div>

                    <DialogFooter>
                      <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} className="border-slate-700 text-slate-300">
                        Annuler
                      </Button>
                      <Button type="submit" className="bg-gradient-to-r from-cyan-600 to-cyan-700 hover:from-cyan-700 hover:to-cyan-800">
                        {editingTier ? 'Enregistrer' : 'Créer l’offre'}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border border-slate-700/50 overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="border-slate-700/50 hover:bg-slate-800/50">
                    <TableHead className="text-slate-300">Offre</TableHead>
                    <TableHead className="text-slate-300">Niveau</TableHead>
                    <TableHead className="text-slate-300">Tarifs</TableHead>
                    <TableHead className="text-slate-300">Modèle IA</TableHead>
                    <TableHead className="text-slate-300">Limites</TableHead>
                    <TableHead className="text-slate-300">Statut</TableHead>
                    <TableHead className="text-slate-300 text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tiers.map((tier) => (
                    <TableRow key={tier.id} className="border-slate-700/50 hover:bg-slate-800/30">
                      <TableCell>
                        <div>
                          <div className="font-medium text-white">{tier.display_name}</div>
                          <div className="text-sm text-slate-400">{tier.name}</div>
                        </div>
                      </TableCell>
                      <TableCell className="text-slate-300">
                        <span className="px-2 py-1 rounded bg-slate-700/50 text-xs">Niveau {tier.tier_level}</span>
                      </TableCell>
                      <TableCell className="text-slate-300">
                        <div className="text-sm">
                          <div>{tier.price_monthly} €/mois</div>
                          <div className="text-xs text-slate-500">{tier.price_yearly} €/an</div>
                        </div>
                      </TableCell>
                      <TableCell>
                        {tier.ai_model_name ? (
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-2">
                              <Sparkles className="h-4 w-4 text-cyan-400" />
                              <div className="text-sm">
                                <div className="text-white">{tier.ai_model_name}</div>
                                <div className="text-xs text-slate-500">{tier.ai_provider}</div>
                              </div>
                            </div>
                            {PLAN_LABELS[tier.name] && (
                              <div className="text-xs text-cyan-300 pl-6">
                                Affiché : <strong>{PLAN_LABELS[tier.name].label}</strong>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-500 text-sm">Aucun modèle affecté</span>
                        )}
                      </TableCell>
                      <TableCell className="text-slate-300 text-sm">
                        <div>{tier.max_projects_per_month >= 999999 ? 'Générations IA illimitées' : `${tier.max_projects_per_month} générations IA/mois`}</div>
                        <div className="text-xs text-slate-500">
                          {(tier as any).max_clients >= 999999 ? 'Clients illimités' : `${(tier as any).max_clients ?? '—'} clients max`}
                        </div>
                        <div className="text-xs text-slate-500">
                          {(tier as any).max_users >= 999999 ? 'Utilisateurs illimités' : `${(tier as any).max_users ?? 1} utilisateur(s)`}
                        </div>
                        {(tier as any).fair_use_limit && (
                          <div className="text-xs text-slate-600 italic">fair-use: {(tier as any).fair_use_limit}/mois</div>
                        )}
                      </TableCell>
                      <TableCell>
                        <Switch
                          aria-label={'Activer l’offre ' + tier.display_name}
                          checked={tier.is_active}
                          onCheckedChange={() => handleToggleActive(tier)}
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={'Modifier l’offre ' + tier.display_name}
                          onClick={() => handleEdit(tier)}
                          className="text-slate-300 hover:text-white hover:bg-slate-700"
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
