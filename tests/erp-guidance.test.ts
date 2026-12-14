import { describe, expect, it } from 'vitest';
import { checkpoint, movementBounds, nextMovement, whole } from '@/lib/erp/guidance';
import { parseErp } from '@/lib/erp/workspace';
import { project, tenant, workspace } from './erp-fixture';

const site = async (n: number) => (await parseErp(workspace(n), project, tenant))!;

describe('Aide à la décision du chef de chantier', () => {
  it('ne force pas l’avenant et ne propose pas de clore avant les pièces', async () => {
    const paths = ['team','team','team','team','team','stock','stock','stock','stock','stock','stock',
      'review','review','review','review','journal'];
    for (let n = 0; n <= 15; n++) {
      const current = await site(n);
      const step = checkpoint(current);
      expect(step.panel, 'état ' + n).toBe(paths[n]);
      expect(step.missing.length === 0).toBe(n >= 13);
    }
    expect(checkpoint(await site(1)).missing.join(' ')).not.toMatch(/avenant/i);
  });
  it('suggère une sortie puis le retour du surplus, sans diviser les boîtes à commander', async () => {
    expect(nextMovement(await site(7))).toEqual({ action: 'reserve', quantity: 23 });
    expect(nextMovement(await site(8))).toEqual({ action: 'issue', quantity: 25 });
    expect(nextMovement(await site(9))).toEqual({ action: 'return', quantity: 2 });
    expect(nextMovement(await site(10))).toEqual({ action: 'count', quantity: 7 });
    expect(nextMovement(await site(11))).toBeNull();
    expect(nextMovement(await site(14))).toBeNull();
  });
  it('distingue la réservation du projet et le disponible mutualisé', async () => {
    const own = await site(8);
    const limited = { ...own, stock: { physical: 30, reserved: 29 } };
    expect(movementBounds(limited)).toMatchObject({ reserve: 1, release: 25, issue: 25, return: 0 });
    expect(movementBounds(await site(9))).toMatchObject({ release: 0, return: 25, issue: 0 });
    expect(movementBounds(await site(13))).toMatchObject({ reserve: 0, release: 0, return: 0, issue: 0 });
  });
  it('guide vers une rupture réelle et accepte un comptage à zéro', async () => {
    const empty = { ...(await site(7)), stock: { physical: 30, reserved: 30 } };
    expect(nextMovement(empty)).toBeNull();
    expect(checkpoint(empty).missing.join(' ')).toMatch(/disponible/i);
    expect(whole('0', 0, 1000000)).toBe(0);
    expect(whole('0', 1, 240)).toBeNull();
    expect(whole('240', 1, 240)).toBe(240);
    for (const bad of ['241','5.0','+12','-1','1e2','',' 12 ','004','NaN','0x1','1,2']) {
      expect(whole(bad, 1, 240)).toBeNull();
    }
  });
});
