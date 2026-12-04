import { Search, RefreshCw, Filter } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface FilterBarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  statusFilter?: string;
  onStatusChange?: (value: string) => void;
  onRefresh?: () => void;
  additionalActions?: React.ReactNode;
  statusOptions?: Array<{ value: string; label: string }>;
}

export function FilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Rechercher...',
  statusFilter,
  onStatusChange,
  onRefresh,
  additionalActions,
  statusOptions = [
    { value: 'draft', label: 'Brouillon' }, { value: 'sent', label: 'Envoyé' },
    { value: 'approved', label: 'Approuvé' }, { value: 'rejected', label: 'Rejeté' },
  ],
}: FilterBarProps) {
  return (
    <div className="space-y-2.5 sm:space-y-0 sm:flex sm:flex-row sm:gap-3 mb-4 lg:mb-6 p-3 lg:p-4 bg-slate-900/30 rounded-xl border border-slate-800/50">
      <div className="relative flex-1">
        <Search className="absolute left-3.5 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
        <Input
          type="search"
          aria-label={searchPlaceholder}
          placeholder={searchPlaceholder}
          value={searchValue}
          onChange={(e) => onSearchChange?.(e.target.value)}
          className="pl-10 h-10 lg:h-11 bg-slate-800/50 border-slate-700/50 text-white text-sm placeholder:text-slate-400 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 rounded-lg"
        />
      </div>

      <div className="flex gap-2 flex-wrap">
        {onStatusChange && (
          <Select value={statusFilter} onValueChange={onStatusChange}>
            <SelectTrigger aria-label="Filtrer par statut" className="w-auto min-w-[140px] sm:min-w-[160px] h-10 lg:h-11 bg-slate-800/50 border-slate-700/50 text-white text-sm hover:bg-slate-800 transition-colors">
              <Filter className="h-3.5 w-3.5 mr-1.5" />
              <SelectValue placeholder="Statut" />
            </SelectTrigger>
            <SelectContent className="bg-slate-900 border-slate-700">
              <SelectItem value="all" className="text-white hover:bg-slate-800 focus:bg-slate-800">
                Tous
              </SelectItem>
              {statusOptions.map((option) => (
                <SelectItem key={option.value} value={option.value} className="text-white hover:bg-slate-800 focus:bg-slate-800">
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {onRefresh && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onRefresh}
            aria-label="Actualiser la liste"
            className="h-10 w-10 lg:h-11 lg:w-11 text-slate-400 hover:text-white"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        )}

        {additionalActions && (
          <div className="hidden sm:flex">{additionalActions}</div>
        )}
      </div>
    </div>
  );
}
