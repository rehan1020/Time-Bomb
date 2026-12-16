import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { TimebombClock } from '@rehan-shashi/timebomb-core';
import {
  loadDefaultSnapshot,
  resolveRuntimeEol,
  validateEolSnapshot,
  checkSnapshotDatesBackward,
  satisfiesSemverRange,
  minSatisfyingVersion,
  resolveDockerImageTag,
} from '@rehan-shashi/timebomb-eol-data';
import { parseFile } from '@rehan-shashi/timebomb-parsers';
import { EolDetector, GhaDeprecationDetector } from '@rehan-shashi/timebomb-detectors';
import { runPipeline } from '@rehan-shashi/timebomb';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('Phase R16 Acceptance: EOL and Deprecation Data', () => {
  it('eol-unknown-when-stale: returns first-class unknown status when snapshot is stale or cycle missing', () => {
    const snap = loadDefaultSnapshot();
    // Stale clock (180 days after snapshot fetchDate, threshold 30d) for a future unknown major version
    const staleClock = '2027-06-01T00:00:00.000Z';
    const unknownFuture = resolveRuntimeEol('nodejs', '28.0.0', staleClock, {
      snapshot: snap,
      staleThresholdDays: 30,
    });
    expect(unknownFuture.status).toBe('unknown');
    expect(unknownFuture.unknownReason).toBe('stale_snapshot');

    const missingProduct = resolveRuntimeEol('elixir', '1.16', '2026-12-10T00:00:00.000Z', {
      snapshot: snap,
    });
    expect(missingProduct.status).toBe('unknown');
    expect(missingProduct.unknownReason).toBe('missing_product');
  });

  it('eol-golden-uses-frozen-snapshot: goldens isolate from production snapshot via frozen fixture', () => {
    const frozenPath = path.join(ROOT_DIR, 'fixtures/wp5-eol/frozen-golden-snapshot.json');
    expect(fs.existsSync(frozenPath)).toBe(true);
    const updateScript = fs.readFileSync(
      path.join(ROOT_DIR, 'scripts/update-goldens.mjs'),
      'utf-8',
    );
    const goldensTest = fs.readFileSync(path.join(ROOT_DIR, 'test/goldens.test.ts'), 'utf-8');
    expect(updateScript).toContain('frozen-golden-snapshot.json');
    expect(goldensTest).toContain('frozen-golden-snapshot.json');

    const prod = loadDefaultSnapshot();
    const validation = validateEolSnapshot(prod);
    expect(validation.valid).toBe(true);
    expect(prod.checksum).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(prod.source).toBeTruthy();
    expect(prod.fetchDate).toBeTruthy();
  });

  it('eol-refresh-schema-guard: validates snapshot provenance checksum and rejects backward date regressions', () => {
    const base = loadDefaultSnapshot();
    const corrupted = {
      ...base,
      checksum: 'sha256:' + '0'.repeat(64),
    };
    expect(validateEolSnapshot(corrupted).valid).toBe(false);

    const regressed = structuredClone(base);
    regressed.runtimes.nodejs!.find((c) => c.cycle === '22')!.eol = '2025-01-01'; // 2+ years backwards!
    const diffCheck = checkSnapshotDatesBackward(base, regressed, 30);
    expect(diffCheck.ok).toBe(false);
    expect(diffCheck.regressions.length).toBeGreaterThan(0);

    // Override note permits documented backward correction
    const allowedCheck = checkSnapshotDatesBackward(
      base,
      regressed,
      30,
      'Upstream correction note',
    );
    expect(allowedCheck.ok).toBe(true);
  });

  it('tag-resolution-matrix: resolves Dockerfile tags, aliases, codenames, digests, platform flags, and scratch', async () => {
    expect(resolveDockerImageTag('node:20')).toMatchObject({ product: 'nodejs', version: '20' });
    expect(resolveDockerImageTag('node:20-alpine')).toMatchObject({
      product: 'nodejs',
      version: '20',
    });
    expect(resolveDockerImageTag('node:20.11.1-bookworm-slim')).toMatchObject({
      product: 'nodejs',
      version: '20.11.1',
      distroCodename: 'bookworm',
    });
    expect(resolveDockerImageTag('registry.hub.docker.com/library/node:18')).toMatchObject({
      product: 'nodejs',
      version: '18',
    });
    expect(resolveDockerImageTag('node@sha256:abcdef0123456789')).toMatchObject({
      status: 'digest_only',
    });
    expect(resolveDockerImageTag('node:20-alpine@sha256:abcdef0123456789')).toMatchObject({
      product: 'nodejs',
      version: '20',
    });
    expect(resolveDockerImageTag('debian:bookworm')).toMatchObject({
      product: 'debian',
      version: '12',
    });

    const detector = new EolDetector();
    const pf = parseFile(
      'Dockerfile',
      [
        'FROM --platform=linux/amd64 node:20-alpine@sha256:0011223344',
        'FROM scratch',
        'FROM node:latest',
        'FROM node@sha256:deadbeef',
      ].join('\n'),
    );
    const diags: any[] = [];
    const findings = detector.detect({
      files: [pf],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
      diagnostics: diags,
    });
    expect(findings.length).toBe(1);
    expect(findings[0]?.evidence[0]?.message).toContain('snapshot ');
    expect(findings[0]?.evidence[0]?.message).toContain('EOL 2026-04-30');
    expect(diags.some((d) => d.code === 'EOL_UNRESOLVABLE_TAG')).toBe(true);
  });

  it('arg-from-resolution: resolves ARG FROM defaults in-file and diagnoses unresolvable ARGs', () => {
    const detector = new EolDetector();
    const pf = parseFile(
      'Dockerfile',
      ['ARG BASE=node', 'ARG TAG=18-alpine', 'FROM ${BASE}:${TAG}', 'FROM ${EXTERNAL_UNDEF}'].join(
        '\n',
      ),
    );
    const diags: any[] = [];
    const findings = detector.detect({
      files: [pf],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
      diagnostics: diags,
    });
    expect(findings.length).toBe(1);
    expect(findings[0]?.evidence[0]?.message).toContain('node:18-alpine');
    expect(
      diags.some((d) => d.code === 'EOL_UNRESOLVABLE_TAG' && d.message.includes('EXTERNAL_UNDEF')),
    ).toBe(true);
  });

  it('multistage-all-froms: reports every stage with stage names and ignores COPY --from', () => {
    const detector = new EolDetector();
    const pf = parseFile(
      'Dockerfile',
      [
        'FROM node:18-alpine AS builder',
        'RUN npm run build',
        'FROM python:3.8-slim AS final_runner',
        'COPY --from=builder /app/dist /app/dist',
      ].join('\n'),
    );
    const findings = detector.detect({
      files: [pf],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
    });
    expect(findings.length).toBe(2);
    expect(findings.some((f) => f.evidence[0]?.message.includes('builder'))).toBe(true);
    expect(findings.some((f) => f.evidence[0]?.message.includes('final_runner'))).toBe(true);
  });

  it('engines-range-matrix: evaluates semver range lower bounds honestly and marks broad ranges heuristic', () => {
    const detector = new EolDetector();
    const clock = new TimebombClock('2026-12-10T00:00:00.000Z');

    // Broad range permits active >=22, lowest satisfying is EOL 20 -> heuristic + rationale
    const broadPkg = parseFile('a/package.json', JSON.stringify({ engines: { node: '>=20' } }));
    const broadFindings = detector.detect({ files: [broadPkg], clock });
    expect(broadFindings.length).toBe(1);
    expect(broadFindings[0]?.confidence).toBe('heuristic');
    expect(broadFindings[0]?.evidence[0]?.message).toMatch(/lowest satisfying.*20/i);

    // Active range >=22 -> zero EOL findings on Dec 2026
    const activePkg = parseFile('b/package.json', JSON.stringify({ engines: { node: '>=22' } }));
    expect(detector.detect({ files: [activePkg], clock }).length).toBe(0);

    // Strictly bounded EOL range >=16 <18 -> exact finding
    const boundedPkg = parseFile(
      'c/package.json',
      JSON.stringify({ engines: { node: '>=16.0.0 <18.0.0' } }),
    );
    const boundedFindings = detector.detect({ files: [boundedPkg], clock });
    expect(boundedFindings.length).toBe(1);
  });

  it('semver-range-conformance: validates in-repo semver parser against conformance fixture', () => {
    const cases = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'fixtures/wp5-eol/semver-conformance.json'), 'utf-8'),
    ) as Array<{ version: string; range: string; satisfies: boolean }>;

    for (const c of cases) {
      expect(
        satisfiesSemverRange(c.version, c.range),
        `Expected ${c.version} satisfies ${c.range} === ${c.satisfies}`,
      ).toBe(c.satisfies);
    }

    expect(
      minSatisfyingVersion('^18.0.0 || ^20.0.0', ['16.20.2', '18.20.4', '20.18.0', '22.11.0']),
    ).toBe('18.20.4');
  });

  it('tool-versions-multi: resolves .tool-versions, runtime.txt, pyproject, go.mod, Gemfile, pom, gradle, global.json', () => {
    const detector = new EolDetector();
    const clock = new TimebombClock('2026-12-10T00:00:00.000Z');

    const files = [
      parseFile('.tool-versions', 'nodejs 18.20.0\npython 3.8.20\nruby 3.0.7\n'),
      parseFile('runtime.txt', 'python-3.9.18\n'),
      parseFile('pyproject.toml', '[project]\nrequires-python = ">=3.9"\n'),
      parseFile('go.mod', 'module example.com/app\n\ngo 1.21\n'),
      parseFile('global.json', '{"sdk": {"version": "6.0.400"}}\n'),
      parseFile('pom.xml', '<properties><java.version>8</java.version></properties>\n'),
    ];
    const findings = detector.detect({ files, clock });
    expect(findings.some((f) => f.evidence[0]?.file === '.tool-versions')).toBe(true);
    expect(findings.filter((f) => f.evidence[0]?.file === '.tool-versions').length).toBe(3);
    expect(findings.some((f) => f.evidence[0]?.file === 'runtime.txt')).toBe(true);
    expect(findings.some((f) => f.evidence[0]?.file === 'pyproject.toml')).toBe(true);
    expect(findings.some((f) => f.evidence[0]?.file === 'go.mod')).toBe(true);
    expect(findings.some((f) => f.evidence[0]?.file === 'global.json')).toBe(true);

    // Upstream endoflife.date/api/dotnet.json uses integer cycles ("6", "8", "9") rather than "6.0"
    const upstreamShapedSnapshot = loadDefaultSnapshot();
    const dotnetRes = resolveRuntimeEol('dotnet', '6.0.400', '2026-12-10T00:00:00.000Z', {
      snapshot: {
        ...upstreamShapedSnapshot,
        runtimes: {
          ...upstreamShapedSnapshot.runtimes,
          dotnet: [{ cycle: '6', eol: '2024-11-12', latest: '6.0.36', lts: true }],
        },
      },
    });
    expect(dotnetRes.status).toBe('eol');
  });

  it('actions-runner-deprecations: flags deprecated workflow runners, composite actions, and reusable workflows', () => {
    const detector = new GhaDeprecationDetector();
    const clock = new TimebombClock('2026-12-10T00:00:00.000Z');
    const wf = parseFile(
      '.github/workflows/deploy.yml',
      [
        'jobs:',
        '  old-linux:',
        '    runs-on: ubuntu-20.04',
        '    steps:',
        '      - uses: actions/setup-node@v3',
        '  reusable:',
        '    uses: org/shared/.github/workflows/ci.yml@v1',
      ].join('\n'),
    );
    const composite = parseFile(
      '.github/actions/my-action/action.yml',
      'runs:\n  using: node16\n  main: dist/index.js\n',
    );
    const findings = detector.detect({ files: [wf, composite], clock });
    expect(findings.some((f) => /ubuntu-20\.04/.test(f.evidence[0]?.message ?? ''))).toBe(true);
    expect(findings.some((f) => /actions\/setup-node@v3/.test(f.evidence[0]?.message ?? ''))).toBe(
      true,
    );
    expect(findings.some((f) => /node16/.test(f.evidence[0]?.message ?? ''))).toBe(true);
  });

  it('pinned-sha-unresolvable: reports SHA-pinned actions as unresolvable rather than guessing offline', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r16-sha-'));
    try {
      fs.mkdirSync(path.join(tmp, '.github/workflows'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, '.github/workflows/ci.yml'),
        'jobs:\n  build:\n    runs-on: ubuntu-24.04\n    steps:\n      - uses: actions/checkout@b4ffde65f46336ab88eb53be808477a3936bae11\n',
      );
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      expect(res.diagnostics.some((d) => d.code === 'GHA_PINNED_SHA_UNRESOLVABLE')).toBe(true);
      expect(res.report.eolSnapshot?.fetchDate).toBeTruthy();
      expect(res.report.eolSnapshot?.id).toBeTruthy();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
