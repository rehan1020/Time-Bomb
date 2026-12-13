import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { runScan } from '@rehan-shashi/timebomb';
import {
  renderMarkdownReport,
  renderJsonReport,
  renderSarifReport,
} from '@rehan-shashi/timebomb-report';
import {
  computeSha256,
  verifyEnvironment,
  compareOutputs,
} from '../scripts/determinism-hashes.mjs';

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

  it('no-localeCompare-in-shipped-source: scan of shipped source finds zero localeCompare calls (DET-1)', () => {
    const rootDir = path.resolve(__dirname, '..');
    const packagesDir = path.join(rootDir, 'packages');
    const appsDir = path.join(rootDir, 'apps');

    const forbiddenPattern = /\blocaleCompare\b/;
    const violations: Array<{ file: string; line: number; match: string }> = [];

    function checkDirectory(dir: string): void {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);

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
          const content = fs.readFileSync(fullPath, 'utf-8');
          const lines = content.split('\n');
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i]!;
            if (forbiddenPattern.test(line)) {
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

    checkDirectory(packagesDir);
    checkDirectory(appsDir);

    expect(
      violations,
      `Found forbidden localeCompare calls in shipped code: ${JSON.stringify(violations, null, 2)}`,
    ).toEqual([]);
  });

  it('determinism-cross-path: copy fixture to two different dirs, scan produces byte-identical outputs', async () => {
    const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-r1-'));
    const dirA = path.join(tempBase, 'checkout-alpha');
    const dirB = path.join(tempBase, 'checkout-beta');

    try {
      copyDirRecursive(FIXTURE_DIR, dirA);
      copyDirRecursive(FIXTURE_DIR, dirB);

      const graphOutA = path.join(dirA, 'timebomb.graph.json');
      const graphOutB = path.join(dirB, 'timebomb.graph.json');

      const resA = await runScan({
        repoPath: dirA,
        now: SIMULATED_NOW,
        outputGraph: graphOutA,
      });

      const resB = await runScan({
        repoPath: dirB,
        now: SIMULATED_NOW,
        outputGraph: graphOutB,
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
      const graphA = fs.readFileSync(graphOutA, 'utf-8');
      const graphB = fs.readFileSync(graphOutB, 'utf-8');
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

      const graphOut = path.join(checkoutDir, 'timebomb.graph.json');
      const result = await runScan({
        repoPath: checkoutDir,
        now: SIMULATED_NOW,
        outputGraph: graphOut,
      });

      const reportJson = renderJsonReport(result.report);
      const graphJson = fs.readFileSync(graphOut, 'utf-8');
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

  it('graph-not-written-by-default: scan without --graph-out leaves directory untouched', async () => {
    const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-r7d-default-'));
    const checkoutDir = path.join(tempBase, 'my-repo');

    try {
      copyDirRecursive(FIXTURE_DIR, checkoutDir);

      // 1. Scan without outputGraph
      await runScan({
        repoPath: checkoutDir,
        now: SIMULATED_NOW,
      });

      // Assert timebomb.graph.json is NOT created by default
      const defaultGraphFile = path.join(checkoutDir, 'timebomb.graph.json');
      expect(fs.existsSync(defaultGraphFile)).toBe(false);

      // 2. Scan with outputGraph
      const customGraphFile = path.join(tempBase, 'custom.graph.json');
      await runScan({
        repoPath: checkoutDir,
        now: SIMULATED_NOW,
        outputGraph: customGraphFile,
      });

      expect(fs.existsSync(customGraphFile)).toBe(true);
      const parsed = JSON.parse(fs.readFileSync(customGraphFile, 'utf-8'));
      expect(parsed.nodes.length).toBeGreaterThan(0);
      expect(parsed.edges.length).toBeGreaterThan(0);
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

      const graphOut1 = path.join(dir1, 'timebomb.graph.json');
      const graphOut2 = path.join(dir2, 'timebomb.graph.json');

      const res1 = await runScan({ repoPath: dir1, now: SIMULATED_NOW, outputGraph: graphOut1 });
      const res2 = await runScan({ repoPath: dir2, now: SIMULATED_NOW, outputGraph: graphOut2 });

      const findingIds1 = res1.report.findings.map((f) => f.id);
      const findingIds2 = res2.report.findings.map((f) => f.id);
      expect(findingIds1).toEqual(findingIds2);

      const graph1 = JSON.parse(fs.readFileSync(graphOut1, 'utf-8'));
      const graph2 = JSON.parse(fs.readFileSync(graphOut2, 'utf-8'));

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

  it('determinism-cross-path-cascade: cross-path determinism holds for cascade-basic and linkage-all', async () => {
    const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-r7d-cascade-'));
    const cascadeFixtureDir = path.resolve(__dirname, '../fixtures/cascade-basic');
    const linkageFixtureDir = path.resolve(__dirname, '../fixtures/linkage-all');
    const cascadeNow = '2026-12-10T00:00:00.000Z';

    try {
      // 1. Test cascade-basic
      const basicA = path.join(tempBase, 'basic-a');
      const basicB = path.join(tempBase, 'basic-b');
      copyDirRecursive(cascadeFixtureDir, basicA);
      copyDirRecursive(cascadeFixtureDir, basicB);

      const resBasicA = await runScan({
        repoPath: basicA,
        now: cascadeNow,
        outputGraph: path.join(basicA, 'g.json'),
      });
      const resBasicB = await runScan({
        repoPath: basicB,
        now: cascadeNow,
        outputGraph: path.join(basicB, 'g.json'),
      });

      expect(renderJsonReport(resBasicA.report)).toBe(renderJsonReport(resBasicB.report));
      expect(renderMarkdownReport(resBasicA.report)).toBe(renderMarkdownReport(resBasicB.report));
      expect(JSON.stringify(renderSarifReport(resBasicA.report), null, 2)).toBe(
        JSON.stringify(renderSarifReport(resBasicB.report), null, 2),
      );
      expect(fs.readFileSync(path.join(basicA, 'g.json'), 'utf-8')).toBe(
        fs.readFileSync(path.join(basicB, 'g.json'), 'utf-8'),
      );

      // 2. Test linkage-all
      const linkageA = path.join(tempBase, 'linkage-a');
      const linkageB = path.join(tempBase, 'linkage-b');
      copyDirRecursive(linkageFixtureDir, linkageA);
      copyDirRecursive(linkageFixtureDir, linkageB);

      const resLinkageA = await runScan({
        repoPath: linkageA,
        now: cascadeNow,
        outputGraph: path.join(linkageA, 'g.json'),
      });
      const resLinkageB = await runScan({
        repoPath: linkageB,
        now: cascadeNow,
        outputGraph: path.join(linkageB, 'g.json'),
      });

      expect(renderJsonReport(resLinkageA.report)).toBe(renderJsonReport(resLinkageB.report));
      expect(renderMarkdownReport(resLinkageA.report)).toBe(
        renderMarkdownReport(resLinkageB.report),
      );
      expect(JSON.stringify(renderSarifReport(resLinkageA.report), null, 2)).toBe(
        JSON.stringify(renderSarifReport(resLinkageB.report), null, 2),
      );
      expect(fs.readFileSync(path.join(linkageA, 'g.json'), 'utf-8')).toBe(
        fs.readFileSync(path.join(linkageB, 'g.json'), 'utf-8'),
      );
    } finally {
      fs.rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it('id-stability-cascade: mutating file timestamps and creation order does not alter IDs or report', async () => {
    const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-r7d-mtimes-'));
    const cascadeFixtureDir = path.resolve(__dirname, '../fixtures/cascade-basic');
    const cascadeNow = '2026-12-10T00:00:00.000Z';
    const dir1 = path.join(tempBase, 'dir-original');
    const dir2 = path.join(tempBase, 'dir-mutated');

    try {
      copyDirRecursive(cascadeFixtureDir, dir1);
      copyDirRecursive(cascadeFixtureDir, dir2);

      // Mutate mtimes and atimes of all files in dir2
      function mutateTimestamps(dir: string): void {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            mutateTimestamps(fullPath);
          } else {
            // Set arbitrary past time
            const pastTime = new Date('2020-01-01T12:00:00.000Z');
            fs.utimesSync(fullPath, pastTime, pastTime);
          }
        }
      }
      mutateTimestamps(dir2);

      const res1 = await runScan({ repoPath: dir1, now: cascadeNow });
      const res2 = await runScan({ repoPath: dir2, now: cascadeNow });

      // Byte-identical report JSON despite timestamp modifications
      expect(renderJsonReport(res1.report)).toBe(renderJsonReport(res2.report));

      const findingIds1 = res1.report.findings.map((f) => f.id);
      const findingIds2 = res2.report.findings.map((f) => f.id);
      expect(findingIds1).toEqual(findingIds2);
    } finally {
      fs.rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it('determinism-tz-inprocess: in-process cross-TZ scans produce byte-identical JSON, markdown, SARIF, and graph outputs (varies TZ only; ICU locale is fixed at process start)', async () => {
    const cascadeFixtureDir = path.resolve(__dirname, '../fixtures/cascade-basic');
    const cascadeNow = '2026-12-10T00:00:00.000Z';
    const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'timebomb-tz-locale-'));
    const dirA = path.join(tempBase, 'dir-a');
    const dirB = path.join(tempBase, 'dir-b');
    const dirC = path.join(tempBase, 'dir-c');

    copyDirRecursive(cascadeFixtureDir, dirA);
    copyDirRecursive(cascadeFixtureDir, dirB);
    copyDirRecursive(cascadeFixtureDir, dirC);

    const origTZ = process.env.TZ;
    const origLang = process.env.LANG;
    const origLcAll = process.env.LC_ALL;

    try {
      // Run 1: Asia/Kolkata + C locale
      process.env.TZ = 'Asia/Kolkata';
      process.env.LANG = 'C';
      process.env.LC_ALL = 'C';
      const graphOutA = path.join(dirA, 'graph.json');
      const resA = await runScan({
        repoPath: dirA,
        now: cascadeNow,
        outputGraph: graphOutA,
      });
      const jsonA = renderJsonReport(resA.report);
      const mdA = renderMarkdownReport(resA.report);
      const sarifA = JSON.stringify(renderSarifReport(resA.report), null, 2);
      const graphA = fs.readFileSync(graphOutA, 'utf-8');

      // Run 2: America/Los_Angeles + en_US.UTF-8 locale
      process.env.TZ = 'America/Los_Angeles';
      process.env.LANG = 'en_US.UTF-8';
      process.env.LC_ALL = 'en_US.UTF-8';
      const graphOutB = path.join(dirB, 'graph.json');
      const resB = await runScan({
        repoPath: dirB,
        now: cascadeNow,
        outputGraph: graphOutB,
      });
      const jsonB = renderJsonReport(resB.report);
      const mdB = renderMarkdownReport(resB.report);
      const sarifB = JSON.stringify(renderSarifReport(resB.report), null, 2);
      const graphB = fs.readFileSync(graphOutB, 'utf-8');

      // Run 3: Europe/Istanbul + Turkish locale
      process.env.TZ = 'Europe/Istanbul';
      process.env.LANG = 'tr_TR.UTF-8';
      process.env.LC_ALL = 'tr_TR.UTF-8';
      const graphOutC = path.join(dirC, 'graph.json');
      const resC = await runScan({
        repoPath: dirC,
        now: cascadeNow,
        outputGraph: graphOutC,
      });
      const jsonC = renderJsonReport(resC.report);
      const mdC = renderMarkdownReport(resC.report);
      const sarifC = JSON.stringify(renderSarifReport(resC.report), null, 2);
      const graphC = fs.readFileSync(graphOutC, 'utf-8');

      // All outputs must be byte-identical across environments
      expect(jsonA).toBe(jsonB);
      expect(jsonA).toBe(jsonC);

      expect(mdA).toBe(mdB);
      expect(mdA).toBe(mdC);

      expect(sarifA).toBe(sarifB);
      expect(sarifA).toBe(sarifC);

      expect(graphA).toBe(graphB);
      expect(graphA).toBe(graphC);
    } finally {
      if (origTZ !== undefined) process.env.TZ = origTZ;
      else delete process.env.TZ;
      if (origLang !== undefined) process.env.LANG = origLang;
      else delete process.env.LANG;
      if (origLcAll !== undefined) process.env.LC_ALL = origLcAll;
      else delete process.env.LC_ALL;
      fs.rmSync(tempBase, { recursive: true, force: true });
    }
  });

  it('script-self-check: determinism-hashes pure helpers validate environment, hashing, and output comparison', () => {
    // 1. computeSha256
    const knownHash = computeSha256('hello');
    expect(knownHash).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');

    // 2. verifyEnvironment - TZ
    expect(
      verifyEnvironment(
        { TZ: 'America/Los_Angeles' },
        { timeZone: 'America/Los_Angeles', locale: 'en-US' },
      ).valid,
    ).toBe(true);

    expect(
      verifyEnvironment(
        { TZ: 'Bogus/Timezone' },
        { timeZone: 'America/Los_Angeles', locale: 'en-US' },
      ).valid,
    ).toBe(false);

    expect(
      verifyEnvironment(
        { TZ: 'America/New_York' },
        { timeZone: 'America/Los_Angeles', locale: 'en-US' },
      ).valid,
    ).toBe(false);

    // 3. verifyEnvironment - locale
    expect(
      verifyEnvironment({ LC_ALL: 'C' }, { timeZone: 'America/Los_Angeles', locale: 'en-US' })
        .valid,
    ).toBe(true);

    expect(
      verifyEnvironment({ LC_ALL: 'POSIX' }, { timeZone: 'America/Los_Angeles', locale: 'en-US' })
        .valid,
    ).toBe(true);

    expect(
      verifyEnvironment({ LANG: 'tr_TR.UTF-8' }, { timeZone: 'Europe/Istanbul', locale: 'tr-TR' })
        .valid,
    ).toBe(true);

    expect(
      verifyEnvironment({ LC_ALL: 'de_DE.UTF-8' }, { timeZone: 'UTC', locale: 'en-US' }).valid,
    ).toBe(false);

    // 4. compareOutputs
    const identical = compareOutputs(
      { 'a.json': 'content-1', 'b.md': 'content-2' },
      { 'a.json': 'content-1', 'b.md': 'content-2' },
    );
    expect(identical.identical).toBe(true);
    expect(identical.diffs).toEqual([]);

    const differing = compareOutputs(
      { 'a.json': 'content-1', 'b.md': 'content-2' },
      { 'a.json': 'content-different', 'b.md': 'content-2' },
    );
    expect(differing.identical).toBe(false);
    expect(differing.diffs.length).toBe(1);
    expect(differing.diffs[0]).toContain('a.json');
  });
});
