import { describe, expect, it } from 'vitest';
import { initialPlan } from '@/lib/plans-metres/initial-plan';

const valid = { id: 'one', validationStatus: 'validated' };
const other = { id: 'two', validationStatus: 'validated' };
const pending = { id: 'pending', validationStatus: 'quarantined' };

describe('ouverture d’une planche du dossier accessible', () => {
  it('ne vise que les versions validées du chantier ouvert', () => {
    expect(initialPlan([pending, valid, other], 'two')).toBe(other);
    for (const id of ['pending', 'another-project', null]) {
      expect(initialPlan([pending, valid, other], id)).toBe(valid);
    }
  });
  it('garde la carte de statut quand aucune lecture n’est possible', () => {
    expect(initialPlan([pending], 'absent')).toBe(pending);
    expect(initialPlan([], 'absent')).toBeUndefined();
  });
});
