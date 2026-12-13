'use client';

import { useEffect, useState } from 'react';
import { Check, Gift } from 'lucide-react';
import { getSupabaseClient, supabaseConfiguration } from '@/lib/supabase';
import {
  parisDate, presentAccess, readOffers, tierName, type MyCommercialAccess, type Offers,
} from '@/lib/commercial-subscription';

export function useCommercialOffers() {
  const [offers, setOffers] = useState<Offers | null>(null);
  useEffect(() => {
    if (!supabaseConfiguration.valid) return;
    let active = true;
    void getSupabaseClient().rpc('get_commercial_offers').then(({ data, error }) => {
      if (active && !error) setOffers(readOffers(data));
    });
    return () => { active = false; };
  }, []);
  return offers;
}

type View = { access: MyCommercialAccess; now: number } | 'error' | null;

function useMyAccess() {
  const [view, setView] = useState<View>(null);
  useEffect(() => {
    if (!supabaseConfiguration.valid) return;
    const client = getSupabaseClient();
    let version = 0;
    let user: string | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      if (!user) return;
      clearTimeout(timer);
      const request = ++version;
      const { data, error } = await client.rpc('get_my_commercial_access');
      if (request !== version) return;
      if (error || (data && (!Array.isArray(data.features) || !Array.isArray(data.quota_bonuses)))) {
        setView('error');
        return;
      }
      if (!data?.organization_id) {
        setView(null);
        return;
      }
      const access: MyCommercialAccess = data;
      const now = Date.now();
      setView({ access, now });
      // Revoir aussi les débuts futurs et révocations. Aucune autorisation n'est mise en cache.
      const next = [...access.features, ...access.quota_bonuses].reduce((delay, item) => {
        const ms = item.expires_at ? Date.parse(item.expires_at) - now : 0;
        return ms > 0 ? Math.min(ms + 100, delay) : delay;
      }, 60_000);
      timer = setTimeout(refresh, next);
    };
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (user === session?.user.id && event !== 'SIGNED_IN') return;
      ++version;
      clearTimeout(timer);
      if (user !== session?.user.id) setView(null);
      user = session?.user.id;
      // Sortir du verrou de session du client Supabase avant toute nouvelle requête.
      if (user) timer = setTimeout(refresh, 0);
    });
    window.addEventListener('focus', refresh);
    return () => {
      ++version;
      clearTimeout(timer);
      subscription.unsubscribe();
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return view;
}

function endLabel(date: string | null) {
  return date ? 'jusqu’au ' + parisDate(date) + ' (Paris)' : 'sans date de fin';
}

export function SubscriptionAccess() {
  const view = useMyAccess();
  if (!view) return null;
  if (view === 'error') {
    return <p role="status" className="mx-auto max-w-5xl px-5 pt-6 text-slate-300">
      Vos droits sont momentanément indisponibles. Votre abonnement reste inchangé.
    </p>;
  }
  const { access, now } = view;
  const { included, gifts, bonuses, upgrades } = presentAccess(access, now);
  return (
    <section aria-label="Mon abonnement" className="mx-auto max-w-5xl px-4 pt-8 sm:px-6">
      <div className="rounded-2xl border border-slate-700 bg-brand-darkCard p-5 text-slate-200 sm:p-8">
        <p className="break-words text-sm text-slate-300">Mon abonnement · {access.organization_name || 'Mon entreprise'}</p>
        <h2 className="mt-1 text-2xl font-semibold text-white">
          {access.tier ? 'Offre ' + tierName(access.tier) : 'Aucune offre active'}
        </h2>
        {(gifts.length > 0 || bonuses.length > 0) && (
          <div className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
            <h3 className="flex items-center gap-2 font-semibold text-emerald-300">
              <Gift className="h-5 w-5" aria-hidden /> Vos avantages offerts
            </h3>
            <ul className="mt-2 space-y-1 text-sm leading-6">
              {gifts.map(item => <li key={item.feature_key}><strong>{item.name}</strong> · {endLabel(item.expires_at)}</li>)}
              {bonuses.map((item, index) => <li key={item.key + index}>
                <strong>{item.label} +{item.bonus}</strong> · {endLabel(item.expires_at)}
              </li>)}
            </ul>
            <p className="mt-3 text-sm text-emerald-100">Votre offre et votre tarif restent inchangés à la fin de ces avantages.</p>
          </div>
        )}
        <h3 className="mt-6 font-semibold text-white">Fonctionnalités disponibles</h3>
        <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {included.map(item => <li key={item.feature_key} className="flex items-start gap-2">
            <Check aria-hidden className="h-4 w-4 shrink-0 text-emerald-400" />
            {item.name}{item.source === 'grandfathered' && ' · droit conservé'}
          </li>)}
        </ul>
        {!included.length && <p className="mt-2 text-sm">Aucune autre fonctionnalité active dans le catalogue.</p>}
        {upgrades.length > 0 && (
          <details className="mt-5 border-t border-slate-700 pt-4 text-sm">
            <summary className="cursor-pointer font-medium text-slate-200">Dans les offres supérieures ({upgrades.length})</summary>
            <ul className="mt-3 space-y-2">
              {upgrades.map(item => <li key={item.feature_key} className="flex flex-wrap justify-between gap-2">
                {item.name}<span className="text-slate-300">{item.higher_tiers.map(tierName).join(' · ')}</span>
              </li>)}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}
