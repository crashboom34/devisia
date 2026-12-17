import type { DossierPage, DossierReconciliation } from './dossier';
import type { TakeoffTextRun } from './takeoff';

const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/_/g, ' ').trim();
const kinds = [
  ['Plan de masse', /\b(?:plan (?:de )?)?masse\b/], ['Toiture', /\b(?:toitures?|couverture)\b/],
  ['Sous-sol', /\b(?:sous.sol|ss[1-9]?)\b/], ['Coupe', /\bcoupes?\b/], ['Façade', /\bfacades?\b/],
  ['Fondations', /\bfondations?\b/], ['Structure', /\b(structure|ferraillage|coffrage)\b/],
  ['Électricité', /\belectri/], ['Plomberie', /\bplomberie/], ['CCTP', /\b(cctp|descriptif)\b/],
  ['Tableau de surfaces', /tableau des? surfaces/], ['Nomenclature', /\bnomenclature/],
  ['Plan de niveau', /\b(niveau|rdc[a-z]?|rez.de.chaussee|etage|r\s*\+\s*\d+)\b/],
] as const;
export const sheetKinds = kinds.map(([name]) => name);

const lots = [
  ['Terrassement et VRD', /terrassement|deblai|remblai|\bvrd\b|voirie|tranchee/],
  ['Fondations', /fondation|semelle|longrine|micropieu/], ['Béton armé', /beton arme|ferraillage|coffrage/],
  ['Gros œuvre', /maconnerie|parpaing|gros.oeuvre|mur porteur/], ['Planchers et dalles', /plancher|dalle/],
  ['Couverture et étanchéité', /charpente|toiture|couverture|etancheite|tuile/],
  ['Menuiseries', /menuiserie|fenetre|porte.fenetre|baie vitree|volet/],
  ['Façades', /facade|ravalement|enduit exterieur/], ['Plafonds', /plafond/],
  ['Isolation et cloisons', /doublage|isolant|isolation|cloison/],
  ['Électricité', /electri|luminaire|prise de courant/], ['Plomberie', /plomberie|sanitaire|alimentation en eau/],
  ['CVC', /chauffage|ventilation|climatisation|\bcvc\b|\bvmc\b/],
  ['Revêtements', /revetement|carrelage|parquet|faience/], ['Peinture', /peinture|mise en peinture/],
  ['Aménagements extérieurs', /piscine|amenagement exterieur|cloture|espace vert/],
] as const;

export function extractSpecifications(runs: TakeoffTextRun[]) {
  const found: { lot: string; text: string; bounds: TakeoffTextRun['bounds'] }[] = [];
  for (const run of runs) {
    const text = run.text.trim().slice(0, 240);
    const line = normalize(text);
    if (!/\b(fourniture|pose|execution|realisation|prevoir|lot|travaux|compris|installation|mise en oeuvre|depose)\b/.test(line)) continue;
    const match = lots.find(([, pattern]) => pattern.test(line));
    if (match) found.push({ lot: match[0], text, bounds: run.bounds });
    if (found.length === 60) break;
  }
  return found;
}

export type SheetIdentity = { building: string; level: string; variant: string; kind: string };
export function classifySheet(page: DossierPage): SheetIdentity {
  const name = normalize(page.document.name);
  const values = (type: 'level' | 'document_type') => Array.from(new Set(page.analysis.facts
    .filter(f => f.type === type && f.status === 'proposed').map(f => normalize(String(f.value)))));
  const buildings = Array.from(new Set(Array.from(name.matchAll(/\b(villa|batiment|bat|maison|bloc)\s*[-.]?\s*([a-z]|\d+)\b/g),
    m => (m[1].startsWith('bat') ? 'Bâtiment' : m[1][0].toUpperCase() + m[1].slice(1)) + ' ' + m[2].toUpperCase())));
  const levels = values('level');
  const level = levels.length > 1 ? '' : levels[0] ?? name.match(/\b(rdc[a-z]?|rez.de.chaussee|sous.sol|r\s*\+\s*\d+|etage\s*\d+)\b/)?.[0] ?? '';
  const types = values('document_type');
  return {
    building: buildings.length === 1 ? buildings[0] : '',
    level: /^(rdc[a-z]?|rez.de.chaussee)$/.test(level) ? 'RDC' : level.toUpperCase(),
    variant: name.match(/\b(?:variante|option)\s*[-.]?\s*([a-z0-9]+)\b/)?.[1].toUpperCase() ?? '',
    kind: types.length > 1 ? '' : kinds.find(([, pattern]) => pattern.test(types[0] ?? name))?.[0] ?? '',
    ...page.identity,
  };
}

export function spatialKey(page: DossierPage) {
  const { building, level, variant } = classifySheet(page);
  return [building, level, variant].map(normalize);
}

export function workSchedule(pages: DossierPage[], check: DossierReconciliation) {
  return pages.flatMap(page => {
    const identity = classifySheet(page);
    return page.analysis.measurements.map(measurement => {
      const conflict = check.blockedPages.has(page.key) || check.blockedMeasurementIds.has(measurement.id);
      const status = conflict ? 'Contradictoire'
        : measurement.status === 'blocked' || measurement.method === 'manual_required' || !page.identity ? 'À vérifier'
        : measurement.method === 'derived' ? 'Déduite'
        : measurement.method === 'vector_geometry' ? 'Mesurée' : 'À vérifier';
      return { ...identity, page, measurement, status };
    });
  });
}
