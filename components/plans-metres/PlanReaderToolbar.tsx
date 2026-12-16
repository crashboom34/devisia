'use client';

import {
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
  ScanSearch,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PlanRotation, PlanViewTransform } from '@/lib/plans-metres/view-transform';

interface Props {
  view: PlanViewTransform;
  overlaysVisible: boolean;
  fullscreen: boolean;
  suggestedRotation?: PlanRotation;
  onRotate: (direction: -1 | 1) => void;
  onZoom: (factor: number) => void;
  onReset: () => void;
  onToggleOverlays: () => void;
  onToggleFullscreen: () => void;
  onApplySuggestion: () => void;
}

export function PlanReaderToolbar({
  view,
  overlaysVisible,
  fullscreen,
  suggestedRotation,
  onRotate,
  onZoom,
  onReset,
  onToggleOverlays,
  onToggleFullscreen,
  onApplySuggestion,
}: Props) {
  return (
    <div className="space-y-2 border-b border-slate-800 bg-slate-950/60 p-2" aria-label="Affichage du plan">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <Button type="button" variant="ghost" size="icon" aria-label="Tourner de 90 degrés à gauche" onClick={() => onRotate(-1)}>
          <RotateCcw className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label="Tourner de 90 degrés à droite" onClick={() => onRotate(1)}>
          <RotateCw className="h-4 w-4" />
        </Button>
        <span className="min-w-20 text-center text-xs tabular-nums text-slate-300">{view.rotation}° · {Math.round(view.zoom * 100)} %</span>
        <Button type="button" variant="ghost" size="icon" aria-label="Réduire le plan" onClick={() => onZoom(0.8)}>
          <ZoomOut className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label="Agrandir le plan" onClick={() => onZoom(1.25)}>
          <ZoomIn className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onReset}>Recentrer</Button>
        <Button type="button" variant={overlaysVisible ? 'secondary' : 'ghost'} size="sm" aria-pressed={overlaysVisible} onClick={onToggleOverlays}>
          <ScanSearch className="h-4 w-4" />Contours et cotes
        </Button>
        <Button type="button" variant="ghost" size="icon" className="ml-auto" aria-label={fullscreen ? 'Quitter le plein écran' : 'Afficher le plan en plein écran'} onClick={onToggleFullscreen}>
          {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </Button>
      </div>
      {suggestedRotation !== undefined && suggestedRotation !== view.rotation && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-cyan-500/25 bg-cyan-500/5 px-2.5 py-2 text-xs text-cyan-100" role="status">
          <span>Orientation proposée : {suggestedRotation}° pour mieux utiliser l’espace. La mesure source reste inchangée.</span>
          <Button type="button" variant="outline" size="xs" onClick={onApplySuggestion}>Appliquer</Button>
        </div>
      )}
    </div>
  );
}
