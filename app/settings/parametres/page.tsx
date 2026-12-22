'use client';
/* eslint-disable react/no-unescaped-entities, react-hooks/exhaustive-deps */

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import QuoteDocumentSettings from '@/components/QuoteDocumentSettings';
import InternalCostAccess from '@/components/settings-pages/InternalCostAccess';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import {
  Save,
  Settings as SettingsIcon,
  FileText,
  Bell,
  Palette,
  Shield,
  Mail,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { DashboardLayout } from '@/components/DashboardLayout';
import { useAuthGuard } from '@/hooks/use-auth-guard';

type SettingsSection = 'general' | 'devis' | 'notifications' | 'appearance' | 'security';

interface UserSettings {
  email_notifications: boolean;
  quote_reminders: boolean;
  marketing_emails: boolean;
  company_name: string;
}

export default function ParametresPage() {
  const { user, loading: authLoading } = useAuthGuard();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeSection, setActiveSection] = useState<SettingsSection>('devis');

  const [settings, setSettings] = useState<UserSettings>({
    email_notifications: true,
    quote_reminders: true,
    marketing_emails: false,
    company_name: '',
  });

  useEffect(() => {
    if (authLoading || !user) return;
    loadSettings(user.id).then(() => setLoading(false));
  }, [authLoading, user]);

  const loadSettings = async (userId: string) => {
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (profile) {
      setSettings(prev => ({
        ...prev,
        company_name: profile.company_name || '',
      }));
    }
  };

  const handleSave = async () => {
    if (!user) return;

    setSaving(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          company_name: settings.company_name,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);

      if (error) {
        console.error('Error saving settings:', error);
        alert('Erreur lors de la sauvegarde des paramètres');
      } else {
        alert('Paramètres sauvegardés avec succès');
      }
    } catch (error) {
      console.error('Error:', error);
    } finally {
      setSaving(false);
    }
  };

  const sections = [
    {
      id: 'general' as SettingsSection,
      icon: SettingsIcon,
      title: 'Général',
      subtitle: 'Paramètres généraux de votre compte',
    },
    {
      id: 'devis' as SettingsSection,
      icon: FileText,
      title: 'Devis',
      subtitle: 'Paramètres des devis',
    },
    {
      id: 'notifications' as SettingsSection,
      icon: Bell,
      title: 'Notifications',
      subtitle: 'Paramètres de notification',
    },
    {
      id: 'appearance' as SettingsSection,
      icon: Palette,
      title: 'Apparence',
      subtitle: 'Paramètres d\'apparence',
    },
    {
      id: 'security' as SettingsSection,
      icon: Shield,
      title: 'Sécurité',
      subtitle: 'Accès aux coûts et à la rentabilité',
    },
  ];

  if (loading) {
    return (
      <div className="min-h-screen bg-[#1a1a1a] flex items-center justify-center">
        <div className="text-white">Chargement...</div>
      </div>
    );
  }

  return (
    <DashboardLayout showNewQuoteButton={false}>
      <div className="max-w-7xl mx-auto">
        {/* Page Title */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-white mb-2">Paramètres</h1>
          <p className="text-slate-400">Gérez les paramètres de votre compte et application</p>
        </div>

        {/* Main Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Navigation */}
            <div className="lg:col-span-1">
              <Card className="bg-gradient-to-br from-slate-800/90 to-slate-800/50 border-slate-700/50 shadow-xl">
                <CardContent className="p-4">
                  <nav className="space-y-1">
                    {sections.map((section) => {
                      const Icon = section.icon;
                      const isActive = activeSection === section.id;

                      return (
                        <button
                          key={section.id}
                          onClick={() => setActiveSection(section.id)}
                          className={`w-full flex items-start gap-3 px-3 py-3 rounded-lg transition-all ${
                            isActive
                              ? 'bg-slate-700 text-white'
                              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          <Icon className={`h-5 w-5 mt-0.5 flex-shrink-0 ${isActive ? '' : 'text-slate-400'}`} />
                          <div className="text-left">
                            <div className="font-medium text-sm">{section.title}</div>
                            <div className="text-xs text-slate-400 mt-0.5">{section.subtitle}</div>
                          </div>
                        </button>
                      );
                    })}
                  </nav>
                </CardContent>
              </Card>
            </div>

            {/* Right Content */}
            <div className="lg:col-span-2">
              {/* Notifications Section */}
              {activeSection === 'notifications' && (
                <Card className="bg-gradient-to-br from-slate-800/90 to-slate-800/50 border-slate-700/50 shadow-xl">
                  <CardHeader className="border-b border-[#2a2a2a]">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 rounded-lg bg-gradient-to-br from-orange-500/20 to-orange-600/20">
                        <Bell className="h-5 w-5 text-orange-400" />
                      </div>
                      <div>
                        <CardTitle className="text-white">Paramètres de notification</CardTitle>
                        <CardDescription className="text-slate-400">
                          Gérez les paramètres de notification
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-6 space-y-4">
                    {/* Email Notifications */}
                    <div className="flex items-start justify-between p-4 rounded-lg bg-slate-900 border border-slate-700">
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-orange-500/10">
                          <Bell className="h-5 w-5 text-orange-400" />
                        </div>
                        <div>
                          <h3 className="font-semibold text-white text-sm">Notifications par email</h3>
                          <p className="text-xs text-slate-400 mt-1">
                            Recevoir les notifications importantes par email
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={settings.email_notifications}
                        onCheckedChange={(checked) =>
                          setSettings({ ...settings, email_notifications: checked })
                        }
                        className="data-[state=checked]:bg-orange-500"
                      />
                    </div>

                    {/* Quote Reminders */}
                    <div className="flex items-start justify-between p-4 rounded-lg bg-slate-900 border border-slate-700">
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-orange-500/10">
                          <FileText className="h-5 w-5 text-orange-400" />
                        </div>
                        <div>
                          <h3 className="font-semibold text-white text-sm">Rappels de devis</h3>
                          <p className="text-xs text-slate-400 mt-1">
                            Recevoir des rappels pour les devis en attente
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={settings.quote_reminders}
                        onCheckedChange={(checked) =>
                          setSettings({ ...settings, quote_reminders: checked })
                        }
                        className="data-[state=checked]:bg-orange-500"
                      />
                    </div>

                    {/* Marketing Emails */}
                    <div className="flex items-start justify-between p-4 rounded-lg bg-slate-900 border border-slate-700">
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-orange-500/10">
                          <Mail className="h-5 w-5 text-orange-400" />
                        </div>
                        <div>
                          <h3 className="font-semibold text-white text-sm">Emails marketing</h3>
                          <p className="text-xs text-slate-400 mt-1">
                            Recevoir des informations sur les nouveautés et conseils
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={settings.marketing_emails}
                        onCheckedChange={(checked) =>
                          setSettings({ ...settings, marketing_emails: checked })
                        }
                        className="data-[state=checked]:bg-slate-500"
                      />
                    </div>

                    {/* Save Button */}
                    <div className="flex justify-end pt-4">
                      <Button
                        variant="primary"
                        onClick={handleSave}
                        disabled={saving}
                      >
                        {saving ? (
                          <>Sauvegarde...</>
                        ) : (
                          <>
                            <Save className="h-4 w-4 mr-2" />
                            Sauvegarder les préférences
                          </>
                        )}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}

              {activeSection === 'devis' && user && <QuoteDocumentSettings key={user.id} userId={user.id} />}
              {activeSection === 'general' && (
                <section className="space-y-5 rounded-xl border border-slate-700 bg-slate-900 p-4 sm:p-6">
                  <h2 className="text-xl font-semibold text-white">Mon profil</h2>
                  <p className="text-sm text-slate-300">{user?.email}</p>
                  <Label htmlFor="personal-company" className="block text-slate-200">
                    Entreprise indiquée sur mon profil
                    <Input id="personal-company" value={settings.company_name} className="mt-2 border-slate-600 bg-slate-950 text-white"
                      onChange={event => setSettings({ ...settings, company_name: event.target.value })} />
                  </Label>
                  <Button onClick={handleSave} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer mon profil'}</Button>
                </section>
              )}

              {/* Security Section */}
              {activeSection === 'security' && user && <div className="mb-6"><InternalCostAccess key={user.id} userId={user.id} /></div>}
              {activeSection === 'security' && (
                <Card className="bg-gradient-to-br from-slate-800/90 to-slate-800/50 border-slate-700/50 shadow-xl">
                  <CardContent className="p-12 text-center">
                    <div className="max-w-md mx-auto">
                      <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-red-500/10 border-2 border-red-500/30 flex items-center justify-center">
                        <Shield className="h-10 w-10 text-red-400" />
                      </div>
                      <h2 className="text-2xl font-bold text-white mb-3">Paramètres de sécurité</h2>
                      <p className="text-slate-400 mb-6">Cette section sera bientôt disponible</p>
                      <p className="text-sm text-slate-500">
                        Futurs paramètres : Authentification à deux facteurs, Gestion des sessions, Historique de connexion
                      </p>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Appearance Section */}
              {activeSection === 'appearance' && (
                <Card className="bg-gradient-to-br from-slate-800/90 to-slate-800/50 border-slate-700/50 shadow-xl">
                  <CardContent className="p-12 text-center">
                    <div className="max-w-md mx-auto">
                      <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-purple-500/10 border-2 border-purple-500/30 flex items-center justify-center">
                        <Palette className="h-10 w-10 text-purple-400" />
                      </div>
                      <h2 className="text-2xl font-bold text-white mb-3">Paramètres d'apparence</h2>
                      <p className="text-slate-400 mb-6">Cette section sera bientôt disponible</p>
                      <p className="text-sm text-slate-500">
                        Futurs paramètres : Thème sombre/clair, Taille de police, Couleurs personnalisées
                      </p>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
      </div>
    </DashboardLayout>
  );
}
