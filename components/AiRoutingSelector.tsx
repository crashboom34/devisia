'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Loader2, Settings2 } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import {
  aiRequestPreference,
  parseAiClientSettings,
  remainingQuota,
  type AiClientSettings,
  type AiRequestPreference,
  type AiRoutingMode,
  type AiRoutingProfile,
} from '@/lib/ai-client';

interface Props {
  organizationId: string;
  disabled?: boolean;
  onPreferenceChange: (preference: AiRequestPreference) => void;
}

const profileLabels: Record<AiRoutingProfile, string> = {
  automatic: 'Automatique',
  fast: 'Économique',
  balanced: 'Équilibré',
  advanced: 'Performance',
};

const profileDescriptions: Record<AiRoutingProfile, string> = {
  automatic: 'Devizia applique le routage prévu pour la tâche.',
  fast: 'Devizia privilégie le modèle autorisé dont le coût estimé est le plus faible.',
  balanced: 'Pour cette préférence enregistrée, Devizia applique le routage automatique.',
  advanced: 'Devizia privilégie le modèle premium autorisé, puis tient compte de la fiabilité et du délai observés.',
};

const profiles: AiRoutingProfile[] = ['automatic', 'fast', 'advanced'];

function valueFor(settings: AiClientSettings): string {
  return settings.selectedMode === 'manual' && settings.selectedModelId
    ? `model:${settings.selectedModelId}`
    : `profile:${settings.selectedProfile}`;
}

export default function AiRoutingSelector({ organizationId, disabled, onPreferenceChange }: Props) {
  const [settings, setSettings] = useState<AiClientSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const publish = useCallback((next: AiClientSettings) => {
    onPreferenceChange(aiRequestPreference(next.selectedMode, next.selectedModelId, next.selectedProfile));
  }, [onPreferenceChange]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const { data, error: loadError } = await supabase.rpc('get_ai_client_settings', {
        p_organization_id: organizationId,
      });
      if (!active) return;
      try {
        if (loadError) throw loadError;
        const next = parseAiClientSettings(data);
        setSettings(next);
        publish(next);
        setError('');
      } catch {
        setError('Les options IA sont indisponibles. Le routage automatique sera utilisé.');
        onPreferenceChange({ aiMode: 'automatic' });
      } finally {
        setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [organizationId, onPreferenceChange, publish]);

  async function change(value: string) {
    if (!settings || saving) return;
    const previous = settings;
    const requestedModelId = value.startsWith('model:') ? value.slice(6) : undefined;
    const selectedProfile = value.startsWith('profile:')
      ? value.slice(8) as AiRoutingProfile
      : 'automatic';
    const selectedMode: AiRoutingMode = requestedModelId
      ? 'manual'
      : selectedProfile === 'fast'
        ? 'economic'
        : selectedProfile === 'advanced'
          ? 'performance'
          : 'automatic';
    const next = { ...settings, selectedMode, selectedProfile, selectedModelId: requestedModelId ?? settings.selectedModelId };
    setSettings(next);
    publish(next);
    setSaving(true);
    setError('');
    const { data, error: saveError } = await supabase.rpc('set_ai_client_preferences', {
      p_organization_id: organizationId,
      p_mode: selectedMode,
      p_model_id: requestedModelId ?? null,
      p_profile: selectedProfile,
    });
    try {
      if (saveError) throw saveError;
      const saved = parseAiClientSettings(data);
      setSettings(saved);
      publish(saved);
    } catch {
      setSettings(previous);
      publish(previous);
      setError('Ce choix IA n’a pas pu être enregistré.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="h-3.5 w-3.5 animate-spin" />Chargement des options IA…</div>;
  if (!settings) return error ? <p role="status" className="text-xs text-amber-300">{error}</p> : null;

  const remainingRequests = remainingQuota(settings.requestLimit, settings.requestsUsed);
  const remainingTokens = remainingQuota(settings.tokenLimit, settings.tokensUsed);
  const canChooseRoute = settings.models.length > 1;
  const selectedLabel = settings.selectedMode === 'manual'
    ? settings.models.find((model) => model.id === settings.selectedModelId)?.display_name || 'Modèle autorisé'
    : profileLabels[settings.selectedProfile];

  return (
    <details className="group rounded-xl bg-slate-900/30 ring-1 ring-white/5">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm text-slate-300 marker:content-none">
        <span className="flex items-center gap-2"><Settings2 className="h-4 w-4 text-slate-400" />Réglages IA <span className="text-slate-400">· {canChooseRoute ? selectedLabel : "Routage de l’abonnement"}</span></span>
        <ChevronDown className="h-4 w-4 text-slate-500 transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-white/5 px-4 pb-4 pt-3">
        {canChooseRoute ? <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <label htmlFor="ai-routing-choice" className="text-sm font-medium text-slate-200">Routage IA</label>
            <p className="mt-1 max-w-md text-xs leading-5 text-slate-400">{profileDescriptions[settings.selectedProfile]} Les limites de votre abonnement restent prioritaires.</p>
          </div>
          <Select value={valueFor(settings)} onValueChange={change} disabled={disabled || saving}>
            <SelectTrigger id="ai-routing-choice" className="min-h-[44px] w-full border-slate-700 bg-slate-900 text-white sm:w-64">
              <SelectValue aria-label="Routage IA IA" />
            </SelectTrigger>
            <SelectContent>
              {(settings.selectedProfile === 'balanced' ? [...profiles, 'balanced' as const] : profiles).filter((profile) =>
                profile !== 'fast' || settings.allowedModes.includes('economic')
              ).filter((profile) =>
                profile !== 'advanced' || settings.allowedModes.includes('performance')
              ).map((profile) => (
                <SelectItem key={profile} value={`profile:${profile}`}>{profileLabels[profile]}</SelectItem>
              ))}
              {settings.allowManualModel && settings.models.map((model, index) => (
                <SelectItem key={model.id} value={`model:${model.id}`}>
                  {settings.showModelNames && model.display_name ? model.display_name : `Modèle autorisé ${index + 1}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div> : <p className="text-sm text-slate-300">{settings.models.length === 0 ? "Aucun modèle disponible pour cette offre." : "Le modèle et ses paramètres sont définis par votre abonnement et la tâche."}</p>}
        {(remainingRequests !== undefined || remainingTokens !== undefined) && (
          <p className="mt-3 text-xs text-slate-500">
            {remainingRequests !== undefined && `${remainingRequests.toLocaleString('fr-FR')} requête${remainingRequests > 1 ? 's' : ''} restante${remainingRequests > 1 ? 's' : ''}`}
            {remainingRequests !== undefined && remainingTokens !== undefined && ' · '}
            {remainingTokens !== undefined && `${remainingTokens.toLocaleString('fr-FR')} tokens restants`}
          </p>
        )}
        {error && <p role="alert" className="mt-2 text-xs text-amber-300">{error}</p>}
      </div>
    </details>
  );
}
