'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';

const fields = [
  ['name', 'Nom ou raison sociale'],
  ['company_address', 'Adresse de l’entreprise'],
  ['company_phone', 'Téléphone'],
  ['company_website', 'Site web'],
  ['company_vat_number', 'Numéro de TVA, si applicable'],
  ['company_legal_details', 'Mentions légales'],
  ['company_insurance_details', 'Assurance et couverture géographique, si applicables'],
  ['company_logo_url', 'Adresse HTTPS du logo'],
  ['brand_color', 'Couleur du document (ex. #246080)'],
  ['quote_payment_terms', 'Conditions de règlement'],
  ['quote_special_conditions', 'Conditions particulières'],
] as const;
type Field = typeof fields[number][0];
type Organization = { id: string; updated_at: string } & Record<Field, string | null>;
const columns = 'id,updated_at,name,company_address,company_phone,company_website,company_vat_number,company_legal_details,company_insurance_details,company_logo_url,brand_color,quote_payment_terms,quote_special_conditions';
const multiline = new Set<Field>(['company_address', 'company_legal_details', 'company_insurance_details', 'quote_payment_terms', 'quote_special_conditions']);

function DocumentForm({ organization, onSave }: { organization: Organization; onSave: (value: Organization) => void }) {
  const [values, setValues] = useState(organization);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!values.name?.trim()) { setStatus('Saisissez le nom de l’entreprise.'); return; }
    const patch = Object.fromEntries(fields.map(([key]) => [key, values[key]?.trim() || null]));
    if (patch.company_logo_url) {
      try {
        const url = new URL(patch.company_logo_url);
        if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
      } catch { setStatus('Saisissez une adresse HTTPS publique pour le logo.'); return; }
    }
    if (patch.brand_color && !/^#[0-9a-f]{6}$/i.test(patch.brand_color)) {
      setStatus('Saisissez une couleur au format #RRGGBB.'); return;
    }
    setSaving(true);
    setStatus('');
    try {
      const { data, error } = await supabase.from('organizations')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', organization.id).eq('updated_at', organization.updated_at)
        .select(columns).maybeSingle();
      if (error || !data) {
        setStatus('Enregistrement impossible. Vérifiez vos droits ou rechargez les dernières modifications.');
        return;
      }
      onSave(data);
      setStatus('Réglages du devis enregistrés.');
    } catch { setStatus('Connexion interrompue. Vos saisies restent disponibles.'); }
    finally { setSaving(false); }
  }
  return <form onSubmit={save} className="space-y-5">
    <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
      {fields.map(([key, label]) => {
        const common = { id: 'document-' + key, value: values[key] || '', maxLength: multiline.has(key) ? 4000 : 500,
          className: 'mt-1.5 border-slate-600 bg-slate-950 text-white',
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            setValues({ ...values, [key]: event.target.value }); setStatus('');
          },
        };
        return <label key={key} htmlFor={common.id} className={'text-sm text-slate-200 ' + (multiline.has(key) ? 'sm:col-span-2' : '')}>
          {label}
          {multiline.has(key) ? <Textarea {...common} rows={2} /> : <Input {...common} required={key === 'name'} />}
        </label>;
      })}
    </fieldset>
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer la présentation'}</Button>
      <span role="status" className="text-sm text-slate-300">{status}</span>
    </div>
  </form>;
}

export default function QuoteDocumentSettings({ userId }: { userId: string }) {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selected, setSelected] = useState('');
  const [message, setMessage] = useState('Chargement des entreprises…');
  useEffect(() => {
    let current = true;
    async function load() {
      const { data: memberships, error } = await supabase.from('organization_members')
        .select('organization_id').eq('user_id', userId).in('role', ['owner', 'admin']);
      if (error) throw error;
      const ids = (memberships || []).map(row => row.organization_id);
      if (!ids.length) { if (current) setMessage('Un responsable de votre entreprise peut personnaliser les documents.'); return; }
      const result = await supabase.from('organizations').select(columns).in('id', ids).order('name');
      if (result.error) throw result.error;
      if (current) {
        setOrganizations(result.data);
        setSelected(result.data[0]?.id || '');
        setMessage(result.data.length ? '' : 'Aucune entreprise disponible.');
      }
    }
    void load().catch(() => { if (current) setMessage('Les réglages de présentation sont indisponibles sur cet environnement.'); });
    return () => { current = false; };
  }, [userId]);
  const organization = organizations.find(row => row.id === selected);
  return <section className="space-y-5 rounded-xl border border-slate-700 bg-slate-900 p-4 sm:p-6">
    <div><h2 className="text-xl font-semibold text-white">Présentation des devis</h2>
      <p className="mt-1 text-sm text-slate-300">Ces informations figurent sur les documents commerciaux de votre entreprise.</p></div>
    {message && <p role="status" className="text-sm text-slate-300">{message}</p>}
    {organizations.length > 1 && <label className="block text-sm text-slate-200">Entreprise
      <select value={selected} onChange={event => setSelected(event.target.value)} className="ml-3 rounded border border-slate-600 bg-slate-950 p-2">
        {organizations.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>
    </label>}
    {organization && <DocumentForm key={organization.id} organization={organization}
      onSave={saved => setOrganizations(rows => rows.map(row => row.id === saved.id ? saved : row))} />}
  </section>;
}
