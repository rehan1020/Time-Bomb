import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { ReportSchema, SUPPORTED_SCHEMA_VERSIONS } from '@rehan-shashi/timebomb-schema';
import { ALL_DETECTORS } from '@rehan-shashi/timebomb-detectors';
import { runPipeline } from '@rehan-shashi/timebomb';
import { renderSarifReport } from '@rehan-shashi/timebomb-report';

const REPO_ROOT = path.resolve(__dirname, '..');

describe('Phase R24: Supply Chain, Release, Compatibility, and Community', () => {
  it('no-install-scripts-gate: .npmrc exists and enforces ignore-scripts=true', () => {
    const npmrcPath = path.join(REPO_ROOT, '.npmrc');
    expect(fs.existsSync(npmrcPath)).toBe(true);
    const content = fs.readFileSync(npmrcPath, 'utf-8');
    expect(content).toMatch(/^\s*ignore-scripts\s*=\s*true\s*$/m);
  });

  it('license-allowlist: scripts/check-supply-chain.mjs passes and THIRD_PARTY_NOTICES.md covers runtime deps', () => {
    const scriptPath = path.join(REPO_ROOT, 'scripts', 'check-supply-chain.mjs');
    expect(fs.existsSync(scriptPath)).toBe(true);
    const out = execFileSync(process.execPath, [scriptPath], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
    });
    expect(out).toContain('OK');

    const noticesPath = path.join(REPO_ROOT, 'THIRD_PARTY_NOTICES.md');
    expect(fs.existsSync(noticesPath)).toBe(true);
    const notices = fs.readFileSync(noticesPath, 'utf-8');
    expect(notices).toContain('yaml');
    expect(notices).toContain('zod');
  });

  it('sbom-generated: scripts/generate-sbom.mjs emits deterministic CycloneDX 1.5 JSON', () => {
    const scriptPath = path.join(REPO_ROOT, 'scripts', 'generate-sbom.mjs');
    expect(fs.existsSync(scriptPath)).toBe(true);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-sbom-'));
    try {
      const out1 = path.join(tmpDir, 'sbom1.json');
      const out2 = path.join(tmpDir, 'sbom2.json');
      execFileSync(
        process.execPath,
        [scriptPath, '--out', out1, '--now', '2026-12-10T00:00:00.000Z'],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      execFileSync(
        process.execPath,
        [scriptPath, '--out', out2, '--now', '2026-12-10T00:00:00.000Z'],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      const raw1 = fs.readFileSync(out1, 'utf-8');
      const raw2 = fs.readFileSync(out2, 'utf-8');
      expect(raw1).toBe(raw2);

      const sbom = JSON.parse(raw1);
      expect(sbom.bomFormat).toBe('CycloneDX');
      expect(sbom.specVersion).toBe('1.5');
      const names = sbom.components.map((c: { name: string }) => c.name);
      expect(names).toContain('@rehan-shashi/timebomb');
      expect(names).toContain('yaml');
      expect(names).toContain('zod');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('reproducible-dist: building twice yields identical dist artifacts without sourceMap leaks', () => {
    const baseTsconfig = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'tsconfig.base.json'), 'utf-8'),
    );
    expect(baseTsconfig.compilerOptions.sourceMap).toBe(false);
    expect(baseTsconfig.compilerOptions.declarationMap).toBe(false);

    const scriptPath = path.join(REPO_ROOT, 'scripts', 'check-supply-chain.mjs');
    const res = spawnSync(process.execPath, [scriptPath, '--reproducible-build'], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
      timeout: 60000,
    });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('reproducible');
  }, 60000);

  it('files-whitelist-no-fixtures: all publishable packages define a clean "files" whitelist and valid package metadata', () => {
    const packagesDir = path.join(REPO_ROOT, 'packages');
    const dirs = fs
      .readdirSync(packagesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory());
    expect(dirs.length).toBeGreaterThanOrEqual(13);

    for (const d of dirs) {
      const pkgPath = path.join(packagesDir, d.name, 'package.json');
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      expect(Array.isArray(pkg.files), `${pkg.name} missing "files" whitelist`).toBe(true);
      expect(pkg.files).toContain('dist');
      expect(pkg.files).not.toContain('fixtures');
      expect(pkg.files).not.toContain('test');
      expect(pkg.files).not.toContain('src');
      expect(pkg.license).toBe('MIT');
    }

    const cliBin = fs.readFileSync(
      path.join(REPO_ROOT, 'packages/cli/src/bin/timebomb.ts'),
      'utf-8',
    );
    expect(cliBin.startsWith('#!/usr/bin/env node')).toBe(true);
  });

  it('pack-smoke-all-os: scripts/pack-smoke.mjs executes packed CLI cleanly and ci.yml declares cross-OS pack-smoke matrix', () => {
    const scriptPath = path.join(REPO_ROOT, 'scripts', 'pack-smoke.mjs');
    expect(fs.existsSync(scriptPath)).toBe(true);
    const res = spawnSync(process.execPath, [scriptPath], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
      timeout: 30000,
    });
    expect(res.status, res.stderr || res.stdout).toBe(0);
    expect(res.stdout).toContain('PACK_SMOKE_OK');

    const ciYml = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf-8');
    expect(ciYml).toContain('pack-smoke:');
    expect(ciYml).toContain('ubuntu-latest');
    expect(ciYml).toContain('windows-latest');
    expect(ciYml).toContain('macos-latest');
  }, 30000);

  it('schema-compat-all-versions: all historical schema versions 1.0.0 through 1.7.0 validate under ReportSchema', () => {
    const versions = ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0'];
    expect([...SUPPORTED_SCHEMA_VERSIONS]).toEqual(versions);

    const fixturePath = path.join(REPO_ROOT, 'fixtures/wp1-schema/valid-report.json');
    const base100 = JSON.parse(fs.readFileSync(fixturePath, 'utf-8')) as Record<string, unknown>;

    for (const ver of versions) {
      const sample: Record<string, unknown> = {
        ...base100,
        schemaVersion: ver,
      };
      if (ver >= '1.1.0') sample.diagnostics = [];
      if (ver >= '1.6.0') {
        sample.incomplete = false;
        sample.incompleteReasons = [];
      }
      if (ver >= '1.7.0') {
        sample.suppressedFindings = [];
      }
      const parsed = ReportSchema.safeParse(sample);
      expect(parsed.success, `schema ${ver} failed: ${JSON.stringify(parsed.error)}`).toBe(true);
    }
  });

  it('rule-ids-never-reused: compatibility policy lists exact frozen catalog of active rule IDs', () => {
    const compatPath = path.join(REPO_ROOT, 'docs/compatibility.md');
    expect(fs.existsSync(compatPath)).toBe(true);
    const compat = fs.readFileSync(compatPath, 'utf-8');
    const ruleIds = ALL_DETECTORS.map((d) => d.id).sort();
    expect(new Set(ruleIds).size).toBe(ruleIds.length);
    for (const id of [...ruleIds, 'TB-WAIVER-EXPIRED']) {
      expect(compat).toContain(id);
    }
    expect(compat).toContain('0.x');
    expect(compat).toContain('Rule IDs are never reused');
  });

  it('helpuri-pages-exist: every detector helpUri and rule ID maps to an existing docs/rules/<ID>.md file', async () => {
    const pipelineRes = await runPipeline({
      repoPath: path.join(REPO_ROOT, 'fixtures/linkage-all'),
      now: '2026-12-10T00:00:00.000Z',
    });
    const sarif = renderSarifReport(pipelineRes.report);
    const sarifRules = sarif.runs[0]!.tool.driver.rules;
    expect(sarifRules.length).toBeGreaterThan(0);

    for (const rule of sarifRules) {
      expect(rule.helpUri).toBeTruthy();
      const docPath = path.join(REPO_ROOT, 'docs/rules', `${rule.id}.md`);
      expect(fs.existsSync(docPath), `Missing docs/rules/${rule.id}.md`).toBe(true);
    }

    for (const detector of [...ALL_DETECTORS.map((d) => d.id), 'TB-WAIVER-EXPIRED']) {
      const docPath = path.join(REPO_ROOT, 'docs/rules', `${detector}.md`);
      expect(fs.existsSync(docPath), `Missing docs/rules/${detector}.md`).toBe(true);
    }
  });

  it('templates-present: community templates, ADR 011, Dependabot, release workflow, and README exist', () => {
    const requiredFiles = [
      'README.md',
      'SUPPORT.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'CONTRIBUTING.md',
      '.github/dependabot.yml',
      '.github/workflows/release.yml',
      '.github/ISSUE_TEMPLATE/false_positive.yml',
      '.github/ISSUE_TEMPLATE/bug_report.yml',
      '.github/ISSUE_TEMPLATE/detector_request.yml',
      '.github/ISSUE_TEMPLATE/feature_request.yml',
      '.github/PULL_REQUEST_TEMPLATE.md',
      'docs/decisions/011-plugin-policy-0x.md',
      'docs/compatibility.md',
      'docs/FAQ.md',
      'docs/troubleshooting.md',
      'docs/architecture.md',
      'docs/security-model.md',
      'docs/threat-model.md',
    ];
    for (const rel of requiredFiles) {
      expect(fs.existsSync(path.join(REPO_ROOT, rel)), `Missing ${rel}`).toBe(true);
    }

    const fpTpl = fs.readFileSync(
      path.join(REPO_ROOT, '.github/ISSUE_TEMPLATE/false_positive.yml'),
      'utf-8',
    );
    expect(fpTpl.toLowerCase()).toContain('redacted');
    expect(fpTpl.toLowerCase()).toContain('finding');

    const releaseYml = fs.readFileSync(
      path.join(REPO_ROOT, '.github/workflows/release.yml'),
      'utf-8',
    );
    expect(releaseYml).toContain('id-token: write');
    expect(releaseYml).toContain('provenance');

    const adr11 = fs.readFileSync(
      path.join(REPO_ROOT, 'docs/decisions/011-plugin-policy-0x.md'),
      'utf-8',
    );
    expect(adr11.toLowerCase()).toContain('no plugin system in 0.x');
  });

  it('docs-links-valid: offline markdown relative link checker finds zero broken links across all docs', () => {
    const scriptPath = path.join(REPO_ROOT, 'scripts/check-docs-links.mjs');
    expect(fs.existsSync(scriptPath)).toBe(true);
    const out = execFileSync(process.execPath, [scriptPath], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
    });
    expect(out).toContain('LINKS_OK');
  });
});
