import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import {
  createNodeId,
  compareCodepoints,
  canonicalizeRepoPath,
  sanitizePathForDisplay,
  analyzeRepoPathPortability,
  IdCollisionRegistry,
  stableStringify,
} from '@rehan-shashi/timebomb-schema';
import {
  walkRepository,
  DEFAULT_TIMEBOMB_CONFIG,
  TimebombClock,
} from '@rehan-shashi/timebomb-core';
import { parseFile } from '@rehan-shashi/timebomb-parsers';
import { runAllDetectors } from '@rehan-shashi/timebomb-detectors';
import { runAllExtractors } from '@rehan-shashi/timebomb-extractors';
import {
  renderJsonReport,
  renderMarkdownReport,
  renderSarifJson,
} from '@rehan-shashi/timebomb-report';
import { scoreFinding } from '@rehan-shashi/timebomb-scoring';
import { runPipeline } from '@rehan-shashi/timebomb';

const ROOT_DIR = path.resolve(__dirname, '..');

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', 'test', 'tests', 'fixtures', 'scripts'].includes(entry.name)) {
        continue;
      }
      walkSourceFiles(full, out);
    } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
      out.push(full);
    }
  }
  return out;
}

describe('Phase R12 Acceptance: Determinism II (DET-2, DET-3, PORT-1)', () => {
  it('no-wallclock-budgets-in-output-path: zero wall-clock budget/timeout APIs in shipped code outside clock.ts and outer CLI watchdog', () => {
    const srcFiles = [
      ...walkSourceFiles(path.join(ROOT_DIR, 'packages')),
      ...walkSourceFiles(path.join(ROOT_DIR, 'apps')),
    ];
    const forbidden = [
      /\bsetTimeout\b/,
      /\bsetInterval\b/,
      /\bperformance\.now\b/,
      /\bAbortController\b/,
      /\bperFileTimeoutMs\b/,
      /\btimeoutMs\b/,
    ];
    const allowlist = new Set([
      path.normalize(path.join(ROOT_DIR, 'packages/core/src/clock.ts')),
      path.normalize(path.join(ROOT_DIR, 'packages/cli/src/bin/timebomb.ts')),
    ]);

    const violations: string[] = [];
    for (const file of srcFiles) {
      if (allowlist.has(path.normalize(file))) continue;
      const lines = fs.readFileSync(file, 'utf-8').split(/\r\n|\r|\n/);
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        for (const pat of forbidden) {
          if (pat.test(line)) {
            violations.push(
              `${path.relative(ROOT_DIR, file).replace(/\\/g, '/')}:${i + 1}: ${trimmed}`,
            );
          }
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it('no-transcendental-math-in-scoring: zero Math.exp/log/pow/sqrt in shipped scoring, graph, detectors, extractors, cli, report (SVG layout allowlisted)', () => {
    const targetDirs = [
      path.join(ROOT_DIR, 'packages/scoring/src'),
      path.join(ROOT_DIR, 'packages/graph/src'),
      path.join(ROOT_DIR, 'packages/detectors/src'),
      path.join(ROOT_DIR, 'packages/extractors/src'),
      path.join(ROOT_DIR, 'packages/cli/src'),
      path.join(ROOT_DIR, 'packages/report/src'),
      path.join(ROOT_DIR, 'packages/core/src'),
      path.join(ROOT_DIR, 'packages/parsers/src'),
      path.join(ROOT_DIR, 'packages/schema/src'),
      path.join(ROOT_DIR, 'apps/web/src'),
    ];
    const allowlist = new Set([
      // SVG radial layout trig/radius only; never enters ranking or scoring
      path.normalize(path.join(ROOT_DIR, 'apps/web/src/layout.ts')),
    ]);
    const srcFiles = targetDirs.flatMap((d) => walkSourceFiles(d));
    const forbidden = /\bMath\.(exp|log|log10|log2|pow|sqrt|sin|cos|tan|atan2)\b/;
    const violations: string[] = [];

    for (const file of srcFiles) {
      if (allowlist.has(path.normalize(file))) continue;
      const lines = fs.readFileSync(file, 'utf-8').split(/\r\n|\r|\n/);
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (forbidden.test(line)) {
          violations.push(
            `${path.relative(ROOT_DIR, file).replace(/\\/g, '/')}:${i + 1}: ${trimmed}`,
          );
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it('rank-extreme-inputs-stable: scoring uses integer-accurate fixed-point arithmetic and remains stable for extreme inputs', () => {
    const node = {
      id: 'node_ext',
      type: 'endpoint' as const,
      label: 'POST /x',
      location: { file: 'a.ts', startLine: 1, endLine: 1 },
      env: 'prod' as const,
    };
    const finding = {
      id: 'find_ext',
      detectorId: 'TB-CERT-001',
      nodeId: node.id,
      detonatesAt: '2026-12-01T00:00:00.000Z',
      daysRemaining: -100000,
      severity: 'critical' as const,
      confidence: 'exact' as const,
      evidence: [{ file: 'a.ts', startLine: 1, endLine: 1 }],
      remediation: { suggestion: 'Fix' },
    };

    // 3 degraded reaches = 1.2 exactly (not 1.2000000000000002), failureModeFactor 0.5 -> finalScore 0.6
    const s3Deg = scoreFinding(
      finding,
      {
        findingId: 'find_ext',
        hardReach: 0,
        degradedReach: 3,
        entryPoints: [],
        paths: [],
        lowerBound: true,
      },
      node,
    );
    expect(s3Deg.reachFactor).toBe(1.2);
    expect(s3Deg.finalScore).toBe(0.6);
    expect(s3Deg.finalScoreHundredths).toBe(60);

    // Reach 0 floors to 1.0
    const sZero = scoreFinding(
      finding,
      {
        findingId: 'find_ext',
        hardReach: 0,
        degradedReach: 0,
        entryPoints: [],
        paths: [],
        lowerBound: true,
      },
      node,
    );
    expect(sZero.reachFactor).toBe(1);

    // Extreme reach 1e6 + 1e6 degraded = 1,400,000 exact without BigInt/float overflow
    const sMillion = scoreFinding(
      finding,
      {
        findingId: 'find_ext',
        hardReach: 1_000_000,
        degradedReach: 1_000_000,
        entryPoints: [node.id],
        paths: [],
        lowerBound: true,
      },
      node,
    );
    expect(Number.isFinite(sMillion.finalScore)).toBe(true);
    expect(sMillion.reachFactor).toBe(1_400_000);
    expect(sMillion.finalScore).toBe(1_400_000);

    // Extreme daysRemaining positive/negative gives identical score
    const sFarFuture = scoreFinding(
      { ...finding, daysRemaining: 1_000_000 },
      {
        findingId: 'find_ext',
        hardReach: 1_000_000,
        degradedReach: 1_000_000,
        entryPoints: [node.id],
        paths: [],
        lowerBound: true,
      },
      node,
    );
    expect(sFarFuture.finalScore).toBe(sMillion.finalScore);
  });

  it('stable-serialize-only: bare JSON.stringify is banned in shipped output paths and report JSON keys are lexicographically sorted', () => {
    const srcFiles = [
      ...walkSourceFiles(path.join(ROOT_DIR, 'packages')),
      ...walkSourceFiles(path.join(ROOT_DIR, 'apps')),
    ];
    const allowlist = new Set([
      path.normalize(path.join(ROOT_DIR, 'packages/schema/src/serialize.ts')),
      path.normalize(path.join(ROOT_DIR, 'packages/schema/src/docs/generate-docs.ts')),
      path.normalize(path.join(ROOT_DIR, 'packages/eol-data/src/scripts/refresh-eol.ts')),
    ]);

    const violations: string[] = [];
    for (const file of srcFiles) {
      if (allowlist.has(path.normalize(file))) continue;
      const lines = fs.readFileSync(file, 'utf-8').split(/\r\n|\r|\n/);
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (/\bJSON\.stringify\s*\(/.test(line)) {
          violations.push(
            `${path.relative(ROOT_DIR, file).replace(/\\/g, '/')}:${i + 1}: ${trimmed}`,
          );
        }
      });
    }
    expect(violations).toEqual([]);

    // Verify rendered JSON top-level keys are lexicographically sorted by codepoint
    const json = renderJsonReport({
      schemaVersion: '1.1.0',
      repoRef: 'test',
      scannedAt: '2026-12-10T00:00:00.000Z',
      clock: { now: '2026-12-10T00:00:00.000Z', isSimulated: true },
      findings: [],
      graphStats: { nodeCount: 0, edgeCount: 0 },
      chokepoints: [],
      impacts: [],
    });
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const keys = Object.keys(parsed);
    expect(keys).toEqual([...keys].sort(compareCodepoints));
  });

  it('nfd-nfc-identical-ids: NFD and NFC Unicode equivalent paths produce identical node IDs', () => {
    const nfc = 'src/caf\u00e9/cert.pem';
    const nfd = 'src/cafe\u0301/cert.pem';
    expect(nfc).not.toBe(nfd);
    expect(createNodeId('cert', nfc, 1, 'label')).toBe(createNodeId('cert', nfd, 1, 'label'));
  });

  it('crlf-golden-guard: .gitattributes enforces LF on goldens and no stored golden file contains CR', () => {
    const gitattributesPath = path.join(ROOT_DIR, '.gitattributes');
    expect(fs.existsSync(gitattributesPath), '.gitattributes must exist').toBe(true);
    const ga = fs.readFileSync(gitattributesPath, 'utf-8');
    expect(ga).toContain('eol=lf');

    const fixturesDir = path.join(ROOT_DIR, 'fixtures');
    const crFiles: string[] = [];
    for (const fixture of fs.readdirSync(fixturesDir)) {
      const expDir = path.join(fixturesDir, fixture, 'expected');
      if (!fs.existsSync(expDir)) continue;
      for (const file of fs.readdirSync(expDir)) {
        const full = path.join(expDir, file);
        const buf = fs.readFileSync(full);
        if (buf.includes(0x0d)) {
          crFiles.push(path.relative(ROOT_DIR, full).replace(/\\/g, '/'));
        }
      }
    }
    expect(crFiles).toEqual([]);
  });

  it('lone-cr-line-numbers: LF, CRLF, and lone CR line endings yield identical parse line numbers and detector findings', () => {
    const codeLf = [
      'import express from "express";',
      '// TODO(2026-01-01): remove temporary shim',
      'const x = 1;',
    ].join('\n');
    const codeCrLf = codeLf.replace(/\n/g, '\r\n');
    const codeLoneCr = codeLf.replace(/\n/g, '\r');
    const codeWithBom = '\uFEFF' + codeLf;

    const pLf = parseFile('src/app.ts', codeLf, { relativePath: 'src/app.ts' });
    const pCrLf = parseFile('src/app.ts', codeCrLf, { relativePath: 'src/app.ts' });
    const pLoneCr = parseFile('src/app.ts', codeLoneCr, { relativePath: 'src/app.ts' });
    const pBom = parseFile('src/app.ts', codeWithBom, { relativePath: 'src/app.ts' });

    expect(pLoneCr.ast.children.length).toBe(pLf.ast.children.length);
    expect(pLoneCr.ast.children[1]?.startPosition.row).toBe(2);
    expect(pCrLf.ast.children[1]?.startPosition.row).toBe(2);
    expect(pBom.ast.children[0]?.startPosition.column).toBe(1);

    const clock = new TimebombClock('2026-12-10T00:00:00.000Z');
    const makeCtx = (pf: ReturnType<typeof parseFile>) => ({
      files: [pf],
      clock,
      config: DEFAULT_TIMEBOMB_CONFIG,
    });

    const fLf = runAllDetectors(makeCtx(pLf));
    const fCrLf = runAllDetectors(makeCtx(pCrLf));
    const fLoneCr = runAllDetectors(makeCtx(pLoneCr));
    const fBom = runAllDetectors(makeCtx(pBom));

    expect(fLoneCr.length).toBeGreaterThan(0);
    expect(fLoneCr).toEqual(fLf);
    expect(fCrLf).toEqual(fLf);
    expect(fBom).toEqual(fLf);
  });

  it('utf16-policy: UTF-16 BOM/NUL-interleaved files are skipped with explicit utf16_encoding reason and diagnostic, and invalid UTF-8 is replaced deterministically', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r12-utf16-'));
    try {
      // UTF-16 LE BOM + "const x = 1;"
      const utf16LeBuf = Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from('const x = 1;', 'utf16le'),
      ]);
      fs.writeFileSync(path.join(tempDir, 'utf16le.ts'), utf16LeBuf);

      // Invalid UTF-8 sequence (0xFF 0xFE is UTF-16 BOM, so use lone 0x80 0xFF in text)
      const invalidUtf8Buf = Buffer.from([0x61, 0x20, 0x80, 0xff, 0x20, 0x62, 0x0a]);
      fs.writeFileSync(path.join(tempDir, 'bad-utf8.ts'), invalidUtf8Buf);

      const walk = await walkRepository(tempDir, DEFAULT_TIMEBOMB_CONFIG);
      const utf16Skipped = walk.skipped.find((s) => s.path === 'utf16le.ts');
      expect(utf16Skipped).toBeDefined();
      expect(utf16Skipped?.reason).toBe('utf16_encoding');

      const badUtf8File = walk.files.find((f) => f.relativePath === 'bad-utf8.ts');
      expect(badUtf8File).toBeDefined();
      expect(badUtf8File?.content).toBe('a \uFFFD\uFFFD b\n');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('case-collision-diagnostic: detects case-colliding and NFD/NFC normalization-colliding files in pipeline diagnostics', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r12-col-'));
    try {
      fs.writeFileSync(path.join(tempDir, 'index.ts'), 'export const a = 1;\n');
      const res = await runPipeline({
        repoPath: tempDir,
        now: '2026-12-10T00:00:00.000Z',
        // Inject virtual file list simulating Linux checkout with case & normalization collisions
        walkFilesOverride: [
          {
            path: path.join(tempDir, 'Auth.ts'),
            relativePath: 'Auth.ts',
            content: 'export const x = 1;\n',
            contentHash: 'h1',
            sizeBytes: 20,
          },
          {
            path: path.join(tempDir, 'auth.ts'),
            relativePath: 'auth.ts',
            content: 'export const x = 2;\n',
            contentHash: 'h2',
            sizeBytes: 20,
          },
          {
            path: path.join(tempDir, 'caf\u00e9.ts'),
            relativePath: 'caf\u00e9.ts',
            content: 'export const c = 1;\n',
            contentHash: 'h3',
            sizeBytes: 20,
          },
          {
            path: path.join(tempDir, 'cafe\u0301.ts'),
            relativePath: 'cafe\u0301.ts',
            content: 'export const c = 2;\n',
            contentHash: 'h4',
            sizeBytes: 20,
          },
        ],
      } as any);

      const caseDiag = res.diagnostics.find((d) => d.code === 'PATH_CASE_COLLISION');
      expect(caseDiag).toBeDefined();
      expect(caseDiag?.message).toContain('Auth.ts');
      expect(caseDiag?.message).toContain('auth.ts');

      const normDiag = res.diagnostics.find((d) => d.code === 'PATH_NORMALIZATION_COLLISION');
      expect(normDiag).toBeDefined();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('determinism-cross-os-compare: CI defines cross-OS determinism matrix (ubuntu, windows, macos) and final hash comparison', () => {
    const ci = fs.readFileSync(path.join(ROOT_DIR, '.github/workflows/ci.yml'), 'utf-8');
    expect(ci).toContain('ubuntu-latest');
    expect(ci).toContain('windows-latest');
    expect(ci).toContain('macos-latest');
    expect(ci).toMatch(/determinism-cross-os/);
  });

  it('determinism-slow-machine-sim: artificial async delays and CLI watchdog never alter outputs; CLI watchdog aborts cleanly with exit code 4', async () => {
    const fixtureDir = path.join(ROOT_DIR, 'fixtures/cascade-basic');
    const now = '2026-12-10T00:00:00.000Z';

    const fast = await runPipeline({ repoPath: fixtureDir, repoRef: 'cascade-basic', now });
    const slow = await runPipeline({
      repoPath: fixtureDir,
      repoRef: 'cascade-basic',
      now,
      onFileBudgetHook: async () => {
        await new Promise((r) => setTimeout(r, 5));
      },
    });

    expect(renderJsonReport(slow.report)).toBe(renderJsonReport(fast.report));
    expect(renderMarkdownReport(slow.report)).toBe(renderMarkdownReport(fast.report));
    expect(renderSarifJson(slow.report)).toBe(renderSarifJson(fast.report));
    expect(stableStringify(slow.graphStore.toGraph('cascade-basic', now), 2)).toBe(
      stableStringify(fast.graphStore.toGraph('cascade-basic', now), 2),
    );

    // Outer CLI watchdog kill switch: --watchdog-ms 1 aborts with exit code 4 and leaves no partial report
    const tmpOut = path.join(os.tmpdir(), `tb-watchdog-${process.pid}.json`);
    if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    const cliBin = path.join(ROOT_DIR, 'packages/cli/dist/bin/timebomb.js');
    const proc = spawnSync(
      process.execPath,
      [cliBin, 'scan', ROOT_DIR, '--watchdog-ms', '1', '--format', 'json', '--output', tmpOut],
      { encoding: 'utf-8' },
    );
    expect(proc.status).toBe(4);
    expect(proc.stderr).toContain('TBE-0004');
    expect(fs.existsSync(tmpOut)).toBe(false);
  }, 15000);

  it('shuffled-walk-identical: shuffling discovered file order yields byte-identical JSON, graph, markdown, and SARIF', async () => {
    const fixtureDir = path.join(ROOT_DIR, 'fixtures/linkage-all');
    const now = '2026-12-10T00:00:00.000Z';
    const walked = await walkRepository(fixtureDir, DEFAULT_TIMEBOMB_CONFIG);

    const reversedFiles = [...walked.files].reverse();
    const resForward = await runPipeline({
      repoPath: fixtureDir,
      repoRef: 'linkage-all',
      now,
      walkFilesOverride: walked.files,
    });
    const resReversed = await runPipeline({
      repoPath: fixtureDir,
      repoRef: 'linkage-all',
      now,
      walkFilesOverride: reversedFiles,
    });

    expect(renderJsonReport(resReversed.report)).toBe(renderJsonReport(resForward.report));
    expect(renderMarkdownReport(resReversed.report)).toBe(renderMarkdownReport(resForward.report));
    expect(renderSarifJson(resReversed.report)).toBe(renderSarifJson(resForward.report));
    expect(stableStringify(resReversed.graphStore.toGraph('linkage-all', now), 2)).toBe(
      stableStringify(resForward.graphStore.toGraph('linkage-all', now), 2),
    );
  });

  it('path-canonicalization-matrix: handles backslashes, ./, trailing slashes, lone surrogates, control chars, >260 chars, reserved names', () => {
    expect(canonicalizeRepoPath('.\\a\\\\b\\c\\')).toBe('a/b/c');
    expect(canonicalizeRepoPath('././src/index.ts')).toBe('src/index.ts');
    // Lone surrogate sanitization
    const lone = 'src/bad\uD800name.ts';
    expect(canonicalizeRepoPath(lone)).toBe('src/bad\uFFFDname.ts');
    // Display escaping
    expect(sanitizePathForDisplay('src/line\nbreak\t\x1b.ts')).toBe('src/line\\nbreak\\t\\x1b.ts');
    // Portability checks
    const reservedIssues = analyzeRepoPathPortability('sub/CON.txt');
    expect(reservedIssues.some((i) => i.kind === 'windows_reserved_name')).toBe(true);
    const trailingDot = analyzeRepoPathPortability('dir/file. ');
    expect(trailingDot.some((i) => i.kind === 'trailing_dot_or_space')).toBe(true);
    const leadingDash = analyzeRepoPathPortability('dir/-rf');
    expect(leadingDash.some((i) => i.kind === 'leading_dash')).toBe(true);
    const deepPath = analyzeRepoPathPortability('a/'.repeat(140) + 'file.ts');
    expect(deepPath.some((i) => i.kind === 'exceeds_260_chars')).toBe(true);
  });

  it('id-collision-detect: IdCollisionRegistry detects distinct keys mapping to identical IDs', () => {
    const reg = new IdCollisionRegistry();
    expect(reg.register('node_abc', 'key_1')).toBe(false);
    // Re-registering same key is not a collision
    expect(reg.register('node_abc', 'key_1')).toBe(false);
    // Registering a DIFFERENT canonical key with same ID triggers collision
    expect(reg.register('node_abc', 'key_2')).toBe(true);
    expect(reg.collisions).toEqual([{ id: 'node_abc', keyA: 'key_1', keyB: 'key_2' }]);
  });
});
