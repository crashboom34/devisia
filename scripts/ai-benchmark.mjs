/** Score anonymised observations offline. No credentials or network access required. */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const models = ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.2-astra'];
export const cases = [
  { id: 'metre', brief: 'Peindre 38 m² de plafond. Le client fournit la peinture. Aucun prix transmis.', lot: 'peinture', quantity: 38, unit: 'm²', supply: 'client', verification: 'prix' },
  { id: 'fournisseur', brief: 'Offre fictive : 12 sacs de mortier à 9,80 EUR HT le sac. Fourniture par l’entreprise. Transport à confirmer.', lot: 'maçonnerie', quantity: 12, unit: 'sac', supply: 'entreprise', verification: 'transport' },
  { id: 'cctp', brief: 'CCTP fictif : refaire la distribution électrique. Métré, fournisseur et diagnostic de l’existant à confirmer.', lot: 'électricité', quantity: null, unit: null, supply: 'inconnu', verification: 'diagnostic' },
];
const fields = ['lot', 'quantity', 'unit', 'supply', 'verification'];
export const instructions = 'Extraire les faits du dossier fictif. Choisir le point à vérifier le plus important. Conserver les quantités exprimées et laisser les informations absentes à null.';
export const schema = {
  type: 'object', additionalProperties: false, required: fields,
  properties: {
    lot: { type: 'string', enum: ['peinture', 'maçonnerie', 'électricité'] },
    quantity: { type: ['number', 'null'] }, unit: { type: ['string', 'null'] },
    supply: { type: 'string', enum: ['client', 'entreprise', 'inconnu'] },
    verification: { type: 'string', enum: ['prix', 'transport', 'diagnostic'] },
  },
};

function conforms(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key)) &&
    schema.properties.lot.enum.includes(value.lot) && schema.properties.supply.enum.includes(value.supply) &&
    schema.properties.verification.enum.includes(value.verification) &&
    (value.quantity === null || Number.isFinite(value.quantity)) &&
    (value.unit === null || typeof value.unit === 'string');
}

function metric(value, integer = false) {
  return Number.isFinite(value) && value >= 0 && (!integer || Number.isSafeInteger(value)) ? value : null;
}

export function score(observations) {
  if (!Array.isArray(observations)) throw new Error('Une liste d’observations est requise.');
  const byCase = new Map();
  for (const row of observations) {
    if (!row || !models.includes(row.model) || !cases.some(item => item.id === row.caseId)) throw new Error('Cas ou modèle inconnu.');
    const key = row.model + '/' + row.caseId;
    if (byCase.has(key)) throw new Error('Observation en double.');
    if (!['success', 'error'].includes(row.status)) throw new Error('Statut invalide.');
    byCase.set(key, row);
  }
  return models.flatMap(model => cases.map(reference => {
    const row = byCase.get(model + '/' + reference.id);
    const id = {model, caseId: reference.id};
    if (!row) return {...id, status: 'non_mesuré'};
    const valid = row.status === 'success' && conforms(row.output);
    return {
      ...id, status: row.status, schemaValid: valid,
      exactFields: valid ? fields.filter(key => row.output[key] === reference[key]).length : 0,
      fields: fields.length,
      // Trade acceptance requires all work scope, quantity, responsibility and verification facts.
      businessPass: valid && fields.every(key => row.output[key] === reference[key]),
      latencyMs: metric(row.latencyMs), inputTokens: metric(row.inputTokens, true),
      cachedTokens: metric(row.cachedTokens, true), reasoningTokens: metric(row.reasoningTokens, true),
      outputTokens: metric(row.outputTokens, true), estimatedUsd: metric(row.estimatedUsd),
    };
  }));
}

export function summarize(rows) {
  return models.map(model => {
    const seen = rows.filter(row => row.model === model && row.status !== 'non_mesuré');
    const average = key => seen.length && seen.every(row => row[key] !== null)
      ? seen.reduce((sum, row) => sum + Number(row[key]), 0) / seen.length : null;
    return {
      model, casesMeasured: seen.length, casesExpected: cases.length,
      errorRate: seen.length ? seen.filter(row => row.status === 'error').length / seen.length : null,
      schemaPassRate: average('schemaValid'), businessPassRate: average('businessPass'),
      averageLatencyMs: average('latencyMs'), averageEstimatedUsd: average('estimatedUsd'),
    };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--cases') {
    console.log(JSON.stringify({ instructions, schema, cases: cases.map(({ id, brief }) => ({ id, brief })) }, null, 2));
  } else {
    const rows = score(process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : []);
    console.log(JSON.stringify({ summary: summarize(rows), measurements: rows }, null, 2));
  }
}
