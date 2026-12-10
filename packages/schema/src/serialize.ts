import { compareCodepoints } from './compare.js';

/**
 * Replaces lone UTF-16 surrogates with Unicode replacement character U+FFFD
 * so JSON serialization never emits unpaired surrogate sequences across platforms.
 */
export function sanitizeLoneSurrogates(input: string): string {
  if (typeof input !== 'string') return '';
  let out = '';
  let changed = false;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i]! + input[i + 1]!;
        i++;
      } else {
        out += '\uFFFD';
        changed = true;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += '\uFFFD';
      changed = true;
    } else {
      out += input[i]!;
    }
  }
  return changed ? out : input;
}

/**
 * Recursively clones plain objects with keys sorted by Unicode codepoint order
 * (`compareCodepoints`) and sanitizes lone surrogates in strings.
 */
export function sortKeysDeep(value: unknown): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return sanitizeLoneSurrogates(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sortKeysDeep(item));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof (obj as { toJSON?: () => unknown }).toJSON === 'function') {
      return sortKeysDeep((obj as { toJSON: () => unknown }).toJSON());
    }
    const keys = Object.keys(obj).sort(compareCodepoints);
    const sorted: Record<string, unknown> = {};
    for (const k of keys) {
      const val = obj[k];
      if (val !== undefined) {
        sorted[sanitizeLoneSurrogates(k)] = sortKeysDeep(val);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Deterministic JSON serializer with explicit codepoint-sorted object keys
 * and lone-surrogate sanitization (DET-3).
 */
export function stableStringify(value: unknown, space?: number | string): string {
  return JSON.stringify(sortKeysDeep(value), null, space);
}
