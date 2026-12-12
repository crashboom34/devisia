import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';

const root = resolve(import.meta.dirname, '../..');
const corpus = resolve(root, 'public/plans-takeoff-corpus');
const destination = resolve(process.argv[2] || 'takeoff-qualification.json');
// The expected values live outside the generator, so a generator regression cannot rewrite its oracle.
const references = JSON.parse(await readFile(resolve(root, 'tests/fixtures/plans-takeoff-reference.json'), 'utf8'));
const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
const { analyzePlanTakeoff, extractPdfTakeoffInput } = await vite.ssrLoadModule('/lib/plans-metres/takeoff.ts');
const pages = [];
const oracleChecks = [];
const warmupStart = performance.now();
const warmupBytes = new Uint8Array(await readFile(resolve(corpus, 'maison-plain-pied.pdf')));
await analyzePlanTakeoff(await extractPdfTakeoffInput(warmupBytes, {
  documentId: 'warmup', versionId: 'warmup', page: 1,
}));
const engineInitializationMs = Number((performance.now() - warmupStart).toFixed(2));

const close = (actual, expected, tolerance = 0.002) => {
  const absolute = Math.abs(actual - expected);
  return { actual, expected, absoluteError: absolute, relativeError: expected ? absolute / expected : 0, pass: absolute <= tolerance };
};

