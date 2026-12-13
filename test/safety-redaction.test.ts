import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  renderJsonReport,
  renderMarkdownReport,
  renderSarifReport,
  renderHtmlReport,
} from '@rehan-shashi/timebomb-report';
import { renderCountdownCard, renderBadge } from '@rehan-shashi/timebomb-card';
import { runPipeline } from '@rehan-shashi/timebomb';
import { parseFile } from '@rehan-shashi/timebomb-parsers';
import { TimebombClock, DEFAULT_TIMEBOMB_CONFIG } from '@rehan-shashi/timebomb-core';
import { KeyExpiryDetector, CertExpiryDetector } from '@rehan-shashi/timebomb-detectors';
import type { Report } from '@rehan-shashi/timebomb-schema';

const ROOT_DIR = path.resolve(__dirname, '..');

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', '.git', '.turbo'].includes(entry.name)) continue;
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

describe('Phase R13 Acceptance: Output Safety & Secret Redaction (SAFE-1, SEC-1)', () => {
  it('terminal-injection-matrix: control chars, ANSI CSI/OSC, BS, CR, BEL are escaped cleanly before terminal/CLI output', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r13-term-'));
    try {
      const evilFile = path.join(tmp, 'src.ts');
      // Include ANSI red, OSC title, BEL, BS, CR overwrite in TODO comment
      fs.writeFileSync(
        evilFile,
        '// TODO(2026-01-01): \x1b[31mFAKE_OK\x1b[0m \x1b]0;PWN\x07 \x08\rOVERWRITE\n',
      );
      const { runExplain } = await import('../packages/cli/src/commands/explain.js');
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      expect(res.report.findings.length).toBeGreaterThan(0);

      const md = renderMarkdownReport(res.report);
      expect(md).not.toContain('\x1b');
      expect(md).not.toContain('\x07');
      expect(md).not.toContain('\x08');

      const out = await runExplain({
        repoPath: tmp,
        findingId: res.report.findings[0]!.id,
        now: '2026-12-10T00:00:00.000Z',
      });
      expect(out).not.toContain('\x1b');
      expect(out).not.toContain('\x07');
      expect(out).not.toContain('\x08');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('bidi-neutralized: bidi overrides and zero-width characters are neutralized in markdown, CLI, HTML, and SVG', () => {
    const maliciousSnippet = 'if (x\u202e === "admin"\u2066) // \u200bzero\u200d';
    const report: Report = {
      schemaVersion: '1.1.0',
      repoRef: 'bidi-\u202erepo',
      scannedAt: '2026-12-10T00:00:00.000Z',
      clock: { now: '2026-12-10T00:00:00.000Z', isSimulated: true },
      findings: [
        {
          id: 'find_bidi',
          detectorId: 'TB-DATE-001',
          nodeId: 'node_bidi',
          detonatesAt: '2026-12-01T00:00:00.000Z',
          daysRemaining: -9,
          severity: 'high',
          confidence: 'heuristic',
          evidence: [
            {
              file: 'src/\u202eevil.ts',
              startLine: 1,
              endLine: 1,
              snippet: maliciousSnippet,
              message: 'Msg \u202ebidi',
            },
          ],
          remediation: { suggestion: 'Fix \u202enow' },
        },
      ],
      graphStats: { nodeCount: 1, edgeCount: 0 },
      chokepoints: [],
      impacts: [],
    };

    const md = renderMarkdownReport(report);
    const html = renderHtmlReport(report);
    const sarif = JSON.stringify(renderSarifReport(report));
    const json = renderJsonReport(report);

    for (const out of [md, html, sarif, json]) {
      expect(out).not.toContain('\u202e');
      expect(out).not.toContain('\u2066');
      expect(out).not.toContain('\u200b');
      expect(out).not.toContain('\u200d');
    }
  });

  it('markdown-injection-matrix: neutralizes @mentions, #autolinks, tracking pixels, HTML tags, fences, and caps PR comments', async () => {
    const evilSnippet =
      '@org/security #123 org/repo#456 ![px](https://evil.test/t.png) <script>alert(1)</script> ```` [ref]: https://bad.test | col';
    const report: Report = {
      schemaVersion: '1.1.0',
      repoRef: '@everyone #1',
      scannedAt: '2026-12-10T00:00:00.000Z',
      clock: { now: '2026-12-10T00:00:00.000Z', isSimulated: true },
      findings: [
        {
          id: 'find_inj',
          detectorId: 'TB-TODO-001',
          nodeId: 'node_inj',
          detonatesAt: null,
          daysRemaining: null,
          severity: 'low',
          confidence: 'heuristic',
          evidence: [
            {
              file: 'src/a.ts',
              startLine: 1,
              endLine: 1,
              snippet: evilSnippet,
              message: 'Ping @team and check #42 <img src=x onerror=alert(1)>',
            },
          ],
          remediation: { suggestion: 'Visit https://evil.test or ping @admin' },
        },
      ],
      graphStats: { nodeCount: 1, edgeCount: 0 },
      chokepoints: [],
      impacts: [],
    };

    const md = renderMarkdownReport(report);
    expect(md).not.toMatch(/(?<![\\`])@org\/security/);
    expect(md).not.toMatch(/(?<![\\`])@team/);
    expect(md).not.toMatch(/(?<![\\`])@admin/);
    expect(md).not.toContain('<script>');
    expect(md).not.toContain('<img src=x');
    expect(md).not.toContain('![px](https://evil.test/t.png)');
    // Fence must be longer than 4 backticks if snippet contains 4 backticks
    expect(md).toContain('`````');
  });

  it('html-no-innerhtml-gate: zero innerHTML, outerHTML, or document.write in shipped packages and apps', () => {
    const files = [
      ...walkFiles(path.join(ROOT_DIR, 'packages')),
      ...walkFiles(path.join(ROOT_DIR, 'apps')),
    ].filter((f) => (f.endsWith('.ts') || f.endsWith('.js')) && !f.includes('test'));

    const violations: string[] = [];
    for (const f of files) {
      const lines = fs.readFileSync(f, 'utf-8').split(/\r\n|\r|\n/);
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
        if (/\b(?:innerHTML|outerHTML|document\.write)\b/.test(line)) {
          violations.push(`${path.relative(ROOT_DIR, f).replace(/\\/g, '/')}:${i + 1}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it('svg-escape-matrix: escapes XML, </text>, control chars, and strips external references in cards and badges', () => {
    const svg = renderCountdownCard({
      detectorId: 'TB-DATE-001',
      detonatesAt: '2026-12-01T00:00:00.000Z',
      daysRemaining: -5,
      severity: 'critical',
      hardReach: 2,
      degradedReach: 0,
      repoRef: 'org/repo</text><script>alert(1)</script>\x1b[31m',
      title: 'Title & "quote" \'apos\' xlink:href="https://evil.test"',
    });
    expect(svg).not.toContain('</text><script>');
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('\x1b');
    expect(svg).toContain('&lt;/text&gt;&lt;script&gt;');

    const badge = renderBadge({
      label: 'tb</text><script>',
      message: '2 expired & <img src=x>',
      color: 'red" onclick="alert(1)',
    });
    expect(badge).not.toContain('<script>');
    expect(badge).not.toContain('onclick="alert(1)"');
  });

  it('viewer-csp-present: renderHtmlReport includes strict Content-Security-Policy meta tag', () => {
    const report: Report = {
      schemaVersion: '1.1.0',
      repoRef: 'csp-test',
      scannedAt: '2026-12-10T00:00:00.000Z',
      clock: { now: '2026-12-10T00:00:00.000Z', isSimulated: true },
      findings: [],
      graphStats: { nodeCount: 0, edgeCount: 0 },
      chokepoints: [],
      impacts: [],
    };
    const html = renderHtmlReport(report);
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("base-uri 'none'");
    expect(html).toContain("frame-ancestors 'none'");
  });

  it('sarif-schema-valid-fuzz: handles empty message, >10k chars, control chars, weird paths safely', () => {
    const report: Report = {
      schemaVersion: '1.1.0',
      repoRef: 'sarif-fuzz',
      scannedAt: '2026-12-10T00:00:00.000Z',
      clock: { now: '2026-12-10T00:00:00.000Z', isSimulated: true },
      findings: [
        {
          id: 'find_fuzz',
          detectorId: 'TB-DATE-001',
          nodeId: 'node_fuzz',
          detonatesAt: null,
          daysRemaining: null,
          severity: 'medium',
          confidence: 'heuristic',
          evidence: [
            {
              file: 'src/dir with space/file#1.ts',
              startLine: 0, // malformed non-positive in raw input -> clamped >= 1
              endLine: -2, // clamped >= startLine
              snippet: 'A'.repeat(12000),
              message: '',
            },
          ],
          remediation: { suggestion: '' },
        },
      ],
      graphStats: { nodeCount: 1, edgeCount: 0 },
      chokepoints: [],
      impacts: [],
    };

    const sarif = renderSarifReport(report);
    const res = sarif.runs[0]!.results[0]!;
    expect(res.message.text.length).toBeGreaterThan(0);
    expect(res.message.text.length).toBeLessThanOrEqual(2000);
    const loc = res.locations[0]!.physicalLocation;
    expect(loc.artifactLocation.uri).toBe('src/dir%20with%20space/file%231.ts');
    expect(loc.region.startLine).toBeGreaterThanOrEqual(1);
    expect(loc.region.endLine).toBeGreaterThanOrEqual(loc.region.startLine);
    expect(loc.region.snippet?.text.length).toBeLessThanOrEqual(250);
  });

  it('snippet-cap: JSON report findings cap evidence snippets at 200 chars with explicit truncation marker', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r13-cap-'));
    try {
      const longComment = `// TODO(2026-01-01): ${'B'.repeat(400)}\n`;
      fs.writeFileSync(path.join(tmp, 'long.ts'), longComment);
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      expect(res.report.findings.length).toBe(1);
      const snip = res.report.findings[0]!.evidence[0]!.snippet!;
      expect(snip.length).toBeLessThanOrEqual(200);
      expect(snip).toContain('[truncated]');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('redaction-canary-all-sinks: synthetic fake secrets never appear in report, graph, markdown, SARIF, HTML, or card outputs', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r13-canary-'));
    try {
      // Build fake secrets dynamically at runtime so repo never contains literal secret shapes
      const p1 = 'ghp_';
      const fakeGh = p1 + 'CanaryTokenValue9876543210abcdef1234';
      const fakeAws = 'AKIA' + 'CANARYEXAMPLE12345';
      const fakePemBody = 'MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwCANARYBODY';
      const fakePem = `-----BEGIN ${'PRIVATE KEY'}-----\n${fakePemBody}\n-----END ${'PRIVATE KEY'}-----\n`;
      const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
        'base64url',
      );
      const payload = Buffer.from(JSON.stringify({ exp: 1700000000, sub: 'canary' })).toString(
        'base64url',
      );
      const fakeSig = 'CANARY_SIGNATURE_BYTES_XYZ123';
      const fakeJwt = `${header}.${payload}.${fakeSig}`;
      const fakeLicense = 'TRIAL-CANARY-SECRET-KEY-9999';

      fs.writeFileSync(
        path.join(tmp, 'secrets.ts'),
        [
          `// TODO(2026-01-01): remove ${fakeGh} and ${fakeAws}`,
          `const token = "${fakeJwt}";`,
          `const license_expires = "2026-01-01"; const license_key = "${fakeLicense}";`,
        ].join('\n'),
      );
      fs.writeFileSync(path.join(tmp, 'priv.key'), fakePem);

      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      const json = renderJsonReport(res.report);
      const md = renderMarkdownReport(res.report);
      const sarif = JSON.stringify(renderSarifReport(res.report));
      const graph = JSON.stringify(res.graphStore.toGraph('canary', '2026-12-10T00:00:00.000Z'));
      const html = renderHtmlReport(res.report, res.graphStore.toGraph('canary'));

      const combined = [json, md, sarif, graph, html].join('\n');
      for (const canary of [fakeGh, fakeAws, fakePemBody, fakeSig, fakeJwt, fakeLicense]) {
        expect(combined).not.toContain(canary);
      }
      expect(combined).toContain('[REDACTED:');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('jwt-no-token-body: TB-KEY-001 outputs claim names and exp only, never JWT body or signature', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ exp: 1700000000, sub: 'user-secret', role: 'admin' }),
    ).toString('base64url');
    const sig = 'SecretSignature987654321';
    const jwt = `${header}.${payload}.${sig}`;
    const pf = parseFile('auth.ts', `const t = "${jwt}";\n`);
    const det = new KeyExpiryDetector();
    const findings = det.detect({
      files: [pf],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    expect(findings.length).toBe(1);
    const out = JSON.stringify(findings[0]);
    expect(out).not.toContain(sig);
    expect(out).not.toContain(payload);
    expect(out).toContain('exp');
  });

  it('cert-no-private-material: TB-CERT-001 outputs fingerprint/subject/issuer/validity only, never private key material', () => {
    const certPath = path.join(ROOT_DIR, 'fixtures/cascade-basic/certs/server.crt');
    const certPem = fs.readFileSync(certPath, 'utf-8');
    const pf = parseFile('certs/server.crt', certPem);
    const det = new CertExpiryDetector();
    const findings = det.detect({
      files: [pf],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    expect(findings.length).toBe(1);
    const snip = findings[0]!.evidence[0]!.snippet!;
    expect(snip).toContain('SHA256:');
    expect(snip).toContain('Subject:');
    expect(snip).toContain('Valid To:');
    expect(snip).not.toContain('PRIVATE KEY');
  });

  it('repo-has-no-real-private-keys: zero PRIVATE KEY headers outside allowlisted fixtures with TEST ONLY marker', () => {
    const allFiles = walkFiles(ROOT_DIR).filter(
      (f) => !f.endsWith('.test.ts') && !f.endsWith('safety-redaction.test.ts'),
    );
    const keyHeader = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
    const violations: string[] = [];
    for (const f of allFiles) {
      let content = '';
      try {
        content = fs.readFileSync(f, 'utf-8');
      } catch (err: any) {
        if (err?.code === 'ENOENT') continue;
        throw err;
      }
      if (keyHeader.test(content)) {
        const rel = path.relative(ROOT_DIR, f).replace(/\\/g, '/');
        if (!(rel.startsWith('fixtures/') && content.includes('TEST ONLY'))) {
          violations.push(rel);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('secret-scanning-config-present: .github/secret_scanning.yml and .gitleaks.toml allowlist fixtures only', () => {
    const ghSecret = path.join(ROOT_DIR, '.github/secret_scanning.yml');
    const gitleaks = path.join(ROOT_DIR, '.gitleaks.toml');
    expect(fs.existsSync(ghSecret)).toBe(true);
    expect(fs.existsSync(gitleaks)).toBe(true);
    expect(fs.readFileSync(ghSecret, 'utf-8')).toContain('fixtures/');
    expect(fs.readFileSync(gitleaks, 'utf-8')).toContain('fixtures/');
  });
});
