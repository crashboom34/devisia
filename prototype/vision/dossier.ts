/** Source sheets for the offline example. Dimensions in metres, origin at the
 * outside south-west corner, horizontal x east, depth z north and height y. */
export type Opening = {
  ref: string; x: number; width: number; sill: number; height: number; panes: number;
};
export type Dossier = {
  ref: string; title: string; width: number; depth: number; ceiling: number; top: number;
  openings: readonly Opening[];
  sheets: readonly { ref: string; title: string; note: string }[];
};

export const demo: Dossier = {
  ref: 'RIVE-03', title: 'Maison des pins', width: 10.8, depth: 6.4, ceiling: 2.8, top: 3.28,
  openings: [
    { ref: 'B01', x: 0.85, width: 3.6, sill: 0, height: 2.38, panes: 3 },
    { ref: 'P01', x: 5.3, width: 1.06, sill: 0, height: 2.38, panes: 1 },
    { ref: 'B02', x: 7.15, width: 2.7, sill: 0.6, height: 1.78, panes: 3 },
  ],
  sheets: [
    { ref: 'P01 · C', title: 'Plan du séjour', note: 'Contour, orientation et position des ouvertures. Cotes en mètres.' },
    { ref: 'F02 · B', title: 'Façade sud', note: 'Hauteurs, seuils et acrotère. Hauteur libre de 2,80 m.' },
    { ref: 'V03 · A', title: 'Vue témoin', note: 'Illustration synthétique en guise de photo. Jardin, mobilier et lumière sont indicatifs.' },
  ],
};

export type Analysis = { ok: true; footprint: number; apertureArea: number; refs: readonly string[] }
  | { ok: false; reason: string };

export function analyze(dossier: Dossier): Analysis {
  const { width, depth, ceiling, top, openings, sheets } = dossier;
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  if (![width, depth, ceiling, top].every(positive) || ceiling > top || !positive(width * depth)) {
    return { ok: false, reason: 'Gabarit du bâtiment incomplet.' };
  }
  if (sheets.length !== 3 || new Set(sheets.map(s => s.ref)).size !== 3 || sheets.some(s => !s.ref.trim())) {
    return { ok: false, reason: 'Références des sources à vérifier.' };
  }
  let edge = 0, apertureArea = 0;
  const names = new Set<string>();
  for (const o of openings) {
    if (!o.ref.trim() || names.has(o.ref) || !positive(o.width) || !positive(o.height)
      || !Number.isFinite(o.x) || !Number.isFinite(o.sill) || o.sill < 0
      || o.x < edge || o.x + o.width > width || o.sill + o.height > ceiling
      || !Number.isSafeInteger(o.panes) || o.panes < 1 || o.panes > 8) {
      return { ok: false, reason: 'Une ouverture est absente, incohérente ou en conflit.' };
    }
    names.add(o.ref);
    edge = o.x + o.width;
    apertureArea += o.width * o.height;
  }
  if (!openings.length || !positive(apertureArea)) return { ok: false, reason: 'Ouvertures à confirmer.' };
  return { ok: true, footprint: width * depth, apertureArea, refs: sheets.map(s => s.ref) };
}

export const facades = {
  mineral: { title: 'Enduit', color: '#e3d7c5' }, wood: { title: 'Bardage', color: '#aa7450' },
  stone: { title: 'Pierre', color: '#b8aa94' },
};
export const tones = {
  sand: { title: 'Sable', wall: '#e8d8ba', timber: '#b38056', floor: '#cbab85', accent: '#a65b38' },
  chalk: { title: 'Craie', wall: '#eeeae1', timber: '#cfb48c', floor: '#dbccb6', accent: '#4b6264' },
  clay: { title: 'Argile', wall: '#d29172', timber: '#aa6543', floor: '#bf8667', accent: '#733b2b' },
  sage: { title: 'Sauge', wall: '#aab4a2', timber: '#837d5a', floor: '#bc9c7d', accent: '#4b6854' },
  basalt: { title: 'Basalte', wall: '#616869', timber: '#655849', floor: '#ad8d6e', accent: '#c9965f' },
};
export const frames = {
  black: { title: 'Anthracite', color: '#283436' }, oak: { title: 'Chêne', color: '#a06b41' },
  white: { title: 'Ivoire', color: '#eee7d7' },
};
export const decors = {
  linen: { title: 'Lin naturel', color: '#e2d5bf' }, velvet: { title: 'Velours vert', color: '#4a675f' },
  amber: { title: 'Cuir cognac', color: '#af643e' },
};
export type Finish = {
  facade: keyof typeof facades; tone: keyof typeof tones;
  frame: keyof typeof frames; decor: keyof typeof decors;
};
export type View = 'exterior' | 'interior';

export const presets: { title: string; style: Finish }[] = [
  { title: 'Lumière du Sud', style: { facade: 'mineral', tone: 'sand', frame: 'black', decor: 'linen' } },
  { title: 'Bois et sauge', style: { facade: 'wood', tone: 'sage', frame: 'oak', decor: 'velvet' } },
  { title: 'Pierre claire', style: { facade: 'stone', tone: 'chalk', frame: 'white', decor: 'amber' } },
];
export const sourceStyle: Finish = { facade: 'mineral', tone: 'chalk', frame: 'black', decor: 'linen' };
export const metres = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
