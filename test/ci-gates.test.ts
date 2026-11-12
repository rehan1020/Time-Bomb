import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { evaluateProbeResults } from '../scripts/net-isolation-probe.mjs';

describe('Phase R7e Acceptance: CI Gates & Audit Verification', () => {
  const rootDir = path.resolve(__dirname, '..');
  const ciWorkflowPath = path.join(rootDir, '.github/workflows/ci.yml');
  const requiredChecksDocPath = path.join(rootDir, 'docs/required-checks.md');

  it('wall-clock-grep-covers-apps: CI wall-clock prohibition audit covers apps/ and catches violations', () => {
    expect(fs.existsSync(ciWorkflowPath), 'CI workflow must exist').toBe(true);
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    // 1. CI must explicitly check both packages/*/src/** and apps/*/src/**
    expect(ciContent).toContain("'packages/*/src/**'");
    expect(ciContent).toContain("'apps/*/src/**'");

    // 2. Validate regex pattern catches wall-clock violations in apps/
    const forbiddenPattern = /\bDate\.now\(\)|\bnew\s+Date\(\)/;
    const sampleViolation1 = 'const timestamp = Date.now();';
    const sampleViolation2 = 'const currentTime = new Date();';
    const sampleAllowed1 = "const specificDate = new Date('2026-01-01');";
    const sampleAllowed2 = 'const dateFromVar = new Date(iso);';

    expect(forbiddenPattern.test(sampleViolation1)).toBe(true);
    expect(forbiddenPattern.test(sampleViolation2)).toBe(true);
    expect(forbiddenPattern.test(sampleAllowed1)).toBe(false);
    expect(forbiddenPattern.test(sampleAllowed2)).toBe(false);

    // 3. Scan existing apps/ code to verify zero violations exist today
    const appsDir = path.join(rootDir, 'apps');
    function checkDir(dir: string): string[] {
      const violations: string[] = [];
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== 'dist' && entry.name !== 'test') {
            violations.push(...checkDir(full));
          }
        } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
          const content = fs.readFileSync(full, 'utf-8');
          const lines = content.split('\n');
          lines.forEach((line, idx) => {
            if (
              forbiddenPattern.test(line) &&
              !line.trim().startsWith('//') &&
              !line.trim().startsWith('*')
            ) {
              violations.push(`${full}:${idx + 1}: ${line.trim()}`);
            }
          });
        }
      }
      return violations;
    }

    const appViolations = checkDir(appsDir);
    expect(
      appViolations,
      `Found wall clock violations in apps/: ${appViolations.join(', ')}`,
    ).toEqual([]);
  });

  it('required-checks-table-wellformed: markdown tables in docs/required-checks.md have consistent column counts', () => {
    expect(fs.existsSync(requiredChecksDocPath), 'required-checks.md must exist').toBe(true);
    const docContent = fs.readFileSync(requiredChecksDocPath, 'utf-8');
    const lines = docContent.split('\n');

    let inTable = false;
    let expectedCols = 0;
    const tableErrors: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!.trim();
      if (line.startsWith('|') && line.endsWith('|')) {
        // Strip leading and trailing pipe, then split by unescaped pipe
        // To be a valid markdown table cell, unescaped pipes delimit columns
        const cells = line
          .slice(1, -1)
          .split(/(?<!\\)\|/)
          .map((c) => c.trim());

        if (!inTable) {
          inTable = true;
          expectedCols = cells.length;
        } else if (cells.every((c) => /^:?-+:?$/.test(c))) {
          // Separator row
          if (cells.length !== expectedCols) {
            tableErrors.push(
              `Line ${i + 1}: separator row has ${cells.length} columns, expected ${expectedCols}`,
            );
          }
        } else {
          // Data row
          if (cells.length !== expectedCols) {
            tableErrors.push(
              `Line ${i + 1}: data row has ${cells.length} columns, expected ${expectedCols} -> "${line}"`,
            );
          }
        }
      } else {
        inTable = false;
      }
    }

    expect(
      tableErrors,
      `Malformed markdown table rows found: ${JSON.stringify(tableErrors, null, 2)}`,
    ).toEqual([]);
  });

  it('ci-required-checks-listed: docs/required-checks.md accurately documents all CI workflow gates', () => {
    expect(fs.existsSync(requiredChecksDocPath), 'required-checks.md must exist').toBe(true);
    const docContent = fs.readFileSync(requiredChecksDocPath, 'utf-8');
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    // Key gates that must be documented and present in CI
    const criticalGates = [
      'pnpm build',
      'git diff --exit-code',
      'pnpm typecheck',
      'pnpm format:check',
      'pnpm test',
      'test/dependency-cycle.test.ts',
      'test/determinism.test.ts',
      'pnpm golden:update',
      'scripts/determinism-hashes.mjs',
      'scripts/net-isolation-probe.mjs',
    ];

    for (const gate of criticalGates) {
      expect(docContent.includes(gate), `docs/required-checks.md must document gate: ${gate}`).toBe(
        true,
      );
      expect(ciContent.includes(gate), `.github/workflows/ci.yml must include step: ${gate}`).toBe(
        true,
      );
    }
  });

  it('pr-template-has-golden-section: .github/PULL_REQUEST_TEMPLATE.md exists with Golden changes and invariant checklist', () => {
    const prTemplatePath = path.join(rootDir, '.github/PULL_REQUEST_TEMPLATE.md');
    expect(fs.existsSync(prTemplatePath), '.github/PULL_REQUEST_TEMPLATE.md must exist').toBe(true);
    const content = fs.readFileSync(prTemplatePath, 'utf-8');

    // Must have Golden changes section
    expect(content).toMatch(/##\s+Golden changes/i);

    // Must have checklist for core product invariants
    const invariants = ['DET-1', 'NET-1', 'EVID-1', 'CONF-1', 'LOWER-1', 'EXEC-1'];
    for (const inv of invariants) {
      expect(content).toContain(inv);
    }
  });

  it('ci-golden-governance-step-present: CI workflow includes PR description governance step for fixture goldens', () => {
    expect(fs.existsSync(ciWorkflowPath), 'CI workflow must exist').toBe(true);
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    // Must have step checking PR body and GITHUB_EVENT_PATH
    expect(ciContent).toContain('GITHUB_EVENT_PATH');
    expect(ciContent).toMatch(/Golden changes/i);
    expect(ciContent).toContain('fixtures');
  });

  it('ci-fetch-depth-zero: CI checkout uses fetch-depth: 0 for full git history (W1)', () => {
    expect(fs.existsSync(ciWorkflowPath), 'CI workflow must exist').toBe(true);
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    // Must specify fetch-depth: 0 for actions/checkout in the gate job
    expect(ciContent).toMatch(/uses:\s+actions\/checkout@[\w\d]+[\s\S]*?fetch-depth:\s*0/);
  });

  it('ci-golden-governance-fail-closed: golden governance step does not swallow diff errors (W1)', () => {
    expect(fs.existsSync(ciWorkflowPath), 'CI workflow must exist').toBe(true);
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    // Must NOT swallow diff errors with 2>/dev/null or || true on the git diff command
    expect(ciContent).not.toContain('2>/dev/null');
    expect(ciContent).not.toMatch(/git diff[^\r\n]*\|\|\s*true/);
  });

  it('pr-golden-body-content-check: validates non-placeholder golden changes explanation (W2)', () => {
    function validateGoldenPRBody(body: string): { valid: boolean; reason?: string } {
      const match = body.match(/##\s*Golden changes\s*([\s\S]*?)(?:##|$)/i);
      if (!match) {
        return { valid: false, reason: 'Missing ## Golden changes section' };
      }
      const clean = match[1]!.replace(/<!--[\s\S]*?-->/g, '').trim();
      if (!clean || /^none\.?$/i.test(clean)) {
        return { valid: false, reason: 'Contains only placeholder comments or "None"' };
      }
      return { valid: true };
    }

    // 1. Missing section
    expect(validateGoldenPRBody('## Description\nSome PR').valid).toBe(false);

    // 2. Default template with comments and None
    const defaultTemplateBody = `
## Description
Updated detector

## Golden changes
<!-- If this PR modifies goldens... -->
None.
`;
    expect(validateGoldenPRBody(defaultTemplateBody).valid).toBe(false);

    // 3. Template with only HTML comments
    const commentsOnlyBody = `
## Golden changes
<!-- explain why goldens changed -->
`;
    expect(validateGoldenPRBody(commentsOnlyBody).valid).toBe(false);

    // 4. PR body with actual explanation
    const validBody = `
## Description
Updated detector

## Golden changes
fixtures/cascade-basic/expected/report.md: updated formatting for days remaining.
`;
    expect(validateGoldenPRBody(validBody).valid).toBe(true);
  });

  it('net-probe-evaluation: evaluates probe results and detects leaks accurately (X3)', () => {
    // 1. All network calls failed -> isolated
    const isolated = evaluateProbeResults({
      dns: { success: false, error: 'ENOTFOUND' },
      tcp: { success: false, error: 'ECONNREFUSED' },
      fetch: { success: false, error: 'fetch failed' },
    });
    expect(isolated.isolated).toBe(true);
    expect(isolated.leaks).toEqual([]);

    // 2. DNS leak
    const dnsLeak = evaluateProbeResults({
      dns: { success: true, address: '93.184.216.34' },
      tcp: { success: false, error: 'ECONNREFUSED' },
      fetch: { success: false, error: 'fetch failed' },
    });
    expect(dnsLeak.isolated).toBe(false);
    expect(dnsLeak.leaks.length).toBe(1);
    expect(dnsLeak.leaks[0]).toContain('DNS resolved');

    // 3. TCP leak
    const tcpLeak = evaluateProbeResults({
      dns: { success: false, error: 'ENOTFOUND' },
      tcp: { success: true },
      fetch: { success: false, error: 'fetch failed' },
    });
    expect(tcpLeak.isolated).toBe(false);
    expect(tcpLeak.leaks.length).toBe(1);
    expect(tcpLeak.leaks[0]).toContain('TCP connection succeeded');

    // 4. Fetch leak
    const fetchLeak = evaluateProbeResults({
      dns: { success: false, error: 'ENOTFOUND' },
      tcp: { success: false, error: 'ECONNREFUSED' },
      fetch: { success: true, status: 200 },
    });
    expect(fetchLeak.isolated).toBe(false);
    expect(fetchLeak.leaks.length).toBe(1);
    expect(fetchLeak.leaks[0]).toContain('fetch succeeded');
  });

  it('ci-net-job-path-preserved: asserts the net-denied-scan run command passes PATH into unshare (Y2)', () => {
    expect(fs.existsSync(ciWorkflowPath), 'CI workflow must exist').toBe(true);
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    // Extract net-denied-scan job section
    const netJobMatch = ciContent.match(/net-denied-scan:[\s\S]*?(?=\n\s\s\w|$)/);
    expect(netJobMatch, 'net-denied-scan job must be present').toBeTruthy();
    const netJobContent = netJobMatch![0];

    // Assert PATH preservation via sudo env "PATH=$PATH" unshare or sudo -E unshare
    expect(netJobContent).toMatch(/sudo.*PATH=\$PATH.*unshare|sudo -E.*unshare/);
  });

  it('ci-no-swallowed-errors: asserts no command in ci.yml contains .catch(() => {}) or unauthorized || true (Y2)', () => {
    expect(fs.existsSync(ciWorkflowPath), 'CI workflow must exist').toBe(true);
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    // 1. Zero instances of .catch(() => {}) anywhere in CI
    expect(ciContent).not.toContain('.catch(() => {})');
    expect(ciContent).not.toMatch(/\.catch\s*\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/);

    // 2. No || true outside grep empty-match fallback assignments
    const lines = ciContent.split('\n');
    const unauthorizedOrTrue: string[] = [];
    lines.forEach((line, idx) => {
      if (line.includes('|| true')) {
        const trimmed = line.trim();
        // Allowlist only empty grep pattern assignments where grep exits 1 on 0 matches
        const isAllowlistedGrep =
          trimmed.includes('grep') &&
          (trimmed.startsWith('CHANGED_GOLDENS=') || trimmed.startsWith('FORBIDDEN='));
        if (!isAllowlistedGrep) {
          unauthorizedOrTrue.push(`Line ${idx + 1}: ${trimmed}`);
        }
      }
    });

    expect(
      unauthorizedOrTrue,
      `Unauthorized '|| true' found in ci.yml: ${JSON.stringify(unauthorizedOrTrue, null, 2)}`,
    ).toEqual([]);
  });

  it('ci-net-probe-before-and-after: asserts net-isolation-probe.mjs runs both before and after scans in net-denied-scan (Y2)', () => {
    expect(fs.existsSync(ciWorkflowPath), 'CI workflow must exist').toBe(true);
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    const netJobMatch = ciContent.match(/net-denied-scan:[\s\S]*?(?=\n\s\s\w|$)/);
    expect(netJobMatch, 'net-denied-scan job must be present').toBeTruthy();
    const netJobContent = netJobMatch![0];

    // Must invoke net-isolation-probe.mjs at least twice
    const probeMatches = netJobContent.match(/scripts\/net-isolation-probe\.mjs/g);
    expect(
      probeMatches && probeMatches.length >= 2,
      `net-isolation-probe.mjs must run before and after scans in net-denied-scan, found ${probeMatches?.length ?? 0}`,
    ).toBe(true);

    // Verify ordering: probe -> scan -> probe
    const firstProbe = netJobContent.indexOf('scripts/net-isolation-probe.mjs');
    const scanCall = netJobContent.indexOf('timebomb.js scan');
    const secondProbe = netJobContent.lastIndexOf('scripts/net-isolation-probe.mjs');

    expect(firstProbe).toBeLessThan(scanCall);
    expect(scanCall).toBeLessThan(secondProbe);
  });

  it('ci-locale-install-explicit: asserts determinism-matrix explicitly installs locales package and verifies presence (Y6)', () => {
    expect(fs.existsSync(ciWorkflowPath), 'CI workflow must exist').toBe(true);
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    const matrixJobMatch = ciContent.match(/determinism-matrix:[\s\S]*?(?=\n\s\s\w|$)/);
    expect(matrixJobMatch, 'determinism-matrix job must be present').toBeTruthy();
    const matrixContent = matrixJobMatch![0];

    // Assert explicit apt-get update and apt-get install -y locales
    expect(matrixContent).toMatch(/sudo apt-get update && sudo apt-get install -y locales/);

    // Assert locale presence verification without || true
    expect(matrixContent).not.toMatch(/locale-gen.*\|\|\s*true/);
    expect(matrixContent).toMatch(/locale -a \| grep -i/);
  });
});
