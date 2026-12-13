/** Documentation and offline simulator only. Never used to authorize a provider. */
export type VisionFeature = 'plan_vision' | 'architectural_render';

export const visionOperations = [
  { key: 'analysis', label: 'Dossier architectural', feature: 'plan_vision', purpose: 'Identifier les sources, les cotes connues et les détails à confirmer.' },
  { key: 'palette', label: 'Matériaux et menuiseries', feature: 'plan_vision', purpose: 'Préparer un nuancier sans modifier le plan ni ses ouvertures.' },
  { key: 'exterior', label: 'Projection extérieure', feature: 'architectural_render', purpose: 'Étudier une façade à partir des dimensions validées.' },
  { key: 'interior', label: 'Ambiance intérieure', feature: 'architectural_render', purpose: 'Comparer les finitions et la décoration avec les mêmes baies.' },
  { key: 'compare', label: 'Comparaison de variantes', feature: 'plan_vision', purpose: 'Confronter deux propositions avec une même vue et une même échelle.' },
  { key: 'history', label: 'Historique et sources', feature: 'plan_vision', purpose: 'Retrouver les paramètres et les pièces de référence de chaque variante.' },
] as const satisfies readonly { key: string; label: string; feature: VisionFeature; purpose: string }[];

export const referenceModels = {
  sunburst: { id: 'gpt-image-2.6-sunburst', label: 'OpenAI · Sunburst' },
  flare: { id: 'gpt-image-2.6-flare', label: 'OpenAI · Flare' },
  gemini: { id: 'gemini-nano-banana-2.1', label: 'Google · Nano Banana 2.1' },
} as const;
export type ReferenceModel = keyof typeof referenceModels;

/** Integer micro-USD. Each image represents a separate request, with no cache.
 * Illustrative token counts, excluding extra text, reasoning, retries and taxes.
 * Reference prices and official links in docs/operations/DEVISIA_V14_VISION.md. */
export function referenceCost(model: ReferenceModel, images: number): number {
  if (!Number.isSafeInteger(images) || images < 1 || images > 4) {
    throw new RangeError('Une à quatre images par simulation.');
  }
  switch (model) {
    case 'sunburst':
    case 'flare':
      return images * (500 * 5 + 1536 * 8 + 824 * 30);
    case 'gemini':
      return images * ((500 + 1536) * 3 / 2 + 1120 * 30);
    default:
      throw new RangeError('Référence de calcul inconnue.');
  }
}
