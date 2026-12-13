import { Fragment, useState } from 'react';
import { ArrowRight, LockKeyhole, Search, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { Chip, EmptyState, SectionTitle, selectClass, surfaceClass, toggleSelection } from './CommercialControls';
import {
  groupFeatures,
  modeLabels,
  nameOfFeature,
  type CommercialChange,
  type Feature,
  type MatrixChange,
  type Snapshot,
} from './commercial-access';

const keyOf = (feature: string, tier: string) => feature + ':' + tier;

export default function CommercialMatrix({
  snapshot, onReview, busy,
}: {
  snapshot: Snapshot;
  onReview: (change: CommercialChange) => void;
  busy: boolean;
}) {
  const { features, tiers, matrix } = snapshot;
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [draft, setDraft] = useState<Record<string, MatrixChange>>({});
  const [bulkTier, setBulkTier] = useState(tiers[0]?.name ?? '');
  const [grandfather, setGrandfather] = useState(true);

  const changed = Object.values(draft);
  const hasRemoval = changed.some(entry => !entry.enabled);
  const search = query.trim().toLocaleLowerCase('fr');
  const displayed = features.filter(feature => [feature.name, feature.description, feature.feature_key, feature.category]
    .some(term => term.toLocaleLowerCase('fr').includes(search)));
  const groups = groupFeatures(displayed);
  const standardByKey = new Map(matrix.map(cell => [keyOf(cell.feature_key, cell.tier), cell]));

  function changeCells(keys: string[], tier: string, enabled: boolean) {
    setDraft(current => {
      const next = { ...current };
      for (const feature_key of keys) {
        const key = keyOf(feature_key, tier);
        if ((standardByKey.get(key)?.enabled ?? false) === enabled) {
          delete next[key];
        } else {
          next[key] = { feature_key, tier, enabled };
        }
      }
      return next;
    });
  }

  return (
    <section className="space-y-5">
      <SectionTitle title="Offres et catalogue" description="Les coches indiquent les droits prévus par offre. Une fonctionnalité verrouillée ou sans ses prérequis reste inaccessible, même si elle est cochée." />

      <div className={cn(surfaceClass, 'space-y-3 p-3 sm:p-4')}>
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="w-full space-y-1.5 md:max-w-xs">
            <Label htmlFor="commercial-feature-search">Rechercher une fonctionnalité</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input id="commercial-feature-search" className="pl-9" value={query} onChange={event => setQuery(event.target.value)} />
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(8rem,1fr)_auto_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="commercial-bulk-tier">Offre pour la sélection</Label>
              <select id="commercial-bulk-tier" className={selectClass} value={bulkTier} onChange={event => setBulkTier(event.target.value)}>
                {tiers.map(tier => <option key={tier.name} value={tier.name}>{tier.display_name}</option>)}
              </select>
            </div>
            <Button className="px-3" variant="outline" type="button" disabled={busy || !selected.length || !bulkTier} onClick={() => changeCells(selected, bulkTier, true)}>
              Inclure la sélection
            </Button>
            <Button className="px-3" variant="secondary" type="button" disabled={busy || !selected.length || !bulkTier} onClick={() => changeCells(selected, bulkTier, false)}>
              Retirer la sélection
            </Button>
          </div>
        </div>
        {selected.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{selected.length} sélectionnée{selected.length > 1 ? 's' : ''}</span>
          <Button size="xs" variant="ghost" type="button" onClick={() => setSelected([])}>Désélectionner</Button>
        </div>}
      </div>

      {groups.size === 0 ? <EmptyState>Aucune fonctionnalité trouvée.</EmptyState> : (
        <div className={cn(surfaceClass, 'overflow-hidden')}>
          <table className="w-full table-fixed border-collapse text-sm" aria-label="Matrice des abonnements">
            <colgroup><col className="w-[46%] sm:w-[52%]" />{tiers.map(tier => <col key={tier.name} />)}</colgroup>
            <thead className="border-b border-border bg-muted/50">
              <tr>
                <th scope="col" className="p-3 text-left font-semibold">Fonctionnalité</th>
                {tiers.map(tier => <th key={tier.name} scope="col" className="px-1 py-3 text-center text-xs font-semibold sm:text-sm">{tier.display_name}</th>)}
              </tr>
            </thead>
            {Array.from(groups.entries()).map(([category, group]) => (
              <tbody key={category}>
                <tr className="border-y border-border bg-background/70">
                  <th scope="rowgroup" colSpan={tiers.length + 1} className="px-3 py-2.5 text-left text-xs font-semibold text-cyan-200 sm:px-4">{category}</th>
                </tr>
                {group.map(feature => {
                  const editable = feature.available && feature.editable;
                  const rowLabel = feature.name;
                  return <Fragment key={feature.feature_key}>
                    <tr className="border-t border-border/70">
                      <th scope="row" className="min-w-0 px-3 py-3 text-left font-medium sm:px-4">
                        <div className="flex min-w-0 items-start gap-2">
                          {editable && <input
                            type="checkbox"
                            aria-label={'Sélectionner ' + rowLabel}
                            className="mt-1 h-4 w-4 shrink-0 accent-cyan-400"
                            checked={selected.includes(feature.feature_key)}
                            onChange={event => setSelected(current => toggleSelection(current, feature.feature_key, event.target.checked))}
                          />}
                          {!feature.available && <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Verrouillée" />}
                          <span className="min-w-0 break-words leading-5">{rowLabel}</span>
                        </div>
                      </th>
                      {tiers.map(tier => {
                        const key = keyOf(feature.feature_key, tier.name);
                        const value = draft[key];
                        const checked = value?.enabled ?? standardByKey.get(key)?.enabled ?? false;
                        return <td key={tier.name} className="p-0 text-center">
                          <label className={cn(
                            'inline-flex min-h-[44px] min-w-[36px] items-center justify-center rounded-lg sm:min-w-[44px]',
                            editable && 'cursor-pointer hover:bg-muted/70',
                            value && 'bg-cyan-400/15 ring-1 ring-inset ring-cyan-400/40',
                          )}>
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-cyan-400 disabled:opacity-50"
                              aria-label={rowLabel + ' · ' + tier.display_name}
                              checked={checked}
                              disabled={busy || !editable}
                              onChange={event => changeCells([feature.feature_key], tier.name, event.target.checked)}
                            />
                          </label>
                        </td>;
                      })}
                    </tr>
                    <tr>
                      <td colSpan={tiers.length + 1} className="px-3 pb-2 sm:px-4">
                        <FeatureDetails
                          feature={feature}
                          snapshot={snapshot}
                          busy={busy}
                          pendingMatrix={changed.length > 0}
                          onReview={onReview}
                        />
                      </td>
                    </tr>
                  </Fragment>;
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}

      {changed.length > 0 && <div className={cn(surfaceClass, 'sticky bottom-2 z-10 space-y-3 border-cyan-400/30 p-3 shadow-lg shadow-black/40 sm:p-4')}>
        {hasRemoval && <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-cyan-400" checked={grandfather} onChange={event => setGrandfather(event.target.checked)} />
          <span>
            <strong className="font-medium">Maintenir les droits acquis</strong>
            <span className="mt-1 block text-xs text-muted-foreground">Les entreprises déjà abonnées conservent les fonctionnalités retirées de leur offre.</span>
          </span>
        </label>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm font-medium">{changed.length} changement{changed.length > 1 ? 's' : ''} à confirmer</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" type="button" onClick={() => setDraft({})} disabled={busy}>Annuler le brouillon</Button>
            <Button variant="outline" type="button" disabled={busy} onClick={() => onReview({ type: 'matrix', entries: changed, grandfather })}>
              Examiner l’impact <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>}
    </section>
  );
}

function FeatureDetails({
  feature, snapshot, busy, pendingMatrix, onReview,
}: {
  feature: Feature;
  snapshot: Snapshot;
  busy: boolean;
  pendingMatrix: boolean;
  onReview: (change: CommercialChange) => void;
}) {
  const [mode, setMode] = useState(feature.mode);
  const limits = snapshot.matrix.filter(cell => cell.feature_key === feature.feature_key && cell.limits && Object.keys(cell.limits).length);
  return (
    <details className="group rounded-lg border border-transparent text-sm open:border-border open:bg-muted/35">
      <summary className="w-fit cursor-pointer rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-cyan-200">Détails et disponibilité</summary>
      <div className="space-y-2 px-2 pb-3 pt-1 sm:px-3">
        <p className="break-words text-muted-foreground">{feature.description}</p>
        <div className="flex flex-wrap gap-2">
          <Chip tone={feature.available ? 'default' : 'warning'}>{feature.available ? 'Qualifiée' : 'Verrouillée'}</Chip>
          <Chip>{modeLabels[feature.mode]}</Chip>
          {!feature.editable && feature.available && <Chip>Inclus selon les règles existantes</Chip>}
        </div>
        <dl className="space-y-1 break-words text-xs text-muted-foreground">
          <div><dt className="inline font-medium text-foreground">Identifiant</dt><dd className="ml-2 inline font-mono">{feature.feature_key}</dd></div>
          {feature.dependency_keys.length > 0 && <div><dt className="inline font-medium text-foreground">Prérequis</dt><dd className="ml-2 inline">{feature.dependency_keys.map(key => nameOfFeature(snapshot.features, key)).join(" et ")}</dd></div>}
          {feature.terms && <div><dt className="inline font-medium text-foreground">Conditions</dt><dd className="ml-2 inline">{feature.terms}</dd></div>}
          {feature.ai_cost && <div><dt className="inline font-medium text-foreground">Coût IA</dt><dd className="ml-2 inline">{feature.ai_cost}</dd></div>}
          {limits.map(cell => <div key={cell.tier}><dt className="inline font-medium text-foreground">Limites · {snapshot.tiers.find(tier => tier.name === cell.tier)?.display_name ?? cell.tier}</dt><dd className="ml-2 inline">{JSON.stringify(cell.limits)}</dd></div>)}
        </dl>
        {feature.available && feature.editable && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor={'mode-' + feature.feature_key}>Mode d’ouverture · {feature.name}</Label>
              <select id={'mode-' + feature.feature_key} className={selectClass} value={mode} onChange={event => setMode(event.target.value as Feature['mode'])}>
                {(Object.keys(modeLabels) as Feature['mode'][]).map(item => <option key={item} value={item}>{modeLabels[item]}</option>)}
              </select>
            </div>
            <Button
              variant="secondary"
              type="button"
              disabled={busy || mode === feature.mode || pendingMatrix}
              onClick={() => onReview({ type: 'mode', feature_key: feature.feature_key, mode })}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Examiner le changement de mode
            </Button>
            {pendingMatrix && <p className="text-xs text-muted-foreground">Confirmez ou annulez les modifications de la matrice.</p>}
          </div>
        )}
      </div>
    </details>
  );
}
