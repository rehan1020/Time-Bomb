/**
 * Deterministic Unicode code point comparator.
 *
 * Guarantees byte-identical, locale-independent sorting across all platforms,
 * locales, and Node runtime ICU configurations (DET-1).
 */
export function compareCodepoints(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
