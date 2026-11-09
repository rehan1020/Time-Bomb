import { describe, it, expect } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';

describe('Phase R7e Acceptance: CI Gates & Audit Verification', () => {
  const rootDir = path.resolve(__dirname, '..');
  const ciWorkflowPath = path.join(rootDir, '.github/workflows/ci.yml');
  const requiredChecksDocPath = path.join(rootDir, 'docs/required-checks.md');

  it('lint-bans-wallclock: CI wall-clock prohibition audit covers apps/ and catches violations', () => {
    expect(fs.existsSync(ciWorkflowPath), 'CI workflow must exist').toBe(true);
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    // 1. CI must explicitly check both packages/*/src/** and apps/*/src/**
    expect(ciContent).toContain("'packages/*/src/**'");
    expect(ciContent).toContain("'apps/*/src/**'");

    // 2. Validate regex pattern catches wall-clock violations in apps/
    const forbiddenPattern = /\bDate\.now\(\)|\bnew\s+Date\(\)/;
    const sampleViolation1 = 'const timestamp = Date.now();';
    const sampleViolation2 = 'const currentTime = new Date();';
    const sampleAllowed = "const specificDate = new Date('2026-01-01');";

    expect(forbiddenPattern.test(sampleViolation1)).toBe(true);
    expect(forbiddenPattern.test(sampleViolation2)).toBe(true);
    expect(forbiddenPattern.test(sampleAllowed)).toBe(false);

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

  it('ci-required-checks-listed: docs/required-checks.md accurately documents all CI workflow gates', () => {
    expect(fs.existsSync(requiredChecksDocPath), 'required-checks.md must exist').toBe(true);
    const docContent = fs.readFileSync(requiredChecksDocPath, 'utf-8');
    const ciContent = fs.readFileSync(ciWorkflowPath, 'utf-8');

    // Key gates that must be documented and present in CI
    const criticalGates = [
      'pnpm build',
      'git diff --exit-code',
      'pnpm typecheck',
      'pnpm lint',
      'pnpm format:check',
      'pnpm test',
      'test/dependency-cycle.test.ts',
      'test/determinism.test.ts',
      'pnpm golden:update',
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
});