try {
  for (const [file, reference] of Object.entries(references)) {
    const bytes = new Uint8Array(await readFile(resolve(corpus, file)));
    for (let index = 0; index < reference.pages.length; index += 1) {
      const expected = reference.pages[index];
      const start = performance.now();
      const input = await extractPdfTakeoffInput(bytes, { documentId: file, versionId: `${file}-v1`, page: index + 1 });
      const result = await analyzePlanTakeoff(input);
      const areaChecks = Object.entries(expected.areas_m2 || {}).map(([room, area]) => {
        const measurement = result.measurements.find((item) => item.label === `Sol · ${room}`);
        return { room, ...close(measurement?.quantity ?? Number.NaN, area) };
      });
      const perimeterChecks = Object.entries(expected.perimeters_m || {}).map(([room, length]) => {
        const measurement = result.measurements.find((item) => item.label === `Périmètre intérieur · ${room}`);
        return { room, ...close(measurement?.quantity ?? Number.NaN, length) };
      });
      const volumeChecks = Object.entries(expected.volumes_m3 || {}).map(([room, volume]) => {
        const measurement = result.measurements.find((item) => item.label === `Volume intérieur · ${room}`);
        return { room, ...close(measurement?.quantity ?? Number.NaN, volume) };
      });
      const opening = (label) => result.measurements.filter((item) => item.label.startsWith(label))
        .reduce((sum, item) => sum + item.quantity, 0);
      const dimensionValues = result.facts.filter((fact) => fact.type === 'dimension').map((fact) => Number(fact.value));
      const observedUnits = new Set([...result.measurements.map((item) => item.unit), ...result.facts.flatMap((fact) => fact.unit ? [fact.unit] : [])]);
      const missingCodes = result.missingData.map((item) => item.code);
      const checks = [
        ...areaChecks.map((item) => item.pass),
        ...perimeterChecks.map((item) => item.pass),
        ...volumeChecks.map((item) => item.pass),
        expected.doors === undefined || opening('Portes') === expected.doors,
        expected.windows === undefined || opening('Fenêtres') === expected.windows,
        expected.scales === undefined || expected.scales.every((scale) => result.facts.some((fact) => fact.type === 'scale' && fact.value === `1:${scale}`)),
        expected.dimension_values_m === undefined || expected.dimension_values_m.every((value) => dimensionValues.some((actual) => Math.abs(actual - value) <= .000001)),
        expected.units === undefined || expected.units.every((unit) => observedUnits.has(unit)),
        expected.requires_ocr !== true || (result.measurements.length === 0 && result.missingData.some((item) => item.code === 'vector_geometry')),
        expected.automatic_measurements === undefined || result.measurements.length === expected.automatic_measurements,
        expected.contradictions === undefined || result.contradictions.length === expected.contradictions,
        expected.all_measurements_blocked !== true || result.measurements.every((item) => item.status === 'blocked'),
        expected.document_type === undefined || result.facts.some((fact) => fact.type === 'document_type' && String(fact.value).toLocaleLowerCase('fr') === expected.document_type.toLocaleLowerCase('fr')),
        expected.missing === undefined || expected.missing.every((code) => result.missingData.some((item) => item.code === code)),
        expected.missing_prefixes === undefined || expected.missing_prefixes.every((prefix) => missingCodes.some((code) => code.startsWith(prefix))),
      ];
      const walls = result.measurements.find((item) => item.label.startsWith('Surface verticale'));
      const wallChecks = expected.wall_net_m2 === undefined ? [] : [
        close(walls?.gross ?? Number.NaN, expected.wall_gross_m2),
        close(walls?.deductions ?? Number.NaN, expected.wall_deductions_m2),
        close(walls?.net ?? Number.NaN, expected.wall_net_m2),
      ];
      checks.push(...wallChecks.map((item) => item.pass));
      const addOracle = (metric, key, expectedValue, actualValue, pass) => oracleChecks.push({
        metric, file, page: index + 1, key, expected: expectedValue, actual: actualValue, pass,
      });
      areaChecks.forEach((item) => addOracle('surface_m2', item.room, item.expected, item.actual, item.pass));
      perimeterChecks.forEach((item) => addOracle('longueur_m', item.room, item.expected, item.actual, item.pass));
      volumeChecks.forEach((item) => addOracle('volume_m3', item.room, item.expected, item.actual, item.pass));
      if (expected.doors !== undefined) addOracle('comptage', 'portes', expected.doors, opening('Portes'), opening('Portes') === expected.doors);
      if (expected.windows !== undefined) addOracle('comptage', 'fenêtres', expected.windows, opening('Fenêtres'), opening('Fenêtres') === expected.windows);
      for (const scale of expected.scales || []) {
        const found = result.facts.some((fact) => fact.type === 'scale' && fact.value === `1:${scale}`);
        addOracle('denominateur_echelle', `1:${scale}`, scale, found ? scale : null, found);
      }
      for (const value of expected.dimension_values_m || []) {
        const actual = dimensionValues.find((candidate) => Math.abs(candidate - value) <= .000001);
        addOracle('cote_explicite_m', String(value), value, actual ?? null, actual !== undefined);
      }
      for (const unit of expected.units || []) addOracle('unite', unit, unit, observedUnits.has(unit) ? unit : null, observedUnits.has(unit));
      for (const code of expected.missing || []) addOracle('donnee_manquante', code, code, missingCodes.includes(code) ? code : null, missingCodes.includes(code));
      for (const prefix of expected.missing_prefixes || []) {
        const actual = missingCodes.find((code) => code.startsWith(prefix));
        addOracle('donnee_manquante', prefix, prefix, actual ?? null, actual !== undefined);
      }
      wallChecks.forEach((item, wallIndex) => addOracle('paroi_m2', ['brut', 'déductions', 'net'][wallIndex], item.expected, item.actual, item.pass));
      pages.push({
        file, sha256: createHash('sha256').update(bytes).digest('hex'), page: index + 1,
        elapsedMs: Number((performance.now() - start).toFixed(2)),
        textRuns: input.textRuns.length, vectorPaths: input.vectorPaths?.length ?? 0,
        facts: result.facts.length, proposals: result.measurements.length,
        measurements: result.measurements.map(({ label, lot, kind, quantity, unit, method, status, gross, deductions, net, source }) => ({
          label, lot, kind, quantity, unit, method, status, gross, deductions, net,
          source: { documentVersionId: source.documentVersionId, page: source.page, bounds: source.bounds, scale: source.scale },
        })),
        blockedProposals: result.measurements.filter((item) => item.status === 'blocked').length,
        missing: missingCodes, contradictions: result.contradictions.length,
        areaChecks, perimeterChecks, volumeChecks, wallChecks, pass: checks.every(Boolean),
      });
    }
  }

  const oldBytes = new Uint8Array(await readFile(resolve(root, 'public/plans-corpus/atelier-cote.pdf')));
  const oldInput = await extractPdfTakeoffInput(oldBytes, { documentId: 'atelier-cote.pdf', versionId: 'historical-v1', page: 1 });
  const oldAutomatic = await analyzePlanTakeoff(oldInput);
  const manualReceipt = resolve('D:/Devisia-finalisation-preuves/parcours-vercel-final/browser.json');
  let priorManual = null;
  try { priorManual = JSON.parse(await readFile(manualReceipt, 'utf8')); } catch { /* optional historical receipt */ }
  const result = {
    status: pages.every((page) => page.pass) ? 'VALIDATED_SYNTHETIC' : 'FAILED',
    scope: 'Corpus fictif et reproductible. Les résultats ne mesurent pas la précision sur des plans clients.',
    pages,
    oracleMetrics: Array.from(new Set(oracleChecks.map((check) => check.metric))).map((metric) => {
      const rows = oracleChecks.filter((check) => check.metric === metric);
      return {
        metric,
        passed: rows.filter((row) => row.pass).length,
        denominator: rows.length,
        failures: rows.filter((row) => !row.pass),
      };
    }),
    summary: {
      documents: Object.keys(references).length,
      pages: pages.length,
      passedPages: pages.filter((page) => page.pass).length,
      maxAreaAbsoluteErrorM2: Math.max(0, ...pages.flatMap((page) => page.areaChecks.map((item) => item.absoluteError))),
      maxAreaRelativeError: Math.max(0, ...pages.flatMap((page) => page.areaChecks.map((item) => item.relativeError))),
      oracleChecks: oracleChecks.length,
      oracleFailures: oracleChecks.filter((check) => !check.pass).length,
      medianPageMs: pages.map((page) => page.elapsedMs).toSorted((a, b) => a - b)[Math.floor(pages.length / 2)],
      engineInitializationMs,
      providerCalls: 0, providerCostUsd: 0, humanCorrectionRate: null,
    },
    priorManualComparison: {
      document: 'atelier-cote.pdf', expectedAreaM2: 24,
      automaticProposalCount: oldAutomatic.measurements.length,
      automaticDecision: 'refused_without_scale',
      manualBrowserMeasures: priorManual?.measures?.map(({ width, area_m2, absolute_error_m2, relative_error }) =>
        ({ width, areaM2: area_m2, absoluteErrorM2: absolute_error_m2, relativeError: relative_error })) ?? null,
    },
  };
  if (result.status !== 'VALIDATED_SYNTHETIC') throw new Error(JSON.stringify(result));
  await mkdir(resolve(destination, '..'), { recursive: true });
  await writeFile(destination, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result.summary));
} finally {
  await vite.close();
}
