import type { ReactNode } from 'react';
import { AlertCircle, Check, Clock3, LockKeyhole, Minus, ShieldCheck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { durationLabels, formatParis, type Duration, type Period, type PeriodFields } from './commercial-access';

export const selectClass = 'h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm [color-scheme:dark] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
export const surfaceClass = 'min-w-0 rounded-xl border border-border bg-card';

export function SectionTitle({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h2>
        {description && <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  const Icon = error ? AlertCircle : ShieldCheck;
  return (
    <p
      role={error ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm',
        error ? 'border-red-400/30 bg-red-400/10 text-red-200' : 'border-cyan-400/25 bg-cyan-400/10 text-cyan-100',
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

export function Chip({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'positive' | 'warning' }) {
  return (
    <span className={cn(
      'inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium',
      tone === 'positive' && 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200',
      tone === 'warning' && 'border-amber-400/30 bg-amber-400/10 text-amber-200',
      tone === 'default' && 'border-border bg-muted/50 text-muted-foreground',
    )}>{children}</span>
  );
}

export function Availability({ enabled, locked }: { enabled: boolean; locked?: boolean }) {
  if (locked) return <Chip><LockKeyhole className="h-3 w-3" aria-hidden="true" /> Verrouillée</Chip>;
  return enabled
    ? <Chip tone="positive"><Check className="h-3 w-3" aria-hidden="true" /> Autorisé</Chip>
    : <Chip><Minus className="h-3 w-3" aria-hidden="true" /> Refusé</Chip>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

export function PeriodEditor({
  value, onChange, id, disabled,
}: {
  value: PeriodFields;
  onChange: (value: PeriodFields) => void;
  id: string;
  disabled: boolean;
}) {
  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-3" disabled={disabled}>
      <legend className="flex items-center gap-2 px-1 text-sm font-medium">
        <Clock3 className="h-4 w-4 text-cyan-300" aria-hidden="true" />
        Période de validité
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={id + '-start-mode'}>Début</Label>
          <select
            id={id + '-start-mode'}
            className={selectClass}
            value={value.scheduled ? 'scheduled' : 'now'}
            onChange={event => onChange({ ...value, scheduled: event.target.value === 'scheduled' })}
          >
            <option value="now">Dès la confirmation</option>
            <option value="scheduled">Date de début personnalisée</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={id + '-duration'}>Durée</Label>
          <select
            id={id + '-duration'}
            className={selectClass}
            value={value.duration}
            onChange={event => onChange({ ...value, duration: event.target.value as Duration })}
          >
            {(Object.keys(durationLabels) as Duration[]).map(duration => (
              <option key={duration} value={duration}>{durationLabels[duration]}</option>
            ))}
          </select>
        </div>
        {value.scheduled && <div className="space-y-1.5">
          <Label htmlFor={id + '-starts'}>Date de début (Paris)</Label>
          <Input id={id + '-starts'} className="min-w-0 [color-scheme:dark]" type="datetime-local" value={value.starts} required onChange={event => onChange({ ...value, starts: event.target.value })} />
        </div>}
        {value.duration === 'custom' && <div className="space-y-1.5">
          <Label htmlFor={id + '-ends'}>Date de fin (Paris)</Label>
          <Input id={id + '-ends'} className="min-w-0 [color-scheme:dark]" type="datetime-local" value={value.ends} required onChange={event => onChange({ ...value, ends: event.target.value })} />
        </div>}
      </div>
    </fieldset>
  );
}

export function PeriodSummary({ period }: { period: Period }) {
  return (
    <span>
      {period.starts_at ? 'Début le ' + formatParis(period.starts_at) : 'Dès la confirmation'}
      {period.expires_at ? ' · fin le ' + formatParis(period.expires_at) : ' · sans expiration'}
    </span>
  );
}

export function SelectionInput({
  label, checked, onChange, disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return <label className="flex min-w-0 items-center gap-2 rounded-md p-2 text-sm hover:bg-muted/50">
    <input
      className="h-4 w-4 shrink-0 accent-cyan-400"
      type="checkbox"
      disabled={disabled}
      checked={checked}
      onChange={event => onChange(event.target.checked)}
    />
    <span className="min-w-0 break-words">{label}</span>
  </label>;
}

export function toggleSelection<T>(list: T[], key: T, checked: boolean) {
  return checked ? [...list, key] : list.filter(item => item !== key);
}
