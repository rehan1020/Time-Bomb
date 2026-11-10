import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { runPilotScan } from '../corpus/pilot/scan.mjs';
import { summarizeLabels } from '../corpus/pilot/summarize.mjs';
import { runPipeline } from '../packages/cli/src/pipeline.js';
import { ALL_DETECTORS, Detector } from '../packages/detectors/src/index.js';

describe('Pilot Precision Tooling & Experimental Tier (Phase R10e)', () => {
  const syntheticCsvPath = path.resolve('fixtures/pilot/synthetic-labels.csv');
  const expectedSummaryPath = path.resolve('fixtures/pilot/expected-summary.txt');
  const fixtureDir = path.resolve('fixtures/cascade-basic');

  it('pilot-labels-schema: header and columns match specification', () => {
    const csvContent = fs.readFileSync(syntheticCsvPath, 'utf-8');
    const firstLine = csvContent.split(/\r?\n/)[0];
    const columns = firstLine.split(',');

    expect(columns).toEqual([
      'repo',
      'detector',
      'file',
      'startLine',
      'endLine',
      'findingId',
      'label',
      'notes',
    ]);
  });

  it('pilot-summarize-golden: runs summarize against synthetic fixture and matches golden byte-for-byte', () => {
    const csvContent = fs.readFileSync(syntheticCsvPath, 'utf-8');
    const expectedSummary = fs.readFileSync(expectedSummaryPath, 'utf-8');

    const actualSummary = summarizeLabels({
      labelsCsvContent: csvContent,
      labelsDir: path.dirname(syntheticCsvPath),
      anonymize: false,
    });

    // Normalize line endings to LF for byte-exact comparison
    const normActual = actualSummary.replace(/\r\n/g, '\n');
    const normExpected = expectedSummary.replace(/\r\n/g, '\n');

    expect(normActual).toBe(normExpected);
  });

  it('pilot-summarize-rejects-bad-labels: invalid label fails with offending row number', () => {
    const badCsv = [
      'repo,detector,file,startLine,endLine,findingId,label,notes',
      'repo-1,TB-CERT-001,cert.pem,1,10,id1,TP,',
      'repo-1,TB-CERT-001,cert.pem,1,10,id2,INVALID_LABEL,notes',
    ].join('\n');

    expect(() =>
      summarizeLabels({
        labelsCsvContent: badCsv,
      }),
    ).toThrowError(/Row 3.*INVALID_LABEL/);
  });

  it('pilot-out-gitignored: asserts .gitignore contains pilot-out/ and **/pilot-out/**', () => {
    const gitignoreContent = fs.readFileSync('.gitignore', 'utf-8');
    expect(gitignoreContent).toContain('pilot-out/');
    expect(gitignoreContent).toContain('**/pilot-out/**');
  });

  it('experimental-excluded-by-default: dummy experimental detector omitted and diagnostic emitted', async () => {
    const dummyDetector: Detector = {
      id: 'TB-EXP-001',
      name: 'Experimental Test Detector',
      experimental: true,
      detect: () => [
        {
          id: 'tb-exp-001:test.ts:1:dummy',
          detectorId: 'TB-EXP-001',
          severity: 'medium',
          confidence: 'heuristic',
          category: 'temporal',
          title: 'Exp Finding',
          description: 'Exp Description',
          remediation: 'None',
          evidence: [{ file: 'test.ts', startLine: 1, endLine: 1, snippet: 'dummy' }],
          daysRemaining: 10,
        },
      ],
    };

    const result = await runPipeline({
      repoPath: fixtureDir,
      customDetectors: [...ALL_DETECTORS, dummyDetector],
      includeExperimental: false,
    });

    const hasExpFinding = result.report.findings.some((f) => f.detectorId === 'TB-EXP-001');
    expect(hasExpFinding).toBe(false);

    const hasExpDiagnostic = result.report.diagnostics?.some(
      (d) => d.code === 'EXPERIMENTAL_DETECTORS_EXCLUDED',
    );
    expect(hasExpDiagnostic).toBe(true);
  });

  it('experimental-included-with-flag: dummy experimental detector included when --include-experimental is set', async () => {
    const dummyDetector: Detector = {
      id: 'TB-EXP-001',
      name: 'Experimental Test Detector',
      experimental: true,
      detect: () => [
        {
          id: 'tb-exp-001:test.ts:1:dummy',
          detectorId: 'TB-EXP-001',
          severity: 'medium',
          confidence: 'heuristic',
          category: 'temporal',
          title: 'Exp Finding',
          description: 'Exp Description',
          remediation: 'None',
          evidence: [{ file: 'test.ts', startLine: 1, endLine: 1, snippet: 'dummy' }],
          daysRemaining: 10,
        },
      ],
    };

    const result = await runPipeline({
      repoPath: fixtureDir,
      customDetectors: [...ALL_DETECTORS, dummyDetector],
      includeExperimental: true,
    });

    const hasExpFinding = result.report.findings.some((f) => f.detectorId === 'TB-EXP-001');
    expect(hasExpFinding).toBe(true);

    const hasExpDiagnostic = result.report.diagnostics?.some(
      (d) => d.code === 'EXPERIMENTAL_DETECTORS_EXCLUDED',
    );
    expect(hasExpDiagnostic).toBe(false);
  });

  it('pilot-scan-deterministic: scan fixture clones twice into two out dirs; byte-identical outputs', async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-pilot-test-'));
    const clonesDir = path.join(tempRoot, 'clones');
    const outDir1 = path.join(tempRoot, 'out1');
    const outDir2 = path.join(tempRoot, 'out2');

    // Create two mock repo clones
    const repoA = path.join(clonesDir, 'repo-a');
    const repoB = path.join(clonesDir, 'repo-b');
    const repoOpt = path.join(clonesDir, 'repo-opted');

    fs.mkdirSync(path.join(repoA, 'src'), { recursive: true });
    fs.mkdirSync(path.join(repoB, 'src'), { recursive: true });
    fs.mkdirSync(repoOpt, { recursive: true });

    fs.writeFileSync(
      path.join(repoA, 'src/todo.js'),
      '// TODO(2027-01-01): scheduled cleanup\n',
      'utf-8',
    );
    fs.writeFileSync(
      path.join(repoB, 'src/todo.js'),
      '// TODO(2027-02-01): scheduled cleanup\n',
      'utf-8',
    );
    fs.writeFileSync(path.join(repoOpt, '.timebomb-pilot-opt-out'), 'opt-out\n', 'utf-8');

    try {
      const scan1 = await runPilotScan({
        clonesDir,
        now: '2026-12-10T00:00:00.000Z',
        outDir: outDir1,
      });

      const scan2 = await runPilotScan({
        clonesDir,
        now: '2026-12-10T00:00:00.000Z',
        outDir: outDir2,
      });

      expect(scan1.scannedRepos).toBe(2);
      expect(scan1.skippedRepos).toBe(1);
      expect(scan2.scannedRepos).toBe(2);
      expect(scan2.skippedRepos).toBe(1);

      // Verify labels.csv is byte-identical
      const labels1 = fs.readFileSync(path.join(outDir1, 'labels.csv'), 'utf-8');
      const labels2 = fs.readFileSync(path.join(outDir2, 'labels.csv'), 'utf-8');
      expect(labels1).toBe(labels2);

      // Verify skipped.csv is byte-identical
      const skipped1 = fs.readFileSync(path.join(outDir1, 'skipped.csv'), 'utf-8');
      const skipped2 = fs.readFileSync(path.join(outDir2, 'skipped.csv'), 'utf-8');
      expect(skipped1).toBe(skipped2);

      // Verify report JSONs are byte-identical
      const repoAReport1 = fs.readFileSync(path.join(outDir1, 'repo-a.report.json'), 'utf-8');
      const repoAReport2 = fs.readFileSync(path.join(outDir2, 'repo-a.report.json'), 'utf-8');
      expect(repoAReport1).toBe(repoAReport2);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
