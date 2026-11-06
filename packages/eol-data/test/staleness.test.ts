import { describe, it, expect } from 'vitest';
import { checkSnapshotStaleness, EolSnapshot } from '../src/index.js';
import fs from 'node:fs';
import path from 'node:path';

const FIXTURES_DIR = path.resolve(__dirname, '../../../fixtures/wp5-eol');

describe('EOL Snapshot Staleness Checker', () => {
  const clockNow = '2026-11-06T12:00:00.000Z';

  it('warns when snapshot is older than 30 days (acceptance criteria)', () => {
    const rawStale = fs.readFileSync(path.join(FIXTURES_DIR, 'stale-snapshot.json'), 'utf-8');
    const staleSnapshot = JSON.parse(rawStale) as EolSnapshot;

    const result = checkSnapshotStaleness(staleSnapshot, clockNow, 30);
    expect(result.isStale).toBe(true);
    expect(result.ageDays).toBeGreaterThan(60);
    expect(result.warning).toBeDefined();
    expect(result.warning).toContain('Snapshot is 66 days old (threshold: 30 days)');
  });

  it('does not warn when snapshot is fresh (< 30 days)', () => {
    const rawFresh = fs.readFileSync(path.join(FIXTURES_DIR, 'fresh-snapshot.json'), 'utf-8');
    const freshSnapshot = JSON.parse(rawFresh) as EolSnapshot;

    const result = checkSnapshotStaleness(freshSnapshot, clockNow, 30);
    expect(result.isStale).toBe(false);
    expect(result.ageDays).toBeLessThanOrEqual(30);
    expect(result.warning).toBeUndefined();
  });

  it('handles custom threshold', () => {
    const rawFresh = fs.readFileSync(path.join(FIXTURES_DIR, 'fresh-snapshot.json'), 'utf-8');
    const freshSnapshot = JSON.parse(rawFresh) as EolSnapshot;

    // Fresh snapshot is ~5.5 days old; with maxAgeDays = 3, it should warn
    const result = checkSnapshotStaleness(freshSnapshot, clockNow, 3);
    expect(result.isStale).toBe(true);
    expect(result.warning).toContain('threshold: 3 days');
  });

  it('computes staleness deterministically with string or Date clock', () => {
    const rawStale = fs.readFileSync(path.join(FIXTURES_DIR, 'stale-snapshot.json'), 'utf-8');
    const staleSnapshot = JSON.parse(rawStale) as EolSnapshot;

    const resString = checkSnapshotStaleness(staleSnapshot, clockNow);
    const resDate = checkSnapshotStaleness(staleSnapshot, new Date(clockNow));

    expect(resString.ageDays).toBe(resDate.ageDays);
    expect(resString.isStale).toBe(resDate.isStale);
  });
});
