import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Verification Log & Launch Status Integrity (Phase R10f)', () => {
  const logPath = path.resolve('docs/verification-log.md');
  const statusPath = path.resolve('docs/status.md');

  it('log-has-no-cache-replays: verification log contains zero FULL TURBO cache replay indicators', () => {
    const logContent = fs.readFileSync(logPath, 'utf-8');
    expect(logContent).not.toMatch(/FULL TURBO/);
    expect(logContent).not.toMatch(/cache hit,\s+replaying/i);
  });

  it('log-ci-placeholder-present: asserts that the labeled HUMAN CI run placeholder is present', () => {
    const logContent = fs.readFileSync(logPath, 'utf-8');
    expect(logContent).toContain('HUMAN: paste URL of the green CI run');
  });

  it('status-final-wording: asserts docs/status.md Final row contains the exact pending wording', () => {
    const statusContent = fs.readFileSync(statusPath, 'utf-8');
    expect(statusContent).toContain('Completed (local run); CI evidence pending human link');
  });

  it('log-status-vocabulary: asserts no row in the invariant table contains VERIFIED without a parenthesized qualifier (Y3)', () => {
    const logContent = fs.readFileSync(logPath, 'utf-8');
    // Extract Section 1 table
    const tableMatch = logContent.match(
      /## 1\. Product Invariant Verification Summary[\s\S]*?(?=\n## 2\.|$)/,
    );
    expect(tableMatch, 'Section 1 table must exist').toBeTruthy();
    const tableLines = tableMatch![0].split('\n').filter((l) => l.trim().startsWith('|'));

    // Check data rows (skip header and separator)
    const dataRows = tableLines.slice(2);
    expect(dataRows.length).toBeGreaterThan(0);

    for (const row of dataRows) {
      const cells = row
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      const statusCell = cells[cells.length - 1] ?? '';
      // Bare "VERIFIED" without parenthesized qualifier is prohibited
      const hasBareVerified = /\bVERIFIED\b(?!\s*\()/.test(statusCell);
      expect(
        hasBareVerified,
        `Status cell "${statusCell}" in row "${row}" contains bare VERIFIED without parenthesized qualifier`,
      ).toBe(false);

      // Must be one of the three sanctioned states:
      // - VERIFIED (local, ...)
      // - ENFORCED IN CI (pending run)
      // - NOT RUN
      const validVocabulary =
        /^(\*\*|`|)VERIFIED \(local, [^)]+\)(\*\*|`|)$/.test(statusCell) ||
        /^(\*\*|`|)ENFORCED IN CI \(pending run\)(\*\*|`|)$/.test(statusCell) ||
        /^(\*\*|`|)NOT RUN(\*\*|`|)$/.test(statusCell);

      expect(
        validVocabulary,
        `Status cell "${statusCell}" must strictly use vocabulary: VERIFIED (local, ...), ENFORCED IN CI (pending run), or NOT RUN`,
      ).toBe(true);
    }
  });

  it('log-pending-ci-consistency: while section 10 has HUMAN:, asserts no row claims stronger than ENFORCED IN CI (pending run) for DET-1 locale or NET-1 isolation (Y3)', () => {
    const logContent = fs.readFileSync(logPath, 'utf-8');
    if (logContent.includes('HUMAN:')) {
      const tableMatch = logContent.match(
        /## 1\. Product Invariant Verification Summary[\s\S]*?(?=\n## 2\.|$)/,
      );
      expect(tableMatch).toBeTruthy();
      const tableLines = tableMatch![0].split('\n').filter((l) => l.trim().startsWith('|'));
      const dataRows = tableLines.slice(2);

      for (const row of dataRows) {
        const cells = row
          .split('|')
          .map((c) => c.trim())
          .filter(Boolean);
        const name = (cells[1] ?? '').toLowerCase();
        if (
          name.includes('locale') ||
          name.includes('matrix') ||
          name.includes('namespace isolation') ||
          name.includes('unshare')
        ) {
          expect(row).toContain('ENFORCED IN CI (pending run)');
        }
      }
    }
  });

  it('log-probe-description-matches-script: asserts probe target descriptions match script constants (Y3)', () => {
    const logContent = fs.readFileSync(logPath, 'utf-8');
    // Section 8 must describe DNS example.com, TCP 1.1.1.1:443, and fetch https://example.com
    const sec8Match = logContent.match(/## 8\. Network Security[\s\S]*?(?=\n## 9\.|$)/);
    expect(sec8Match, 'Section 8 must exist').toBeTruthy();
    const sec8Text = sec8Match![0];

    expect(sec8Text).toContain('example.com');
    expect(sec8Text).toContain('1.1.1.1:443');
    expect(sec8Text).toContain('https://example.com');
  });
});
