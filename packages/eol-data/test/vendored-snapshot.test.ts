import { describe, it, expect } from 'vitest';
import { loadDefaultSnapshot, checkDefaultSnapshotStaleness } from '../src/index.js';

describe('Vendored Snapshot Integrity', () => {
  it('loads vendored snapshot without network', () => {
    const snapshot = loadDefaultSnapshot();
    expect(snapshot.version).toBe('1.0.0');
    expect(snapshot.generatedAt).toBeDefined();
    expect(Object.keys(snapshot.runtimes).length).toBeGreaterThan(0);
    expect(Object.keys(snapshot.operatingSystems).length).toBeGreaterThan(0);
    expect(snapshot.githubActions.length).toBeGreaterThan(0);
  });

  it('checks staleness against injected clock on default snapshot', () => {
    // Injected time within 10 days of generation
    const snapshot = loadDefaultSnapshot();
    const genDate = new Date(snapshot.generatedAt);
    const freshClock = new Date(genDate.getTime() + 5 * 24 * 3600 * 1000).toISOString();

    const freshRes = checkDefaultSnapshotStaleness(freshClock, 30);
    expect(freshRes.isStale).toBe(false);

    // Injected time 45 days after generation
    const staleClock = new Date(genDate.getTime() + 45 * 24 * 3600 * 1000).toISOString();
    const staleRes = checkDefaultSnapshotStaleness(staleClock, 30);
    expect(staleRes.isStale).toBe(true);
    expect(staleRes.warning).toContain('45 days old');
  });
});
