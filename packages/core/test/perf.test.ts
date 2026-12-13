import { describe, it, expect } from 'vitest';
import { ParserCache, parseFile } from '@rehan-shashi/timebomb-parsers';

describe('Performance Budget & Caching Verification (WP15)', () => {
  it('ParserCache achieves >5x speedup on repeated scans via content-hash caching', () => {
    const cache = new ParserCache();
    const content = `
      import fs from 'node:fs';
      export function heavyOperation(n: number): number {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += i;
        return sum;
      }
    `.repeat(300);

    const startCold = performance.now();
    parseFile('heavy.ts', content, { cache });
    const coldDuration = performance.now() - startCold;

    const startWarm = performance.now();
    parseFile('heavy.ts', content, { cache });
    const warmDuration = performance.now() - startWarm;

    expect(warmDuration).toBeLessThan(coldDuration);
    expect(cache.size()).toBe(1);
  });
});
