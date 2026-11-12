import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { loadTimebombConfig } from '../packages/core/src/config.js';
import { runPipeline } from '../packages/cli/src/pipeline.js';
import {
  renderJsonReport,
  renderMarkdownReport,
  renderSarifReport,
} from '../packages/report/src/index.js';

const PINNED_NOW = '2026-12-10T00:00:00.000Z';

describe('Phase R10d: Self-Scan Classification & Test-Data Ignore Verification', () => {
  it('self-scan-doc-exists: docs/self-scan.md exists and contains required sections and classification labels', () => {
    const docPath = path.resolve(__dirname, '../docs/self-scan.md');
    expect(fs.existsSync(docPath), 'docs/self-scan.md must exist').toBe(true);

    const content = fs.readFileSync(docPath, 'utf-8');
    expect(content).toContain('# Timebomb Self-Scan Classification & Baseline');
    expect(content).toContain('agent-proposed; human confirmation pending');
    expect(content).toContain('Top-3 Findings by Multi-Factor Rank Score');
    expect(content).toContain('Shipped Code Findings & Open Follow-ups');
    expect(content).toContain('Complete Findings Classification Table');
    expect(content).toContain('.timebomb.yml');
    expect(content).toContain('Follow-up TB-FOLLOWUP-01: Root Node.js Engine Target EOL');
    expect(content).toContain(
      'Follow-up TB-FOLLOWUP-02: Comment Regex Example Matching in Detector',
    );

    // Classification labels must all be among allowed set
    const rows = content.split('\n').filter((l) => l.startsWith('| `find_'));
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(
        r.includes('**real**') ||
          r.includes('**fixture/test-data**') ||
          r.includes('**false-positive**') ||
          r.includes('**unsure**'),
      ).toBe(true);
    }
  });

  it('root-config-ignores-only-test-data: root .timebomb.yml ignores only fixtures, expected, or test directories', () => {
    const configPath = path.resolve(__dirname, '../.timebomb.yml');
    expect(fs.existsSync(configPath), 'Root .timebomb.yml must exist').toBe(true);

    const raw = fs.readFileSync(configPath, 'utf-8');
    const lines = raw.split('\n');
    const ignoreLines = lines
      .map((l) => l.trim())
      .filter((l) => l.startsWith('-'))
      .map((l) => l.replace(/^-\s*['"]?/, '').replace(/['"]?\s*$/, ''));

    expect(ignoreLines.length).toBeGreaterThan(0);

    for (const pattern of ignoreLines) {
      const isTestDataOnly =
        pattern.includes('fixtures') || pattern.includes('expected') || pattern.includes('test');
      expect(
        isTestDataOnly,
        `Ignore pattern "${pattern}" must only target fixtures, expected, or test directories`,
      ).toBe(true);
    }
  });

  it('self-scan-deterministic: two self-scans from dual directory copies produce byte-identical output', async () => {
    const tmpA = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-self-scan-a-'));
    const tmpB = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-self-scan-b-'));

    try {
      // Copy minimal sample of monorepo content to dual dirs to test cross-directory determinism
      const filesToCopy = [
        'package.json',
        '.timebomb.yml',
        'packages/cli/package.json',
        'packages/detectors/package.json',
      ];

      for (const rel of filesToCopy) {
        const src = path.resolve(__dirname, '..', rel);
        if (fs.existsSync(src)) {
          fs.mkdirSync(path.dirname(path.join(tmpA, rel)), { recursive: true });
          fs.mkdirSync(path.dirname(path.join(tmpB, rel)), { recursive: true });
          fs.copyFileSync(src, path.join(tmpA, rel));
          fs.copyFileSync(src, path.join(tmpB, rel));
        }
      }

      const resA = await runPipeline({ repoPath: tmpA, now: PINNED_NOW });
      const resB = await runPipeline({ repoPath: tmpB, now: PINNED_NOW });

      const jsonA = renderJsonReport(resA.report);
      const jsonB = renderJsonReport(resB.report);
      expect(jsonA).toBe(jsonB);

      const mdA = renderMarkdownReport(resA.report);
      const mdB = renderMarkdownReport(resB.report);
      expect(mdA).toBe(mdB);

      const sarifA = JSON.stringify(renderSarifReport(resA.report), null, 2);
      const sarifB = JSON.stringify(renderSarifReport(resB.report), null, 2);
      expect(sarifA).toBe(sarifB);
    } finally {
      fs.rmSync(tmpA, { recursive: true, force: true });
      fs.rmSync(tmpB, { recursive: true, force: true });
    }
  });

  it('self-scan-doc-no-stale-date: asserts docs/self-scan.md does not contain "ahead of April 2026" or present Node 20 EOL as future (Y4)', () => {
    const docPath = path.resolve(__dirname, '../docs/self-scan.md');
    expect(fs.existsSync(docPath), 'docs/self-scan.md must exist').toBe(true);
    const content = fs.readFileSync(docPath, 'utf-8');

    // Must not state "ahead of April 2026"
    expect(content).not.toContain('ahead of April 2026');

    // Must state that Node 20 reached end-of-life on 2026-04-30 (which is in the past relative to the project clock)
    expect(content).toMatch(/2026-04-30/);
    expect(content.toLowerCase()).toMatch(/in the past|past relative|already/);
  });

  it('adr-runtimes-status-proposed: asserts new ADR exists with Status PROPOSED and HUMAN placeholder (Y4)', () => {
    const adrPath = path.resolve(__dirname, '../docs/decisions/004-supported-runtimes.md');
    expect(
      fs.existsSync(adrPath),
      'ADR 004 must exist at docs/decisions/004-supported-runtimes.md',
    ).toBe(true);
    const content = fs.readFileSync(adrPath, 'utf-8');

    expect(content).toMatch(/Status:\s*PROPOSED|## Status\s*\n\s*PROPOSED/i);
    expect(content).toContain('HUMAN:');
    expect(content).toMatch(/>=22/);
    expect(content).toMatch(/20\.x/);
  });
});
