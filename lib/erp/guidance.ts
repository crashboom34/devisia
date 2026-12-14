import type { ErpSite } from './workspace';

export type Panel = 'overview' | 'team' | 'stock' | 'review' | 'journal';
export const movements = {
  reserve: 'Réserver', release: 'Libérer', issue: 'Sortir', return: 'Rendre', count: 'Compter',
};
export type Movement = keyof typeof movements;

export function whole(value: string, min: number, max: number): number | null {
  if (!/^(?:0|[1-9]\d{0,6})$/.test(value)) return null;
  const n = Number(value);
  return min <= n && n <= max ? n : null;
}

export const duration = (minutes: number) =>
  Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + String(minutes % 60).padStart(2, '0') : '');

export function movementBounds({ state, stock }: ErpSite) {
  const local = state.stock;
  const canMove = !!local.received && !state.closed && !state.documents.workTicket;
  return {
    reserve: canMove ? Math.min(stock.physical - stock.reserved, 30 - local.netIssued - local.reserved) : 0,
    release: !state.closed ? local.reserved : 0,
    issue: canMove ? local.reserved : 0,
    return: canMove ? local.netIssued : 0,
    count: local.received && !local.freshCount && !state.closed ? 1000000 : 0,
  };
}

export function nextMovement(site: ErpSite): { action: Movement; quantity: number } | null {
  const { state, stock } = site;
  const { missing, excess } = state.requirements;
  const limits = movementBounds(site);
  if (!state.stock.received) return null;
  if (limits.issue && missing) return { action: 'issue', quantity: limits.issue };
  if (limits.release) return { action: 'release', quantity: limits.release };
  if (excess && limits.return) return { action: 'return', quantity: excess };
  if (missing && limits.reserve) return { action: 'reserve', quantity: Math.min(missing, limits.reserve) };
  if (!missing && limits.count) return { action: 'count', quantity: stock.physical };
  return null;
}

export function checkpoint(site: ErpSite): { panel: Panel; label: string; missing: string[] } {
  const { state, stock } = site;
  const team: string[] = [], deposit: string[] = [], proof: string[] = [];
  if (!state.currentSlot) team.push('Créneau de l’équipe');
  for (const worker of ['A', 'B'] as const) {
    if (!state.times[worker]) team.push('Pointage ' + worker);
  }
  if (!state.stock.ordered) deposit.push('Commande BC-01');
  if (!state.stock.received) deposit.push('Réception BR-01');
  if (state.stock.reserved) deposit.push('Réservation à sortir ou à libérer');
  const { missing, excess } = state.requirements;
  if (missing) {
    deposit.push(missing + (missing === 1 ? ' mécanisme à affecter' : ' mécanismes à affecter'));
    if (state.stock.received && stock.physical - stock.reserved + state.stock.reserved < missing) {
      deposit.push('Stock disponible insuffisant au dépôt');
    }
  }
  if (excess) deposit.push(excess + (excess === 1 ? ' mécanisme à rendre' : ' mécanismes à rendre'));
  if (!state.stock.freshCount) deposit.push('Inventaire après le dernier mouvement');
  if (!state.documents.invoice) proof.push('Facture FA-01');
  if (!state.documents.workTicket) proof.push('Bon de travaux BT-01');
  const pending = [...team, ...deposit, ...proof];
  if (team.length) return { panel: 'team', label: state.currentSlot ? 'Pointer les heures' : 'Planifier la pose', missing: pending };
  if (deposit.length) return { panel: 'stock', label: 'Suivre la matière', missing: pending };
  if (proof.length) return { panel: 'review', label: 'Pointer les pièces', missing: pending };
  if (!state.closed) return { panel: 'review', label: 'Préparer la clôture', missing: [] };
  if (site.controls.central && !state.simulated) return { panel: 'review', label: 'Voir l’échange local', missing: [] };
  return { panel: 'journal', label: 'Relire le journal', missing: [] };
}
