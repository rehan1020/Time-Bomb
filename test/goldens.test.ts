import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { runPipeline } from '../packages/cli/src/pipeline.js';
import { runDiff } from '../packages/cli/src/commands/diff.js';
import { stableStringify } from '../packages/schema/src/index.js';
import {
  renderJsonReport,
  renderMarkdownReport,
  renderSarifJson,
} from '../packages/report/src/index.js';

const PINNED_NOW = '2026-12-10T00:00:00.000Z';
const FROZEN_EOL_SNAPSHOT = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, '../fixtures/wp5-eol/frozen-golden-snapshot.json'),
    'utf-8',
  ),
);
const FIXTURES = [
  'cascade-basic',
  'cascade-optional',
  'cascade-observes',
  'cascade-unresolved',
  'cascade-declared',
  'linkage-all',
  'helm-basic',
  'callgraph-basic',
] as const;

describe('Phase R7d Acceptance: Stored Goldens Verification', () => {
  for (const name of FIXTURES) {
    it(`golden-${name}: scanned output matches stored goldens byte-for-byte`, async () => {
      const fixtureDir = path.resolve(__dirname, `../fixtures/${name}`);
      const expectedDir = path.join(fixtureDir, 'expected');

      expect(fs.existsSync(expectedDir), `expected/ folder must exist for fixture ${name}`).toBe(
        true,
      );

      const expectedReportJson = fs.readFileSync(path.join(expectedDir, 'report.json'), 'utf-8');
      const expectedGraphJson = fs.readFileSync(path.join(expectedDir, 'graph.json'), 'utf-8');
      const expectedReportMd = fs.readFileSync(path.join(expectedDir, 'report.md'), 'utf-8');
      const expectedSarif = fs.readFileSync(path.join(expectedDir, 'report.sarif'), 'utf-8');

      const result = await runPipeline({
        repoPath: fixtureDir,
        repoRef: name,
        now: PINNED_NOW,
        eolSnapshot: FROZEN_EOL_SNAPSHOT,
      });

      const actualReportJson = renderJsonReport(result.report);
      const actualGraphJson =
        stableStringify(result.graphStore.toGraph(name, result.report.clock.now), 2) + '\n';
      const actualReportMd =
        renderMarkdownReport(result.report, { breakdowns: result.findingBreakdowns }) + '\n';
      const actualSarif = renderSarifJson(result.report) + '\n';

      // 1. Report JSON must match byte-for-byte
      expect(actualReportJson).toBe(expectedReportJson);

      // 2. Graph JSON must match byte-for-byte
      expect(actualGraphJson).toBe(expectedGraphJson);

      // 3. Markdown Report must match byte-for-byte
      expect(actualReportMd).toBe(expectedReportMd);

      // 4. SARIF must match byte-for-byte
      expect(actualSarif).toBe(expectedSarif);
    });
  }

  it('golden-diff-scenario: diff output matches stored goldens byte-for-byte', async () => {
    const baseDir = path.resolve(__dirname, '../fixtures/diff-base');
    const headDir = path.resolve(__dirname, '../fixtures/diff-head');
    const expectedDir = path.join(headDir, 'expected');

    const expectedDiffMd = fs.readFileSync(path.join(expectedDir, 'diff.md'), 'utf-8');
    const expectedDiffJson = fs.readFileSync(path.join(expectedDir, 'diff.json'), 'utf-8');

    const resultMd = await runDiff({
      base: baseDir,
      head: headDir,
      format: 'markdown',
      now: PINNED_NOW,
    });

    const resultJson = await runDiff({
      base: baseDir,
      head: headDir,
      format: 'json',
      now: PINNED_NOW,
    });

    expect(resultMd.formatted + '\n').toBe(expectedDiffMd);
    expect(resultJson.formatted + '\n').toBe(expectedDiffJson);
  });
});
