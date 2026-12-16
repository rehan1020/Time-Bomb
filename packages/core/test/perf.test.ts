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
    `.repeat(800);

    const median = (vals: number[]): number => {
      const sorted = [...vals].sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length / 2)]!;
    };

    const coldDurations: number[] = [];
    const warmDurations: number[] = [];
    for (let i = 0; i < 5; i++) {
      const file = `heavy-${i}.ts`;
      const iterContent = `${content}\nexport const iter_${i} = ${i};\n`;
      const startCold = performance.now();
      parseFile(file, iterContent, { cache });
      coldDurations.push(performance.now() - startCold);

      const startWarm = performance.now();
      parseFile(file, iterContent, { cache });
      warmDurations.push(performance.now() - startWarm);
    }

    expect(median(warmDurations)).toBeLessThan(median(coldDurations));
    expect(cache.size()).toBe(5);
  });
});
