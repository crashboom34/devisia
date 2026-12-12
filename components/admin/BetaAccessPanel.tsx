import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { LockKeyhole, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

const featureNames: Record<string, string> = {
  plans_metres: 'Plans & Métrés',
  plans_document_ai: 'IA documentaire',
  plans_refinement: 'Affinage depuis les plans',
  plans_purchasing: 'Liste d’achats depuis les plans',
  plans_3d: 'Maquette 3D',
  plans_architectural: 'Fonctions architecturales',
};

const modes = {
  closed: { label: 'Fermé', description: 'Les droits pilotes restent enregistrés et sont suspendus.' },
  beta: { label: 'Bêta', description: 'Seules les entreprises pilotes autorisées peuvent y accéder.' },
  commercial: { label: 'Commercial', description: 'L’accès suit les droits commerciaux de chaque entreprise.' },
};

const auditActions = {
  feature_mode_changed: 'Mode modifié',
  access_granted: 'Droit pilote accordé',
  access_revoked: 'Droit pilote révoqué',
};

type Mode = keyof typeof modes;
type Feature = { feature_key: string; mode: Mode; available: boolean };
type Organization = { organization_id: string; name: string | null };
type Grant = {
  feature_key: string;
  organization_id: string;
  starts_at: string;
  expires_at: string | null;
  revoked_at: string | null;
};
type AuditEntry = {
  id: string;
  feature_key: string;
  organization_id: string | null;
  action: keyof typeof auditActions;
  actor_user_id: string | null;
  reason: string;
  created_at: string;
  previous_state?: { mode?: Mode } | null;
  new_state?: { mode?: Mode; expires_at?: string | null } | null;
};

type Snapshot = {
  plans_globally_enabled: boolean;
  features: Feature[];
  organizations: Organization[];
  grants: Grant[];
  audit: AuditEntry[];
};
type Change = { mode: Mode } | { organization: Organization; enabled: boolean };

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const selectClass = 'h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm [color-scheme:dark] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const invalidExpiry = 'Choisissez une date d’expiration dans le futur.';

function nameOfOrganization(organization: Organization) {
  return organization.name || 'Entreprise sans nom';
}

function formatDate(value: string) {
  return dateFormat.format(new Date(value));
}

function grantStatus(grant: Grant | undefined, now: number) {
  if (!grant) return 'Aucun droit enregistré';
  if (grant.revoked_at) return 'Droit révoqué';
  if (grant.expires_at && Date.parse(grant.expires_at) <= now) return 'Droit expiré';
  if (Date.parse(grant.starts_at) > now) return 'Droit à venir';
  return 'Droit accordé';
}

export default function BetaAccessPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [featureKey, setFeatureKey] = useState('plans_metres');
  const [organizationId, setOrganizationId] = useState('');
  const [pending, setPending] = useState<Change | null>(null);
  const [modeDraft, setModeDraft] = useState<Mode | null>(null);
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const settingsTitle = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const { data, error } = await supabase.rpc('list_beta_access_admin');
      if (error || !data || typeof data.plans_globally_enabled !== 'boolean' ||
          !Array.isArray(data.features) || !Array.isArray(data.organizations) ||
          !Array.isArray(data.grants) || !Array.isArray(data.audit)) {
        throw new Error('Invalid beta access response');
      }
      setSnapshot(data);
      setModeDraft(null);
      setNow(Date.now());
    } catch {
      setSnapshot(null);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const feature = snapshot?.features.find(item => item.feature_key === featureKey) ?? snapshot?.features[0];
  const organization = snapshot?.organizations.find(item => item.organization_id === organizationId);
  const grant = snapshot?.grants.find(item => item.feature_key === feature?.feature_key && item.organization_id === organizationId);
  const status = grantStatus(grant, now);
  const canRevoke = grant !== undefined && !grant.revoked_at && (!grant.expires_at || Date.parse(grant.expires_at) > now);
  const featureName = feature && (featureNames[feature.feature_key] ?? feature.feature_key);
  const nextMode = modeDraft ?? feature?.mode ?? 'closed';

  function prepareChange(change: Change, button: HTMLButtonElement) {
    returnFocus.current = button;
    setReason('');
    setExpiresAt('');
    setSaveError('');
    setNotice('');
    setPending(change);
  }

  async function saveChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pending || !feature?.available || saving || !reason.trim()) return;

    const expiry = expiresAt ? new Date(expiresAt) : null;
    if (expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now())) {
      setSaveError(invalidExpiry);
      return;
    }

    setSaving(true);
    setSaveError('');
    const args = { p_feature_key: feature.feature_key, p_reason: reason.trim() };

    try {
      const { error } = 'mode' in pending
        ? await supabase.rpc('set_beta_feature_mode_admin', { ...args, p_mode: pending.mode })
        : await supabase.rpc('set_beta_organization_access_admin', {
          ...args,
          p_organization_id: pending.organization.organization_id,
          p_enabled: pending.enabled,
          p_expires_at: expiry?.toISOString() ?? null,
        });
      if (error) throw error;

      setPending(null);
      setNotice('Modification enregistrée.');
      await load();
    } catch {
      setSaveError('Impossible de confirmer la modification. Consultez l’état des accès avant de réessayer.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Contrôlez l’ouverture de chaque capacité et les droits des entreprises pilotes.</p>
        <Button variant="outline" className="gap-2" disabled={loading || saving} onClick={() => { setNotice(''); void load(); }}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Actualiser
        </Button>
      </div>
      {notice && <p role="status" className="text-sm font-medium">{notice}</p>}
      {loading && <p role="status" className="text-sm text-muted-foreground">Chargement des accès…</p>}
      {loadError && <p role="alert" className="text-sm text-destructive">Impossible de charger les accès bêta. Actualisez pour réessayer.</p>}
      {snapshot && <>
        {!snapshot.plans_globally_enabled && <p className="rounded-lg border bg-muted p-3 text-sm">
          Plans &amp; Métrés est à l’arrêt au niveau global. Les réglages ci-dessous restent enregistrés et les accès sont suspendus.
        </p>}
        <section aria-labelledby="beta-capabilities" className="space-y-3">
          <h2 id="beta-capabilities" className="text-lg font-semibold">Capacités</h2>
          {!snapshot.features.length && <p className="text-sm text-muted-foreground">Aucune capacité configurée.</p>}
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {snapshot.features.map(item => (
              <li key={item.feature_key} className="min-w-0">
                <button
                  type="button"
                  aria-pressed={feature?.feature_key === item.feature_key}
                  onClick={() => { setFeatureKey(item.feature_key); setModeDraft(null); }}
                  className={cn('flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border bg-card p-3 text-left text-sm font-medium hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    feature?.feature_key === item.feature_key && 'border-primary bg-primary/5')}
                >
                  <span>{featureNames[item.feature_key] ?? item.feature_key}</span>
                  {item.available ? <Badge variant={item.mode === 'closed' ? 'outline' : 'secondary'} className="shrink-0">{modes[item.mode].label}</Badge>
                    : <Badge variant="outline" className="shrink-0 gap-1"><LockKeyhole className="h-3 w-3" aria-hidden="true" /> Verrouillée</Badge>}
                </button>
              </li>
            ))}
          </ul>
        </section>

        {feature && <Card key={feature.feature_key} aria-busy={loading}>
          <CardHeader>
            <h2 ref={settingsTitle} tabIndex={-1} className="text-xl font-semibold">{featureName}</h2>
            <CardDescription>{feature.available ? modes[feature.mode].description : 'Capacité indisponible pour les entreprises.'}</CardDescription>
            {feature.available && feature.feature_key !== 'plans_metres' && <CardDescription>
              Cette capacité requiert aussi un accès à Plans &amp; Métrés.
            </CardDescription>}
          </CardHeader>
          {feature.available && <CardContent className="grid gap-6 md:grid-cols-2">
            <section aria-labelledby="beta-mode-title" className="min-w-0 space-y-3">
              <h3 id="beta-mode-title" className="font-medium">Mode d’ouverture</h3>
              <p className="text-sm text-muted-foreground">Mode actuel · {modes[feature.mode].label}</p>
              <div className="space-y-2">
                <Label htmlFor="beta-mode">Nouveau mode</Label>
                <select id="beta-mode" className={selectClass} value={nextMode} disabled={loading || saving} onChange={event => setModeDraft(event.target.value as Mode)}>
                  {Object.entries(modes).map(([value, mode]) => <option key={value} value={value}>{mode.label}</option>)}
                </select>
              </div>
              <Button variant="outline" disabled={loading || saving || nextMode === feature.mode} onClick={event => prepareChange({ mode: nextMode }, event.currentTarget)}>
                Modifier le mode
              </Button>
            </section>
            <section aria-labelledby="beta-organization-title" className="min-w-0 space-y-3">
              <h3 id="beta-organization-title" className="font-medium">Droit pilote de l’entreprise</h3>
              {!snapshot.organizations.length ? <p className="text-sm text-muted-foreground">Aucune entreprise disponible.</p> : <>
                <div className="space-y-2">
                  <Label htmlFor="beta-organization">Entreprise</Label>
                  <select id="beta-organization" className={selectClass} value={organizationId} disabled={loading || saving} onChange={event => setOrganizationId(event.target.value)}>
                    <option value="">Sélectionner une entreprise</option>
                    {snapshot.organizations.map(item => <option key={item.organization_id} value={item.organization_id}>
                      {nameOfOrganization(item)} · {item.organization_id.slice(0, 8)}
                    </option>)}
                  </select>
                </div>
                {organization && <>
                  <div className="space-y-1 text-sm" aria-live="polite">
                    <p className="font-medium">{status}</p>
                    {grant && <p className="text-muted-foreground">
                      {grant.revoked_at ? `Révoqué le ${formatDate(grant.revoked_at)}`
                        : grant.expires_at ? `Expiration le ${formatDate(grant.expires_at)}` : 'Sans date d’expiration'}
                    </p>}
                  </div>
                  <Button variant={canRevoke ? 'danger' : 'primary'} disabled={loading || saving} onClick={event => prepareChange({ organization, enabled: !canRevoke }, event.currentTarget)}>
                    {canRevoke ? 'Révoquer le droit pilote' : 'Accorder le droit pilote'}
                  </Button>
                </>}
              </>}
            </section>
          </CardContent>}
        </Card>}

        <section className="space-y-3" aria-labelledby="beta-audit-title">
          <h2 id="beta-audit-title" className="text-lg font-semibold">Dernières modifications</h2>
          {!snapshot.audit.length ? <p className="text-sm text-muted-foreground">Aucune modification enregistrée.</p> : (
            <ol className="divide-y rounded-lg border bg-card">
              {snapshot.audit.map(entry => {
                const target = snapshot.organizations.find(item => item.organization_id === entry.organization_id);
                return (
                  <li key={entry.id} className="space-y-1 p-4 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <p className="font-medium">{auditActions[entry.action]} · {featureNames[entry.feature_key] ?? entry.feature_key}</p>
                      <time className="shrink-0 text-muted-foreground" dateTime={entry.created_at}>{formatDate(entry.created_at)}</time>
                    </div>
                    {entry.organization_id && <p className="break-words text-muted-foreground">{target ? nameOfOrganization(target) : entry.organization_id}</p>}
                    {entry.previous_state?.mode && entry.new_state?.mode && <p className="text-muted-foreground">{modes[entry.previous_state.mode].label} → {modes[entry.new_state.mode].label}</p>}
                    {entry.action === 'access_granted' && entry.new_state && <p className="text-muted-foreground">
                      {entry.new_state.expires_at ? `Expiration prévue le ${formatDate(entry.new_state.expires_at)}` : 'Sans date d’expiration prévue'}
                    </p>}
                    <p className="whitespace-pre-wrap break-words">{entry.reason}</p>
                    {entry.actor_user_id && <p className="break-all text-xs text-muted-foreground">Auteur · {entry.actor_user_id}</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </>}

      <Dialog open={pending !== null} onOpenChange={open => { if (!open && !saving) setPending(null); }}>
        {pending && <DialogContent
          className="max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] overflow-y-auto rounded-lg"
          onCloseAutoFocus={event => {
            event.preventDefault();
            const button = returnFocus.current;
            if (button?.isConnected && !button.disabled) button.focus();
            else settingsTitle.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{'mode' in pending ? 'Modifier le mode d’ouverture' : pending.enabled ? 'Accorder le droit pilote' : 'Révoquer le droit pilote'}</DialogTitle>
            <DialogDescription className="break-words">
              {'mode' in pending
                ? `${featureName} passera en mode ${modes[pending.mode].label.toLowerCase()}. ${modes[pending.mode].description}`
                : `${featureName} · ${nameOfOrganization(pending.organization)} · ${pending.organization.organization_id.slice(0, 8)}`}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveChange} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="beta-reason">Motif du changement</Label>
              <Textarea id="beta-reason" required maxLength={500} disabled={saving} value={reason} onChange={event => setReason(event.target.value)} />
            </div>
            {'organization' in pending && pending.enabled && <div className="space-y-2">
              <Label htmlFor="beta-expiry">Expiration (facultative)</Label>
              <Input
                type="datetime-local"
                id="beta-expiry"
                className="[color-scheme:dark]"
                aria-describedby={saveError === invalidExpiry ? 'beta-expiry-help beta-save-error' : 'beta-expiry-help'}
                aria-invalid={saveError === invalidExpiry}
                disabled={saving}
                value={expiresAt}
                onChange={event => { setExpiresAt(event.target.value); setSaveError(''); }}
              />
              <p id="beta-expiry-help" className="text-sm text-muted-foreground">Heure locale du navigateur. Sans date, le droit dure jusqu’à sa révocation.</p>
            </div>}
            {saveError && <p id="beta-save-error" role="alert" className="text-sm text-destructive">{saveError}</p>}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={() => setPending(null)}>Annuler</Button>
              <Button type="submit" variant={'organization' in pending && !pending.enabled ? 'danger' : 'primary'} disabled={saving || !reason.trim()}>
                {saving ? 'Enregistrement…' : 'Confirmer'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>}
      </Dialog>
    </div>
  );
}
