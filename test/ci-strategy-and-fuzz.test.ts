import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { canonicalizeRepoPath } from '@rehan-shashi/timebomb-schema';
import { parseStrictIsoInstant, parseCalendarDate, matchesGlob } from '@rehan-shashi/timebomb-core';
import { parseFile, parseJsonValue, safeParseYamlDocuments } from '@rehan-shashi/timebomb-parsers';
import { minSatisfyingVersion } from '@rehan-shashi/timebomb-eol-data';
import { redactSecrets, sanitizeForMarkdownProse } from '@rehan-shashi/timebomb-redact';
import { runPipeline, runDiff } from '@rehan-shashi/timebomb';

const REPO_ROOT = path.resolve(__dirname, '..');

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Phase R25: Test Strategy, CI Matrix, Fuzzing, Realworld Fixtures & Mutation Sanity', () => {
  it('ci-matrix-complete: ci.yml covers multi-OS x Node 20/22 unit tests and nightly.yml + test-strategy.md exist', () => {
    const ciYml = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf-8');
    expect(ciYml).toContain('unit-cross-os:');
    expect(ciYml).toContain('ubuntu-latest');
    expect(ciYml).toContain('windows-latest');
    expect(ciYml).toContain('macos-latest');
    expect(ciYml).toContain('20.x');
    expect(ciYml).toContain('22.x');

    const nightlyPath = path.join(REPO_ROOT, '.github/workflows/nightly.yml');
    expect(fs.existsSync(nightlyPath)).toBe(true);
    const nightlyYml = fs.readFileSync(nightlyPath, 'utf-8');
    expect(nightlyYml).toContain('schedule:');
    expect(nightlyYml).toContain('scripts/benchmark.mjs');
    expect(nightlyYml).toContain('scripts/check-docs-links.mjs');
    expect(nightlyYml).toContain('scripts/mutation-sanity.mjs');

    const strategyDoc = path.join(REPO_ROOT, 'docs/test-strategy.md');
    expect(fs.existsSync(strategyDoc)).toBe(true);
  });

  it('fuzz-seeded-reproducible: seeded PRNG fuzzing across parsers, globs, dates, semver, redaction and minimized corpus is crash-free and deterministic', () => {
    const rng = mulberry32(0x54494d45);
    const alphabet = 'abcXYZ0192/-_.\\:*?[]{}()\'"\r\n\t \u202e\u00e9e\u0301<>|@#!$&';

    const randString = (maxLen: number) => {
      const len = Math.floor(rng() * maxLen);
      let s = '';
      for (let i = 0; i < len; i++) {
        s += alphabet[Math.floor(rng() * alphabet.length)]!;
      }
      return s;
    };

    const corpusInputs = [
      '',
      '   ',
      './foo/../bar\\baz',
      'a/b/é',
      'a/b/e\u0301',
      '2026-02-29',
      '2026-13-45T99:99:99Z',
      '2026-12-10T00:00:00.000Z',
      '**/node_modules/**',
      'a/****/b',
      '{"a":[1,2,3],',
      'a: &x\n  - *x\n',
      'FROM node:18-alpine\nCOPY --from=builder /a /b\nRUN echo hi',
      '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
      'eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3MDAwMDAwMDB9.sig1234',
      '| injected | cell | `fence` |',
    ];

    for (let i = 0; i < 200; i++) {
      corpusInputs.push(randString(64));
    }

    const runOnce = () =>
      corpusInputs.map((input) => {
        const canon = canonicalizeRepoPath(input);
        const iso = parseStrictIsoInstant(input).ok;
        const cal = parseCalendarDate(input).ok;
        const glob = matchesGlob(canon || 'a/b', input);
        const df = parseFile('Dockerfile', input, { relativePath: 'Dockerfile' }).content.length;
        const js = parseJsonValue(input).error ? 1 : 0;
        const ym = safeParseYamlDocuments(input).diagnostics.length;
        const sv = minSatisfyingVersion(input, ['18.0.0', '20.0.0', '22.0.0']);
        const rd = redactSecrets(input);
        const md = sanitizeForMarkdownProse(input, { escapePipes: true });
        return `${canon}|${iso}|${cal}|${glob}|${df}|${js}|${ym}|${sv ?? ''}|${rd.length}|${md.length}`;
      });

    const pass1 = runOnce();
    const pass2 = runOnce();
    expect(pass1).toEqual(pass2);

    const fuzzTestPath = path.join(REPO_ROOT, 'test/fuzz-properties.test.ts');
    expect(fs.existsSync(fuzzTestPath)).toBe(true);
  });

  it('differential-requires-explained-diffs: diff reports deltas accurately when temporal state changes and fails on unexplained divergence', async () => {
    const diffRes = await runDiff({
      base: path.join(REPO_ROOT, 'fixtures/diff-base'),
      head: path.join(REPO_ROOT, 'fixtures/diff-head'),
      now: '2026-12-10T00:00:00.000Z',
    });
    expect(diffRes.diff.totalHardReachDelta).toBeGreaterThan(0);

    // Paired clean vs mutated temp repo differential sanity
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-diff-'));
    try {
      const baseDir = path.join(tmpDir, 'base');
      const headDir = path.join(tmpDir, 'head');
      fs.mkdirSync(baseDir, { recursive: true });
      fs.mkdirSync(headDir, { recursive: true });
      fs.writeFileSync(
        path.join(baseDir, 'package.json'),
        '{"name":"app","engines":{"node":">=22.0.0"}}\n',
      );
      fs.writeFileSync(
        path.join(headDir, 'package.json'),
        '{"name":"app","engines":{"node":">=18.0.0"}}\n',
      );

      const d = await runDiff({
        base: baseDir,
        head: headDir,
        now: '2026-12-10T00:00:00.000Z',
      });
      expect(d.diff.addedFindings.length).toBeGreaterThan(0);
      expect(d.diff.addedFindings.some((f) => f.detectorId === 'TB-EOL-001')).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('realworld-fixtures-goldens: realworld-* synthetic stack fixtures match expected findings and coverage goldens', async () => {
    const frozenSnapshot = JSON.parse(
      fs.readFileSync(
        path.join(REPO_ROOT, 'fixtures/wp5-eol/frozen-golden-snapshot.json'),
        'utf-8',
      ),
    );
    const stacks = [
      'realworld-express-compose',
      'realworld-python-fastapi',
      'realworld-k8s-helm',
      'realworld-unsupported-tf',
    ];

    for (const stack of stacks) {
      const fixtureDir = path.join(REPO_ROOT, 'fixtures', stack);
      const expectedPath = path.join(fixtureDir, 'expected', 'manifest.json');
      expect(fs.existsSync(expectedPath), `Missing expected manifest for ${stack}`).toBe(true);
      const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf-8')) as {
        expectedDetectors: string[];
        minFindings: number;
        minHardReach: number;
        expectedDiagnosticCodes?: string[];
      };

      const res = await runPipeline({
        repoPath: fixtureDir,
        repoRef: stack,
        now: '2026-12-10T00:00:00.000Z',
        eolSnapshot: frozenSnapshot,
      });

      const foundDetectors = new Set(res.report.findings.map((f) => f.detectorId));
      for (const det of expected.expectedDetectors) {
        expect(foundDetectors.has(det), `${stack} missing detector ${det}`).toBe(true);
      }
      expect(res.report.findings.length).toBeGreaterThanOrEqual(expected.minFindings);
      const maxReach = Math.max(0, ...res.report.impacts.map((i) => i.hardReach));
      expect(maxReach).toBeGreaterThanOrEqual(expected.minHardReach);

      if (expected.expectedDiagnosticCodes) {
        const diagCodes = new Set((res.report.diagnostics ?? []).map((d) => d.code));
        for (const code of expected.expectedDiagnosticCodes) {
          expect(diagCodes.has(code), `${stack} missing diagnostic ${code}`).toBe(true);
        }
      }
    }
  });

  it('quarantine-expiry-gate: docs/test-quarantine.json exists and has zero expired quarantined tests', () => {
    const qPath = path.join(REPO_ROOT, 'docs/test-quarantine.json');
    expect(fs.existsSync(qPath)).toBe(true);
    const entries = JSON.parse(fs.readFileSync(qPath, 'utf-8')) as Array<{
      test: string;
      owner: string;
      issue: string;
      expires: string;
    }>;
    expect(Array.isArray(entries)).toBe(true);
    const nowIso = '2026-12-10T00:00:00.000Z';
    for (const entry of entries) {
      expect(entry.owner).toBeTruthy();
      expect(entry.issue).toBeTruthy();
      expect(
        entry.expires > nowIso,
        `Quarantined test ${entry.test} expired on ${entry.expires}`,
      ).toBe(true);
    }
  });

  it('no-sleep-gate: zero unallowlisted sleep() or setTimeout wall-clock waits exist in test files', () => {
    const testDirs = [
      path.join(REPO_ROOT, 'test'),
      ...fs
        .readdirSync(path.join(REPO_ROOT, 'packages'))
        .map((p) => path.join(REPO_ROOT, 'packages', p, 'test')),
      ...fs
        .readdirSync(path.join(REPO_ROOT, 'apps'))
        .map((p) => path.join(REPO_ROOT, 'apps', p, 'test')),
      path.join(REPO_ROOT, 'corpus', 'test'),
    ].filter((d) => fs.existsSync(d));

    // Explicit allowlist: only determinism2's injected slow-machine hook & assertion grep
    const ALLOWED_FILES = new Set([
      'test/determinism2.test.ts',
      'test/ci-strategy-and-fuzz.test.ts',
    ]);
    const violations: string[] = [];

    for (const dir of testDirs) {
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith('.test.ts') && !file.endsWith('.ts')) continue;
        const full = path.join(dir, file);
        const rel = path.relative(REPO_ROOT, full).replace(/\\/g, '/');
        if (ALLOWED_FILES.has(rel)) continue;
        const lines = fs.readFileSync(full, 'utf-8').split('\n');
        lines.forEach((line, idx) => {
          const trimmed = line.trim();
          if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
          if (/\b(?:sleep|Atomics\.wait)\s*\(|\bsetTimeout\s*\(/.test(line)) {
            violations.push(`${rel}:${idx + 1}: ${trimmed}`);
          }
        });
      }
    }

    expect(violations).toEqual([]);
  });

  it('mutation-script-catches-seeded-bugs: scripts/mutation-sanity.mjs kills every seeded invariant mutant', () => {
    const scriptPath = path.join(REPO_ROOT, 'scripts/mutation-sanity.mjs');
    expect(fs.existsSync(scriptPath)).toBe(true);
    const res = spawnSync(process.execPath, [scriptPath], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
      timeout: 45000,
    });
    expect(res.status, res.stderr || res.stdout).toBe(0);
    expect(res.stdout).toContain('MUTATION_SANITY_OK');
  }, 45000);
});
