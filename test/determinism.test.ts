import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { runScan } from '@timebomb/cli';
import { renderMarkdownReport, renderJsonReport, renderSarifReport } from '@timebomb/report';

const FIXTURE_DIR = path.resolve(__dirname, '../fixtures/wp2-parsers');
const SIMULATED_NOW = '2026-03-01T00:00:00.000Z';

function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

describe('Phase R1 Acceptance: Identity & Determinism', () => {
  it('no-wall-clock: scan of shipped source finds zero forbidden Date calls', () => {
    const rootDir = path.resolve(__dirname, '..');
    const packagesDir = path.join(rootDir, 'packages');
    const appsDir = path.join(rootDir, 'apps');

    const forbiddenPatterns = [/\bDate\.now\(\)/, /\bnew\s+Date\(\)/];
    const allowedFiles = [path.normalize(path.join(packagesDir, 'core/src/clock.ts'))];

    const violations: Array<{ file: string; line: number; match: string }> = [];

    function checkDirectory(dir: string): void {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        const normPath = path.normalize(fullPath);

        if (entry.isDirectory()) {
          if (
            entry.name === 'node_modules' ||
            entry.name === 'dist' ||
            entry.name === 'test' ||
            entry.name === 'tests' ||
            entry.name === 'fixtures' ||
            entry.name === 'scripts'
          ) {
            continue;
          }
          checkDirectory(fullPath);
        } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
          if (allowedFiles.includes(normPath)) continue;

          const content = fs.readFileSync(fullPath, 'utf-8');
          const lines = content.split('\n');
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i]!;
            for (const pattern of forbiddenPatterns) {
              if (pattern.test(line)) {
                // Ensure it's not a comment or docstring
                const trimmed = line.trim();
                if (!trimmed.startsWith('*') && !trimmed.startsWith('//')) {
                  violations.push({
                    file: path.relative(rootDir, fullPath).replace(/\\/g, '/'),
                    line: i + 1,
                    match: trimmed,
                  });
                }
              }
            }
          }
        }
      }
    }

    checkDirectory(packagesDir);
    checkDirectory(appsDir);

    expect(
      violations,
      `Found forbidden wall-clock Date calls in shipped code: ${JSON.stringify(violations, null, 2)}`,
    ).toEqual([]);
  });

  it('determinism-cross-path: copy fixture to two different dirs, scan produces byte-identical outputs', async () => {
    const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-r1-'));
    const dirA = path.join(tempBase, 'checkout-alpha');
    const dirB = path.join(tempBase, 'checkout-beta');

    try {
      copyDirRecursive(FIXTURE_DIR, dirA);
      copyDirRecursive(FIXTURE_DIR, dirB);

      const resA = await runScan({
        repoPath: dirA,
        now: SIMULATED_NOW,
      });

      const resB = await runScan({
        repoPath: dirB,
        now: SIMULATED_NOW,
      });

      // 1. Report JSON must be byte-identical
      const jsonA = renderJsonReport(resA.report);
      const jsonB = renderJsonReport(resB.report);
      expect(jsonA).toBe(jsonB);

      // 2. Markdown must be byte-identical
      const mdA = renderMarkdownReport(resA.report);
      const mdB = renderMarkdownReport(resB.report);
      expect(mdA).toBe(mdB);

      // 3. SARIF must be byte-identical
      const sarifA = JSON.stringify(renderSarifReport(resA.report), null, 2);
      const sarifB = JSON.stringify(renderSarifReport(resB.report), null, 2);
      expect(sarifA).toBe(sarifB);

      // 4. Graph files must be byte-identical
      const graphA = fs.readFileSync(path.join(dirA, 'timebomb.graph.json'), 'utf-8');
      const graphB = fs.readFileSync(path.join(dirB, 'timebomb.graph.json'), 'utf-8');
      expect(graphA).toBe(graphB);
    } finally {
      fs.rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it('no-absolute-paths: assert no output contains temp dir prefix, drive letters, or absolute paths', async () => {
    const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-r1-paths-'));
    const checkoutDir = path.join(tempBase, 'my-repo');

    try {
      copyDirRecursive(FIXTURE_DIR, checkoutDir);

      const result = await runScan({
        repoPath: checkoutDir,
        now: SIMULATED_NOW,
      });

      const reportJson = renderJsonReport(result.report);
      const graphJson = fs.readFileSync(path.join(checkoutDir, 'timebomb.graph.json'), 'utf-8');
      const sarifJson = JSON.stringify(renderSarifReport(result.report));
      const markdown = renderMarkdownReport(result.report);

      const combined = `${reportJson}\n${graphJson}\n${sarifJson}\n${markdown}`;

      // Must not contain temp base directory
      expect(combined).not.toContain(tempBase.replace(/\\/g, '/'));
      expect(combined).not.toContain(tempBase);

      // In evidence and locations, paths must be relative (no leading drive letter C: or /)
      for (const finding of result.report.findings) {
        for (const ev of finding.evidence) {
          expect(ev.file).not.toMatch(/^[A-Za-z]:/);
          expect(ev.file).not.toMatch(/^(\/|\\)/);
          expect(ev.file).not.toContain('\\');
        }
      }

      const graph = JSON.parse(graphJson);
      for (const node of graph.nodes) {
        if (node.location?.file) {
          expect(node.location.file).not.toMatch(/^[A-Za-z]:/);
          expect(node.location.file).not.toMatch(/^(\/|\\)/);
          expect(node.location.file).not.toContain('\\');
        }
      }

      for (const edge of graph.edges) {
        if (edge.evidence?.file) {
          expect(edge.evidence.file).not.toMatch(/^[A-Za-z]:/);
          expect(edge.evidence.file).not.toMatch(/^(\/|\\)/);
          expect(edge.evidence.file).not.toContain('\\');
        }
      }
    } finally {
      fs.rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it('id-stability: node and finding IDs for the fixture are stable across directories', async () => {
    const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-r1-ids-'));
    const dir1 = path.join(tempBase, 'run-1');
    const dir2 = path.join(tempBase, 'run-2');

    try {
      copyDirRecursive(FIXTURE_DIR, dir1);
      copyDirRecursive(FIXTURE_DIR, dir2);

      const res1 = await runScan({ repoPath: dir1, now: SIMULATED_NOW });
      const res2 = await runScan({ repoPath: dir2, now: SIMULATED_NOW });

      const findingIds1 = res1.report.findings.map((f) => f.id);
      const findingIds2 = res2.report.findings.map((f) => f.id);
      expect(findingIds1).toEqual(findingIds2);

      const graph1 = JSON.parse(fs.readFileSync(path.join(dir1, 'timebomb.graph.json'), 'utf-8'));
      const graph2 = JSON.parse(fs.readFileSync(path.join(dir2, 'timebomb.graph.json'), 'utf-8'));

      const nodeIds1 = graph1.nodes.map((n: any) => n.id);
      const nodeIds2 = graph2.nodes.map((n: any) => n.id);
      expect(nodeIds1).toEqual(nodeIds2);

      const edgeIds1 = graph1.edges.map((e: any) => `${e.from}->${e.to}`);
      const edgeIds2 = graph2.edges.map((e: any) => `${e.from}->${e.to}`);
      expect(edgeIds1).toEqual(edgeIds2);
    } finally {
      fs.rmSync(tempBase, { recursive: true, force: true });
    }
  });
});
