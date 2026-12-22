'use client';

import { useCallback, useEffect, useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/lib/supabase';

interface AccessRow {
  user_id: string;
  email: string | null;
  member_role: string;
  allowed: boolean;
  granted_at: string | null;
}

const roles: Record<string, string> = { owner: 'Dirigeant', admin: 'Administrateur', member: 'Collaborateur' };

function OrganizationAccess({ organizationId }: { organizationId: string }) {
  const [rows, setRows] = useState<AccessRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('Chargement des accès…');

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('list_internal_cost_access', { p_organization_id: organizationId });
    if (error) throw error;
    setRows((data || []) as AccessRow[]);
  }, [organizationId]);

  useEffect(() => {
    let current = true;
    void load().then(() => { if (current) setMessage(''); })
      .catch(() => { if (current) setMessage('Les accès sont indisponibles pour le moment.'); });
    return () => { current = false; };
  }, [load]);

  async function change(row: AccessRow, allowed: boolean) {
    setBusy(row.user_id);
    setMessage('');
    try {
      const { error } = await supabase.rpc('set_internal_cost_access', {
        p_organization_id: organizationId, p_user_id: row.user_id, p_allowed: allowed,
      });
      if (error) throw error;
      setRows((current) => current?.map((entry) => entry.user_id === row.user_id ? { ...entry, allowed, granted_at: null } : entry) ?? null);
      setMessage(allowed ? `Accès accordé à ${row.email}.` : `Accès retiré à ${row.email}.`);
      // The change is saved: a failed refresh only leaves the date out.
      await load().catch(() => undefined);
    } catch {
      // The answer may have been lost after the change: the server says what holds now.
      const refreshed = await load().then(() => true, () => false);
      setMessage(refreshed ? 'La modification n’a pas été confirmée. La liste montre l’accès en vigueur.'
        : 'Modification non confirmée. Rechargez la page pour vérifier l’accès en vigueur.');
    } finally {
      setBusy(null);
    }
  }

  return <div className="space-y-3">
    <ul className="divide-y divide-slate-700 rounded-lg border border-slate-700">
      {rows?.map((row) => {
        const manager = row.member_role !== 'member';
        const id = `cost-access-${organizationId}-${row.user_id}`;
        return <li key={row.user_id} className="flex min-h-11 items-center justify-between gap-3 p-3">
          <label htmlFor={manager ? undefined : id} className="min-w-0">
            <span className="block break-all text-sm text-white">{row.email || 'Adresse non communiquée'}</span>
            <span className="block text-xs text-slate-400">{roles[row.member_role] ?? row.member_role}{row.granted_at ? ` · accordé le ${new Date(row.granted_at).toLocaleDateString('fr-FR')}` : ''}</span>
          </label>
          {manager ? <span className="shrink-0 text-xs text-emerald-300">Toujours autorisé</span>
            : <Switch id={id} checked={row.allowed} disabled={busy !== null} onCheckedChange={(allowed) => void change(row, allowed)} />}
        </li>;
      })}
    </ul>
    <p role="status" className="text-sm text-slate-300">{message}</p>
  </div>;
}

/** Named access to internal costs. The database checks the role again on every read and change. */
export default function InternalCostAccess({ userId }: { userId: string }) {
  const [organizations, setOrganizations] = useState<Array<{ id: string; name: string }>>([]);
  const [message, setMessage] = useState('Chargement des entreprises…');

  useEffect(() => {
    let current = true;
    async function load() {
      const memberships = await supabase.from('organization_members').select('organization_id')
        .eq('user_id', userId).in('role', ['owner', 'admin']);
      if (memberships.error) throw memberships.error;
      const ids = (memberships.data || []).map((row) => row.organization_id);
      if (!ids.length) { if (current) setMessage('Seul un responsable de l’entreprise peut gérer ces accès.'); return; }
      const result = await supabase.from('organizations').select('id,name').in('id', ids).order('name');
      if (result.error) throw result.error;
      if (current) { setOrganizations(result.data); setMessage(''); }
    }
    void load().catch(() => { if (current) setMessage('Les accès sont indisponibles pour le moment.'); });
    return () => { current = false; };
  }, [userId]);

  return <section className="space-y-5 rounded-xl border border-slate-700 bg-slate-900 p-4 sm:p-6">
    <div><h2 className="text-xl font-semibold text-white">Accès aux coûts et à la rentabilité</h2>
      <p className="mt-1 text-sm text-slate-300">Coûts internes, déboursés et marges sont réservés aux dirigeants et aux administrateurs. Vous pouvez les ouvrir en lecture à un collaborateur, et retirer cet accès à tout moment.</p></div>
    {message && <p role="status" className="text-sm text-slate-300">{message}</p>}
    {organizations.map((organization) => <div key={organization.id} className="space-y-2">
      <h3 className="text-sm font-semibold text-slate-200">{organization.name}</h3>
      <OrganizationAccess organizationId={organization.id} />
    </div>)}
  </section>;
}
