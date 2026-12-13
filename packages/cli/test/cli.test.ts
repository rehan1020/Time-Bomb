import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { CURRENT_SCHEMA_VERSION } from '@rehan-shashi/timebomb-schema';
import {
  runPipeline,
  runScan,
  runExplain,
  runWhatIf,
  runWhyCritical,
  runChokepoints,
  runDiff,
} from '../src/index.js';

const FIXTURE_DIR = path.resolve(__dirname, '../../../fixtures/wp2-parsers');
const SIMULATED_NOW = '2026-03-01T00:00:00.000Z';

describe('@rehan-shashi/timebomb full pipeline & commands', () => {
  it('runs pipeline deterministically (byte-identical reports with same --now)', async () => {
    const res1 = await runPipeline({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
    });

    const res2 = await runPipeline({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
    });

    const json1 = JSON.stringify(res1.report);
    const json2 = JSON.stringify(res2.report);

    expect(json1).toEqual(json2);
    expect(res1.report.findings.length).toBeGreaterThan(0);
    expect(res1.report.graphStats.nodeCount).toBeGreaterThan(0);
  });

  it('runs scan command with various output formats', async () => {
    // Markdown
    const mdResult = await runScan({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
      format: 'markdown',
    });
    expect(mdResult.output).toContain('# Timebomb Scan Report');
    expect(mdResult.output).toContain('## Latent Temporal Findings');
    expect(mdResult.exitCode).toBe(0);

    // JSON
    const jsonResult = await runScan({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
      format: 'json',
    });
    const parsed = JSON.parse(jsonResult.output);
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.findings).toBeInstanceOf(Array);

    // SARIF
    const sarifResult = await runScan({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
      format: 'sarif',
    });
    const parsedSarif = JSON.parse(sarifResult.output);
    expect(parsedSarif.version).toBe('2.1.0');
    expect(parsedSarif.runs[0].tool.driver.name).toBe('Timebomb');

    // HTML
    const htmlResult = await runScan({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
      format: 'html',
    });
    expect(htmlResult.output).toContain('<!DOCTYPE html>');
    expect(htmlResult.output).toContain('💣 Timebomb Scan Report');
  });

  it('triggers fail-on flag when finding meets or exceeds severity', async () => {
    // There are high/critical findings in fixture
    const res = await runScan({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
      failOn: 'low',
    });
    expect(res.exitCode).toBe(1);

    // With an unreachable severity threshold for clean repo:
    const emptyTmp = path.resolve(__dirname, 'empty-test-dir');
    if (!fs.existsSync(emptyTmp)) fs.mkdirSync(emptyTmp);
    try {
      const cleanRes = await runScan({
        repoPath: emptyTmp,
        now: SIMULATED_NOW,
        failOn: 'critical',
      });
      expect(cleanRes.exitCode).toBe(0);
    } finally {
      if (fs.existsSync(emptyTmp)) fs.rmSync(emptyTmp, { recursive: true, force: true });
    }
  });

  it('runs explain command on a finding', async () => {
    const scanRes = await runScan({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
    });

    const targetFinding = scanRes.report.findings[0];
    expect(targetFinding).toBeDefined();

    const explanation = await runExplain({
      repoPath: FIXTURE_DIR,
      findingId: targetFinding.id,
      now: SIMULATED_NOW,
    });

    expect(explanation).toContain(`🔍 Finding Explanation: ${targetFinding.id}`);
    expect(explanation).toContain(`• Detector:      ${targetFinding.detectorId}`);
    expect(explanation).toContain('💥 Blast Radius (Lower Bound):');
    expect(explanation).toContain('🛠️ Remediation:');
  });

  it('runs whatif command for simulated failure and date cutoff', async () => {
    // Date simulation
    const dateSim = await runWhatIf({
      repoPath: FIXTURE_DIR,
      date: '2026-12-31',
      now: SIMULATED_NOW,
    });
    expect(dateSim).toContain('⚡ What-If Simulation: All Failures by Date 2026-12-31');
    expect(dateSim).toContain('• Union Hard Reach:');

    // Target node simulation
    const scanRes = await runScan({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
    });
    const targetNodeId = scanRes.report.findings[0].nodeId;

    const nodeSim = await runWhatIf({
      repoPath: FIXTURE_DIR,
      target: targetNodeId,
      now: SIMULATED_NOW,
    });
    expect(nodeSim).toContain('⚡ What-If Simulation: Simulated Failure of Node');
    expect(nodeSim).toContain(`• Node ID:  ${targetNodeId}`);
  });

  it('runs why-critical command for entrypoint reverse traversal', async () => {
    const scanRes = await runScan({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
    });

    const targetNodeId = scanRes.report.findings[0].nodeId;
    const analysis = await runWhyCritical({
      repoPath: FIXTURE_DIR,
      entryPoint: targetNodeId,
      now: SIMULATED_NOW,
    });

    expect(analysis).toContain('🎯 Criticality Analysis for Entrypoint');
    expect(analysis).toContain(targetNodeId);
  });

  it('runs chokepoints command to list single points of failure', async () => {
    const output = await runChokepoints({
      repoPath: FIXTURE_DIR,
      top: 5,
      now: SIMULATED_NOW,
    });

    expect(output).toContain('🏛️ Single Points of Failure (Chokepoints Ranking - Top 5)');
  });

  it('runs diff command between base and head reports', async () => {
    const scanRes = await runScan({
      repoPath: FIXTURE_DIR,
      now: SIMULATED_NOW,
    });

    const report1 = scanRes.report;
    // Simulate head with one fewer finding and one modified finding
    const report2 = {
      ...report1,
      findings: report1.findings.slice(1),
    };

    const tmpBase = path.resolve(__dirname, 'base-report.json');
    const tmpHead = path.resolve(__dirname, 'head-report.json');

    fs.writeFileSync(tmpBase, JSON.stringify(report1), 'utf-8');
    fs.writeFileSync(tmpHead, JSON.stringify(report2), 'utf-8');

    try {
      const { diff, formatted } = await runDiff({
        base: tmpBase,
        head: tmpHead,
        format: 'markdown',
      });

      expect(diff.resolvedFindings.length).toBe(1);
      expect(formatted).toContain('### 💣 Timebomb Temporal Impact Diff');
      expect(formatted).toContain('Resolved Latent Failures');
    } finally {
      if (fs.existsSync(tmpBase)) fs.unlinkSync(tmpBase);
      if (fs.existsSync(tmpHead)) fs.unlinkSync(tmpHead);
    }
  });
});
