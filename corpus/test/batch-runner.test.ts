import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { runCorpusBatch, isOptedOut, loadOptOutList } from '../src/index.js';

const FIXTURE_DIR = path.resolve(__dirname, '../../fixtures/wp2-parsers');
const SIMULATED_NOW = '2026-03-01T00:00:00.000Z';

describe('Corpus batch runner & opt-out policy', () => {
  it('correctly matches opt-out patterns', () => {
    const patterns = ['private-corp/*', 'my-org/sensitive-app'];
    expect(isOptedOut('private-corp/secret-repo', patterns)).toBe(true);
    expect(isOptedOut('my-org/sensitive-app', patterns)).toBe(true);
    expect(isOptedOut('public-org/open-repo', patterns)).toBe(false);
  });

  it('loads opt-out list from disk and filters out comments', () => {
    const optOutPath = path.resolve(__dirname, '../opt-out.txt');
    const list = loadOptOutList(optOutPath);
    expect(list.length).toBeGreaterThan(0);
    expect(list.some((item) => item.startsWith('#'))).toBe(false);
    expect(list).toContain('private-corp/*');
  });

  it('runs batch scan over targets, honoring opt-outs and producing summary', async () => {
    const outputDir = path.resolve(__dirname, 'test-output');
    const targets = [
      { name: 'private-corp/do-not-scan', path: FIXTURE_DIR },
      { name: 'valid-org/fixture-repo', path: FIXTURE_DIR },
    ];

    try {
      const { stats, reports } = await runCorpusBatch(targets, {
        now: SIMULATED_NOW,
        outputDir,
      });

      expect(stats.totalReposSkippedOptOut).toBe(1);
      expect(stats.totalReposScanned).toBe(1);
      expect(stats.totalFindings).toBeGreaterThan(0);
      expect(reports['valid-org/fixture-repo']).toBeDefined();
      expect(reports['private-corp/do-not-scan']).toBeUndefined();

      expect(fs.existsSync(path.join(outputDir, 'summary.json'))).toBe(true);
      expect(fs.existsSync(path.join(outputDir, 'summary.md'))).toBe(true);
    } finally {
      if (fs.existsSync(outputDir)) {
        fs.rmSync(outputDir, { recursive: true, force: true });
      }
    }
  });
});
