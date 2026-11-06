import { describe, it, expect } from 'vitest';
import { lookupRuntimeEol, lookupActionDeprecation, loadDefaultSnapshot } from '../src/index.js';
import fs from 'node:fs';
import path from 'node:path';

const FIXTURES_DIR = path.resolve(__dirname, '../../../fixtures/wp5-eol');

describe('EOL Query & Lookup API', () => {
  const clockNow = '2026-11-06T12:00:00.000Z';
  const staleSnapshot = JSON.parse(
    fs.readFileSync(path.join(FIXTURES_DIR, 'stale-snapshot.json'), 'utf-8'),
  );

  it('matches runtime cycle from semver string and computes daysRemaining', () => {
    const result = lookupRuntimeEol('nodejs', '18.19.0', clockNow, staleSnapshot);
    expect(result).not.toBeNull();
    expect(result?.cycle).toBe('18');
    expect(result?.eolDate).toBe('2025-04-30');
    expect(result?.isEol).toBe(true);
    expect(result?.daysRemaining).toBeLessThan(0);
  });

  it('recognizes active runtimes that have not reached EOL', () => {
    const result = lookupRuntimeEol('nodejs', '22.0.0', clockNow, staleSnapshot);
    expect(result).not.toBeNull();
    expect(result?.cycle).toBe('22');
    expect(result?.eolDate).toBe('2027-04-30');
    expect(result?.isEol).toBe(false);
    expect(result?.daysRemaining).toBeGreaterThan(0);
  });

  it('matches python versions correctly', () => {
    const pyEol = lookupRuntimeEol('python', '3.8.10', clockNow, staleSnapshot);
    expect(pyEol?.cycle).toBe('3.8');
    expect(pyEol?.isEol).toBe(true);

    const pyActive = lookupRuntimeEol('python', '3.12', clockNow, staleSnapshot);
    expect(pyActive?.cycle).toBe('3.12');
    expect(pyActive?.isEol).toBe(false);
  });

  it('matches container OS base images', () => {
    const alpine = lookupRuntimeEol('alpine', '3.17', clockNow, staleSnapshot);
    expect(alpine?.cycle).toBe('3.17');
    expect(alpine?.eolDate).toBe('2024-11-01');
    expect(alpine?.isEol).toBe(true);
  });

  it('returns null for unknown product or version', () => {
    expect(lookupRuntimeEol('unknown-lang', '1.0', clockNow, staleSnapshot)).toBeNull();
    expect(lookupRuntimeEol('nodejs', '99.0', clockNow, staleSnapshot)).toBeNull();
  });

  it('detects deprecated GitHub Action refs', () => {
    const dep = lookupActionDeprecation('actions/checkout@v2', clockNow, staleSnapshot);
    expect(dep).not.toBeNull();
    expect(dep?.isDeprecated).toBe(true);
    expect(dep?.action).toBe('actions/checkout');
    expect(dep?.version).toBe('v2');
    expect(dep?.replacement).toBe('actions/checkout@v4');

    const clean = lookupActionDeprecation('actions/checkout@v4', clockNow, staleSnapshot);
    expect(clean).toBeNull();
  });

  it('uses default vendored snapshot when not explicitly passed', () => {
    const defSnapshot = loadDefaultSnapshot();
    expect(defSnapshot).toBeDefined();
    expect(defSnapshot.runtimes.nodejs.length).toBeGreaterThan(0);

    const node18 = lookupRuntimeEol('nodejs', '18.0.0', clockNow);
    expect(node18?.cycle).toBe('18');
  });
});
