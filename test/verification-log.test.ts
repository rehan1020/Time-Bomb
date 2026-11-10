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
});
