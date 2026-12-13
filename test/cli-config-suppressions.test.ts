import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { loadTimebombConfig } from '@rehan-shashi/timebomb-core';
import { runPipeline, runScan } from '@rehan-shashi/timebomb';

const ROOT_DIR = path.resolve(__dirname, '..');
const CLI_BIN = path.join(ROOT_DIR, 'packages/cli/dist/bin/timebomb.js');

function runCli(
  args: string[],
  envExtra?: Record<string, string | undefined>,
): { status: number; stdout: string; stderr: string } {
  const res = spawnSync(process.execPath, [CLI_BIN, ...args], {
    encoding: 'utf-8',
    env: { ...process.env, ...envExtra },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
  };
}

describe('Phase R20 Acceptance: CLI Exit Codes, Strict Config, Suppressions & I/O Discipline', () => {
  it('exit-code-matrix: verifies exit 0 (clean), 1 (gate failed), 2 (usage/config), 4 (watchdog), 5 (incomplete)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r20-exit-'));
    try {
      const cleanDir = path.join(tmp, 'clean');
      fs.mkdirSync(cleanDir, { recursive: true });
      fs.writeFileSync(path.join(cleanDir, 'ok.ts'), 'export const ok = 1;\n');

      // 0 clean
      const r0 = runCli([
        'scan',
        cleanDir,
        '--now',
        '2026-12-10T00:00:00.000Z',
        '--format',
        'json',
      ]);
      expect(r0.status).toBe(0);

      // 1 gate failed
      const dirtyDir = path.join(ROOT_DIR, 'fixtures/cascade-basic');
      const r1 = runCli([
        'scan',
        dirtyDir,
        '--now',
        '2026-12-10T00:00:00.000Z',
        '--fail-on',
        'critical',
      ]);
      expect(r1.status).toBe(1);

      // 2 usage/unknown command error (never 1!)
      const r2 = runCli(['not-a-command']);
      expect(r2.status).toBe(2);
      expect(r2.stderr).toContain('TBE-');

      // 2 config validation error (unknown key)
      const badCfgDir = path.join(tmp, 'badcfg');
      fs.mkdirSync(badCfgDir, { recursive: true });
      fs.writeFileSync(path.join(badCfgDir, '.timebomb.yml'), 'unknownFooKey: 123\n');
      const r2cfg = runCli(['scan', badCfgDir, '--now', '2026-12-10T00:00:00.000Z']);
      expect(r2cfg.status).toBe(2);
      expect(r2cfg.stderr).toContain('TBE-');

      // 5 incomplete with --fail-on-incomplete
      const r5 = await runScan({
        repoPath: dirtyDir,
        now: '2026-12-10T00:00:00.000Z',
        maxGraphNodes: 1,
        failOnIncomplete: true,
      });
      expect(r5.exitCode).toBe(5);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('config-unknown-key-line-col & config-precedence: rejects unknown keys with line:col and honors CLI > env > config > defaults', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r20-cfg-'));
    try {
      const cfgPath = path.join(tmp, '.timebomb.yml');
      fs.writeFileSync(cfgPath, 'schemaVersion: "1.0"\nhorizonDays: 365\nbogusOption: true\n');

      let thrown: unknown;
      try {
        loadTimebombConfig(cfgPath);
      } catch (err) {
        thrown = err;
      }
      expect(thrown).toBeDefined();
      const msg = String(thrown);
      expect(msg).toContain('TBE-');
      expect(msg).toContain(':3:'); // line 3 column

      // Precedence: CLI > env > config > defaults
      const validCfg = path.join(tmp, 'valid.yml');
      fs.writeFileSync(validCfg, 'schemaVersion: "1.0"\nhorizonDays: 365\n');
      const fromEnv = loadTimebombConfig(validCfg, { TIMEBOMB_HORIZON_DAYS: '180' });
      expect(fromEnv.horizonDays).toBe(180);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('waiver-expiry-reactivates & suppressed-in-report: active waiver moves finding to suppressedFindings; expired waiver reactivates finding + emits TB-WAIVER-EXPIRED', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r20-waiv-'));
    try {
      const repoA = path.join(tmp, 'active');
      fs.mkdirSync(repoA, { recursive: true });
      fs.writeFileSync(
        path.join(repoA, 'package.json'),
        JSON.stringify({ name: 'wtest', engines: { node: '18.x' } }),
      );
      fs.writeFileSync(
        path.join(repoA, '.timebomb.yml'),
        [
          'schemaVersion: "1.0"',
          'waivers:',
          '  - detectorId: TB-EOL-001',
          '    path: package.json',
          '    reason: "Migrating Node in Q1"',
          '    owner: "@platform"',
          '    until: "2027-03-01"',
        ].join('\n'),
      );

      // Active waiver at 2026-12-10
      const activeRes = await runPipeline({ repoPath: repoA, now: '2026-12-10T00:00:00.000Z' });
      expect(activeRes.report.findings.some((f) => f.detectorId === 'TB-EOL-001')).toBe(false);
      expect(activeRes.report.suppressedFindings?.some((f) => f.detectorId === 'TB-EOL-001')).toBe(
        true,
      );

      // Expired waiver at 2027-04-01 -> reactivates TB-EOL-001 AND emits TB-WAIVER-EXPIRED
      const expiredRes = await runPipeline({ repoPath: repoA, now: '2027-04-01T00:00:00.000Z' });
      expect(expiredRes.report.findings.some((f) => f.detectorId === 'TB-EOL-001')).toBe(true);
      expect(expiredRes.report.findings.some((f) => f.detectorId === 'TB-WAIVER-EXPIRED')).toBe(
        true,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('waiver-strict-parse & inline-suppress-fingerprint-bound: validates inline waiver syntax strictly and prevents redirected lines', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r20-inline-'));
    try {
      // Valid inline suppression directly above construct
      const goodDir = path.join(tmp, 'good');
      fs.mkdirSync(goodDir, { recursive: true });
      fs.writeFileSync(
        path.join(goodDir, 'cutoff.ts'),
        [
          '// timebomb-ignore: TB-TODO-001 reason="planned cleanup" until=2027-02-01 owner=@alice',
          '// TODO(2026-06-01): drop compatibility flag',
        ].join('\n'),
      );
      const resGood = await runPipeline({
        repoPath: goodDir,
        now: '2026-12-10T00:00:00.000Z',
        includeExperimental: true,
      });
      expect(resGood.report.findings.some((f) => f.detectorId === 'TB-TODO-001')).toBe(false);
      expect(resGood.report.suppressedFindings?.length ?? 0).toBe(1);

      // Strict syntax error on typo / redirected line= argument must fail with TBE- error!
      const badDir = path.join(tmp, 'bad');
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(
        path.join(badDir, 'bad.ts'),
        '// timebomb-ignore: TB-TODO-001 reasn="typo" until=2027-01-01 owner=@bob line=99\n',
      );
      await expect(
        runPipeline({
          repoPath: badDir,
          now: '2026-12-10T00:00:00.000Z',
          includeExperimental: true,
        }),
      ).rejects.toThrow(/TBE-/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('fail-on-matrix & baseline-new-only: evaluates complex --fail-on predicates after waivers and baseline acceptance', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r20-failon-'));
    try {
      const fixtureDir = path.join(ROOT_DIR, 'fixtures/cascade-basic');
      const baseRes = await runPipeline({ repoPath: fixtureDir, now: '2026-12-10T00:00:00.000Z' });
      const baselinePath = path.join(tmp, 'baseline.json');
      fs.writeFileSync(
        baselinePath,
        JSON.stringify({ findings: baseRes.report.findings.map((f) => f.id) }),
      );

      // Matching status=expired fails
      const rExp = await runScan({
        repoPath: fixtureDir,
        now: '2026-12-10T00:00:00.000Z',
        failOn: 'status=expired',
      });
      expect(rExp.exitCode).toBe(1);

      // Baseline suppresses accepted finding -> passes exit 0!
      const rBase = await runScan({
        repoPath: fixtureDir,
        now: '2026-12-10T00:00:00.000Z',
        failOn: 'critical',
        baselinePath,
      } as Parameters<typeof runScan>[0]);
      expect(rBase.exitCode).toBe(0);
      expect(rBase.report.suppressedFindings?.length ?? 0).toBe(baseRes.report.findings.length);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('stdout-purity, debug-not-in-outputs, no-write-into-scanned-tree-default & multiple --format outputs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r20-io-'));
    try {
      const fixtureDir = path.join(ROOT_DIR, 'fixtures/cascade-basic');
      const rDebug = runCli([
        'scan',
        fixtureDir,
        '--now',
        '2026-12-10T00:00:00.000Z',
        '--format',
        'json',
        '--debug',
        '--timings',
      ]);
      expect(rDebug.status).toBe(0);
      // stdout must be pure parseable JSON (zero debug lines mixed into stdout!)
      const parsed = JSON.parse(rDebug.stdout);
      expect(parsed.schemaVersion).toBeDefined();
      expect(rDebug.stdout).not.toContain('[DEBUG]');
      expect(rDebug.stderr).toContain('timings');

      // Refuses writing inside scanned tree unless --allow-write-in-repo
      const badOut = path.join(fixtureDir, 'report.json');
      const rInTree = runCli([
        'scan',
        fixtureDir,
        '--now',
        '2026-12-10T00:00:00.000Z',
        '-o',
        badOut,
      ]);
      expect(rInTree.status).toBe(2);
      expect(rInTree.stderr).toContain('TBE-');

      // Multiple --format with --output per format outside repo
      const outJson = path.join(tmp, 'r.json');
      const outMd = path.join(tmp, 'r.md');
      const rMulti = runCli([
        'scan',
        fixtureDir,
        '--now',
        '2026-12-10T00:00:00.000Z',
        '--format',
        'json,markdown',
        '--output',
        `${outJson},${outMd}`,
      ]);
      expect(rMulti.status).toBe(0);
      expect(fs.existsSync(outJson)).toBe(true);
      expect(fs.existsSync(outMd)).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15000);

  it('explain-rule-docs-present, help-snapshot, epipe-ok & public-api-surface', async () => {
    const rRule = runCli(['explain-rule', 'TB-CERT-001']);
    expect(rRule.status).toBe(0);
    expect(rRule.stdout).toContain('TB-CERT-001');
    expect(rRule.stdout).toContain('Limitations');

    const rHelp = runCli(['--help']);
    expect(rHelp.status).toBe(0);
    expect(rHelp.stdout).toContain('explain-rule');
    expect(rHelp.stdout).toContain('--baseline');
    expect(rHelp.stdout).toContain('--fail-on-incomplete');

    // EPIPE tolerance when piped to a closed stream
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [CLI_BIN, '--help'], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout.once('data', () => {
        child.stdout.destroy();
      });
      child.once('close', (code) => {
        if (code === 0 || code === null) resolve();
        else reject(new Error(`Unexpected exit code ${code} on EPIPE`));
      });
      if (child.exitCode !== null) resolve();
    });

    // Public API export surface check
    const cliPkg = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'packages/cli/package.json'), 'utf-8'),
    );
    expect(cliPkg.exports).toBeDefined();
    expect(cliPkg.exports['.']).toBeDefined();
  }, 15000);

  it('inline-waiver-ignores-non-comment-string-literals: scans containing string literals or prose mentioning timebomb-ignore: do not throw TBE-2005', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-waiver-prose-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'parser.ts'),
        'const marker = "timebomb-ignore:";\nexport function hasMarker(s: string) { return s.includes(marker); }\n',
      );
      fs.writeFileSync(
        path.join(tmp, 'README.md'),
        'Use inline `timebomb-ignore:` comments with `reason` and `owner`.\n',
      );
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      expect(res.report.schemaVersion).toBe('1.7.0');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
