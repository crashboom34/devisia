export const IFC_SCHEMA = 'IFC4X3_ADD2' as const;
export const IFC_GUID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

export interface StepEntity {
  id: number;
  type: string;
  args: string[];
  raw: string;
}

const textEncoder = new TextEncoder();

/** Deterministic 128-bit identifier compressed with the IFC base64 alphabet. */
export function stableIfcGuid(scope: string): string {
  const source = textEncoder.encode(`devisia:v1.5:${scope}`);
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  const bytes: number[] = [];
  for (let lane = 0; lane < seeds.length; lane += 1) {
    let hash = seeds[lane] >>> 0;
    for (let byteIndex = 0; byteIndex < source.length; byteIndex += 1) {
      const byte = source[byteIndex];
      hash ^= byte + lane * 17;
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= hash >>> 13;
    }
    bytes.push((hash >>> 24) & 255, (hash >>> 16) & 255, (hash >>> 8) & 255, hash & 255);
  }
  // Keep the familiar UUID v5/variant bits before IFC compression.
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const work = [...bytes];
  let encoded = '';
  while (work.some(value => value !== 0)) {
    let carry = 0;
    for (let index = 0; index < work.length; index += 1) {
      const value = carry * 256 + work[index];
      work[index] = Math.floor(value / 64);
      carry = value % 64;
    }
    encoded = IFC_GUID_ALPHABET[carry] + encoded;
  }
  return encoded.padStart(22, '0');
}

function encodeWide(value: string): string {
  return Array.from(value).map(char => {
    const point = char.codePointAt(0) ?? 0;
    if (point <= 0xffff) return point.toString(16).padStart(4, '0').toUpperCase();
    const adjusted = point - 0x10000;
    const high = 0xd800 + (adjusted >>> 10);
    const low = 0xdc00 + (adjusted & 0x3ff);
    return high.toString(16).padStart(4, '0').toUpperCase() + low.toString(16).padStart(4, '0').toUpperCase();
  }).join('');
}

/** Encodes a STEP string without relying on the reader's source encoding. */
export function stepString(value: string): string {
  let body = '';
  let wide = '';
  const flushWide = () => {
    if (wide) body += `\\X2\\${wide}\\X0\\`;
    wide = '';
  };
  for (const char of value) {
    const point = char.codePointAt(0) ?? 0;
    if (point >= 0x20 && point <= 0x7e && char !== '\\') {
      flushWide();
      body += char === "'" ? "''" : char;
    } else {
      wide += encodeWide(char);
    }
  }
  flushWide();
  return `'${body}'`;
}

export function decodeStepString(token: string): string | null {
  if (token.length < 2 || token[0] !== "'" || token[token.length - 1] !== "'") return null;
  const body = token.slice(1, -1);
  let output = '';
  for (let index = 0; index < body.length;) {
    if (body[index] === "'" && body[index + 1] === "'") {
      output += "'";
      index += 2;
      continue;
    }
    if (body.slice(index, index + 4).toUpperCase() === '\\X2\\') {
      const end = body.toUpperCase().indexOf('\\X0\\', index + 4);
      if (end < 0) return null;
      const hex = body.slice(index + 4, end);
      if (!hex || hex.length % 4 !== 0 || /[^0-9A-F]/i.test(hex)) return null;
      for (let offset = 0; offset < hex.length; offset += 4) {
        output += String.fromCharCode(Number.parseInt(hex.slice(offset, offset + 4), 16));
      }
      index = end + 4;
      continue;
    }
    if (body[index] === '\\') return null;
    output += body[index];
    index += 1;
  }
  return output;
}

export function stepNumber(value: number): string {
  if (!Number.isFinite(value)) throw new TypeError('IFC numbers must be finite.');
  const normalized = Math.abs(value) < 1e-12 ? 0 : value;
  const rendered = Number(normalized.toPrecision(15)).toString();
  return /[.eE]/.test(rendered) ? rendered.replace('e', 'E') : `${rendered}.`;
}

export function splitStepArguments(source: string): string[] | null {
  const values: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "'") {
      if (quoted && source[index + 1] === "'") index += 1;
      else quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth < 0) return null;
    } else if (char === ',' && depth === 0) {
      values.push(source.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (quoted || depth !== 0) return null;
  values.push(source.slice(start).trim());
  return values;
}

export function parseRef(token: string): number | null {
  const match = /^#([1-9][0-9]*)$/.exec(token.trim());
  return match ? Number(match[1]) : null;
}

export function parseRefList(token: string): number[] | null {
  const trimmed = token.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return null;
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  const parts = splitStepArguments(inner);
  if (!parts) return null;
  const refs = parts.map(parseRef);
  return refs.some(ref => ref === null) ? null : refs as number[];
}

export function parseStepNumber(token: string): number | null {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i.test(token.trim())) return null;
  const value = Number(token);
  return Number.isFinite(value) ? value : null;
}

export function unwrapTyped(token: string): { type: string; value: string } | null {
  const match = /^([A-Z][A-Z0-9_]*)\(([\s\S]*)\)$/i.exec(token.trim());
  return match ? { type: match[1].toUpperCase(), value: match[2].trim() } : null;
}

export class StepWriter {
  private readonly lines: string[] = [];
  private nextId = 1;

  add(type: string, args: readonly string[]): number {
    const id = this.nextId;
    this.nextId += 1;
    this.lines.push(`#${id}=${type.toUpperCase()}(${args.join(',')});`);
    return id;
  }

  ref(id: number): string { return `#${id}`; }
  list(ids: readonly number[]): string { return `(${ids.map(id => this.ref(id)).join(',')})`; }
  data(): string { return this.lines.join('\n'); }
  count(): number { return this.lines.length; }
}
