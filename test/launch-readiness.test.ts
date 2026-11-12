import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Phase R11e Acceptance: Launch Readiness Kit & Drafts Verification', () => {
  const rootDir = path.resolve(__dirname, '..');

  const DRAFT_FILES = [
    'policies/TAKEDOWN.md',
    'policies/PRIVACY.md',
    'docs/runbooks/takedown-request.md',
    'docs/runbooks/security-report.md',
    'docs/launch/methodology-public.md',
    'docs/launch/name-clearance.md',
    'docs/launch/prior-art.md',
    'docs/launch/launch-checklist.md',
    'docs/launch/show-hn-draft.md',
    'docs/launch/post-draft.md',
    'docs/pilot-runbook.md',
    'docs/corpus-publication-gate.md',
  ];

  it('launch-docs-draft-headers: every prepared launch file starts with exact DRAFT header', () => {
    const EXPECTED_HEADER = '# DRAFT (agent-prepared; requires human review before use)';

    for (const relPath of DRAFT_FILES) {
      const fullPath = path.join(rootDir, relPath);
      expect(fs.existsSync(fullPath), `File must exist: ${relPath}`).toBe(true);
      const content = fs.readFileSync(fullPath, 'utf-8');
      const firstLine = content.split('\n')[0]?.trim();
      expect(
        firstLine,
        `File ${relPath} must begin with exact DRAFT header: "${EXPECTED_HEADER}"`,
      ).toBe(EXPECTED_HEADER);
    }
  });

  it('human-placeholders-present: asserts each prepared launch file contains at least one HUMAN: placeholder', () => {
    for (const relPath of DRAFT_FILES) {
      const fullPath = path.join(rootDir, relPath);
      expect(fs.existsSync(fullPath), `File must exist: ${relPath}`).toBe(true);
      const content = fs.readFileSync(fullPath, 'utf-8');
      expect(
        content.includes('HUMAN:'),
        `File ${relPath} must contain labeled HUMAN: placeholder(s)`,
      ).toBe(true);
    }
  });

  it('launch-docs-no-numbers: show-hn-draft.md, post-draft.md, and methodology-public.md contain zero fabricated precision or recall numbers', () => {
    const textFiles = [
      'docs/launch/show-hn-draft.md',
      'docs/launch/post-draft.md',
      'docs/launch/methodology-public.md',
    ];

    for (const relPath of textFiles) {
      const fullPath = path.join(rootDir, relPath);
      expect(fs.existsSync(fullPath), `File must exist: ${relPath}`).toBe(true);
      const content = fs.readFileSync(fullPath, 'utf-8');
      const lines = content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.includes('%')) {
          // If a % sign is present, it MUST be inside a HUMAN placeholder
          expect(
            line.includes('HUMAN:'),
            `Line ${i + 1} of ${relPath} contains '%' outside of a HUMAN: placeholder: "${line.trim()}"`,
          ).toBe(true);
        }
      }
    }
  });

  it('launch-checklist-all-not-done: launch-checklist.md has zero checked checkboxes ([x]) for launch gates', () => {
    const checklistPath = path.join(rootDir, 'docs/launch/launch-checklist.md');
    expect(fs.existsSync(checklistPath), 'launch-checklist.md must exist').toBe(true);
    const content = fs.readFileSync(checklistPath, 'utf-8');

    // Prohibit [x] or [X]
    expect(content).not.toMatch(/\[[xX]\]/);
    expect(content).toContain('[ ]');
  });

  it('privacy-policy-matches-edge-code: reads apps/edge/src and asserts PRIVACY.md matches zero-logging determination', () => {
    const edgeSrcDir = path.join(rootDir, 'apps/edge/src');
    expect(fs.existsSync(edgeSrcDir), 'apps/edge/src must exist').toBe(true);

    const edgeFiles = fs.readdirSync(edgeSrcDir).filter((f) => f.endsWith('.ts'));
    let hasLoggingOrStorage = false;

    for (const file of edgeFiles) {
      const code = fs.readFileSync(path.join(edgeSrcDir, file), 'utf-8');
      if (
        code.includes('console.log') ||
        code.includes('console.info') ||
        code.includes('fs.write') ||
        code.includes('database') ||
        code.includes('fetch(') ||
        code.includes('Set-Cookie')
      ) {
        hasLoggingOrStorage = true;
        break;
      }
    }

    // Edge code does zero logging or storage
    expect(hasLoggingOrStorage).toBe(false);

    // Verify PRIVACY.md documents zero logging and cites source files
    const privacyPath = path.join(rootDir, 'policies/PRIVACY.md');
    expect(fs.existsSync(privacyPath), 'PRIVACY.md must exist').toBe(true);
    const privacyContent = fs.readFileSync(privacyPath, 'utf-8');

    expect(privacyContent.toLowerCase()).toContain('zero logging');
    expect(privacyContent).toContain('apps/edge/src');
    expect(privacyContent).toContain('HUMAN:');
  });
});
