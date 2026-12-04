export type DimensionCandidate = {
  excerptIndex: number;
  text: string;
  label: string;
  value: number;
  unit: 'm' | 'm²' | 'u';
  conflict: boolean;
};

const amount = String.raw`(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[.,]\d+)?`;
const measure = new RegExp(
  String
    .raw`(?<![\w/.,+\-])(${amount})\s*(mm[²2]?|cm[²2]?|m[²2]?|portes?|fenêtres?|menuiseries?|unités?)(?![\w²³])`,
  'giu',
);

export function readPlanDimensions(excerpts: string[]) {
  const candidates: DimensionCandidate[] = [];
  const groups = new Map<string, DimensionCandidate[]>();
  excerpts.forEach((text, excerptIndex) => {
    // A scale denominator and a level height do not describe the extent of an ouvrage.
    if (
      /\b(?:échelle|echelle|scale)\b|\d\s*[:/]\s*\d/.test(text.toLowerCase())
    ) return;
    const labelMatch = text.match(/^\s*([^:;=]{2,64}?)\s*[:=]/);
    const matches = Array.from(text.matchAll(measure));
    for (const match of matches) {
      if (/[-−]\s*$/.test(text.slice(0, match.index))) continue;
      const n = Number(match[1].replace(/[\s\u202f]/g, '').replace(',', '.'));
      const original = match[2].toLowerCase();
      const counted = /^(?:porte|fenêtre|menuiserie|unité)/.test(original);
      const area = /[²2]$/.test(original);
      if (
        !(n > 0) || !Number.isFinite(n) || (counted && !Number.isSafeInteger(n))
      ) continue;
      const factor = original.startsWith('mm')
        ? .001
        : original.startsWith('cm')
        ? .01
        : 1;
      const value = Number(
        (n * (area ? factor * factor : factor)).toPrecision(12),
      );
      const unit = counted ? 'u' : area ? 'm²' : 'm';
      const label = labelMatch?.[1].trim() ||
        (counted ? original : 'Cote inscrite');
      const candidate: DimensionCandidate = {
        excerptIndex,
        text,
        label,
        value,
        unit,
        conflict: false,
      };
      candidates.push(candidate);
      if (labelMatch && matches.length === 1) {
        const key = label.toLocaleLowerCase('fr') + '|' + unit;
        groups.set(key, [...(groups.get(key) ?? []), candidate]);
      }
    }
  });
  const warnings: string[] = [];
  groups.forEach((items) => {
    if (new Set(items.map((item) => item.value)).size < 2) return;
    items.forEach((item) => {
      item.conflict = true;
    });
    warnings.push(
      'Plusieurs valeurs pour « ' + items[0].label +
      ' ». Vérifiez les sources avant validation.',
    );
  });
  return { candidates, warnings };
}
