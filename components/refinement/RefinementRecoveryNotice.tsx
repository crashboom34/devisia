'use client';

import { Button } from '@/components/ui/button';

interface Props {
  message: string;
  answersSaved: boolean;
  canRetry: boolean;
  disabled: boolean;
  onRetry: () => void;
  onContinue: () => void;
}

export default function RefinementRecoveryNotice({
  message,
  answersSaved,
  canRetry,
  disabled,
  onRetry,
  onContinue,
}: Props) {
  return (
    <div role="status" aria-live="polite" className="space-y-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
      <div>
        {answersSaved && <p className="font-medium text-white">Vos réponses sont enregistrées.</p>}
        <p className={answersSaved ? 'mt-1 text-amber-100/90' : 'text-amber-100/90'}>{message}</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {canRetry && (
          <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onRetry}>
            Reprendre l’analyse
          </Button>
        )}
        <Button type="button" size="sm" disabled={disabled} onClick={onContinue} className="bg-cyan-600 text-white hover:bg-cyan-500">
          Chiffrer avec les informations disponibles
        </Button>
      </div>
    </div>
  );
}
