import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import RefinementRecoveryNotice from '../components/refinement/RefinementRecoveryNotice';

describe('RefinementRecoveryNotice', () => {
  it('confirme la sauvegarde et propose une reprise explicite ou le chiffrage disponible', () => {
    const html = renderToStaticMarkup(createElement(RefinementRecoveryNotice, {
      message: 'La réponse IA est incomplète.',
      answersSaved: true,
      canRetry: true,
      disabled: false,
      onRetry: vi.fn(),
      onContinue: vi.fn(),
    }));

    expect(html).toContain('Vos réponses sont enregistrées');
    expect(html).toContain('Reprendre l’analyse');
    expect(html).toContain('Chiffrer avec les informations disponibles');
    expect(html).toContain('role="status"');
  });

  it('ne propose pas de relance pour un refus fournisseur', () => {
    const html = renderToStaticMarkup(createElement(RefinementRecoveryNotice, {
      message: 'Le fournisseur a refusé cette demande.',
      answersSaved: false,
      canRetry: false,
      disabled: false,
      onRetry: vi.fn(),
      onContinue: vi.fn(),
    }));

    expect(html).not.toContain('Reprendre l’analyse');
    expect(html).toContain('Chiffrer avec les informations disponibles');
  });
});
