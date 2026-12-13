import { describe, it, expect } from 'vitest';
import { parseFile } from '@rehan-shashi/timebomb-parsers';
import { TimebombClock, DEFAULT_TIMEBOMB_CONFIG } from '@rehan-shashi/timebomb-core';
import {
  DateCutoffDetector,
  Y2038Detector,
  DstSensitivityDetector,
  LeapYearDetector,
  KeyExpiryDetector,
  LicenseExpiryDetector,
  runAllDetectors,
} from '../src/index.js';

describe('Detectors Batch 2 (WP4) & Registry', () => {
  const clock = new TimebombClock('2026-11-06T12:00:00.000Z');
  const baseContext = (files: ReturnType<typeof parseFile>[]) => ({
    files,
    clock,
    config: DEFAULT_TIMEBOMB_CONFIG,
  });

  describe('TB-DATE-001 (Hardcoded Date Cutoff)', () => {
    it('detects conditional date boundary comparisons', () => {
      const code = parseFile(
        'auth.ts',
        'if (new Date() < new Date("2026-12-31")) { return true; }\n',
      );
      const detector = new DateCutoffDetector();
      const findings = detector.detect(baseContext([code]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.detectorId).toBe('TB-DATE-001');
      expect(findings[0]?.confidence).toBe('heuristic');
      expect(findings[0]?.detonatesAt).toBe('2026-12-31T00:00:00.000Z');
    });
  });

  describe('TB-Y2038-001 (Year 2038 32-bit Epoch Overflow)', () => {
    it('detects 32-bit SQL integer timestamp columns', () => {
      const sql = parseFile(
        'schema.sql',
        'CREATE TABLE sessions (\n  id VARCHAR(64),\n  expires_at INT\n);\n',
      );
      const detector = new Y2038Detector();
      const findings = detector.detect(baseContext([sql]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.detectorId).toBe('TB-Y2038-001');
      expect(findings[0]?.detonatesAt).toBe('2038-01-19T03:14:07.000Z');
    });
  });

  describe('TB-DST-001 (DST Sensitivity)', () => {
    it('detects fixed 24h millisecond arithmetic on dates', () => {
      const code = parseFile('date-util.ts', 'const tomorrow = new Date(timestamp + 86400000);\n');
      const detector = new DstSensitivityDetector();
      const findings = detector.detect(baseContext([code]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.detectorId).toBe('TB-DST-001');
    });
  });

  describe('TB-LEAP-001 (Leap Year Sensitivity)', () => {
    it('detects 365-day year constant arithmetic', () => {
      const code = parseFile('calc.ts', 'const secondsInYear = 365 * 86400;\n');
      const detector = new LeapYearDetector();
      const findings = detector.detect(baseContext([code]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.detectorId).toBe('TB-LEAP-001');
    });
  });

  describe('TB-KEY-001 (Token / Key Expiry Claim)', () => {
    it('detects embedded JWT with exp claim', () => {
      // JWT header: {"alg":"none","typ":"JWT"} -> eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0
      // JWT payload: {"sub":"test-user","exp":1798761600} (exp in 2027) -> eyJzdWIiOiJ0ZXN0LXVzZXIiLCJleHAiOjE3OTg3NjE2MDB9
      const token =
        'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiJ0ZXN0LXVzZXIiLCJleHAiOjE3OTg3NjE2MDB9.sig';
      const file = parseFile('config.json', `{"authToken": "${token}"}`);

      const detector = new KeyExpiryDetector();
      const findings = detector.detect(baseContext([file]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.detectorId).toBe('TB-KEY-001');
      expect(findings[0]?.detonatesAt).toBe('2027-01-01T00:00:00.000Z');
    });
  });

  describe('TB-LICENSE-001 (License Expiry in Config)', () => {
    it('detects license expiry markers in configs', () => {
      const config = parseFile('license.yaml', 'license_expiry: "2026-12-15"\n');
      const detector = new LicenseExpiryDetector();
      const findings = detector.detect(baseContext([config]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.detectorId).toBe('TB-LICENSE-001');
      // R15: date-only expiry ("expires on that date") resolves to inclusive end-of-day UTC
      expect(findings[0]?.detonatesAt).toBe('2026-12-15T23:59:59.999Z');
    });
  });

  describe('Detector Registry & minConfidence Filtering', () => {
    it('filters out heuristic findings when minConfidence is exact', () => {
      const code = parseFile('app.ts', 'if (new Date() < new Date("2026-12-31")) { return; }\n');
      const pkgJson = parseFile('package.json', JSON.stringify({ engines: { node: '14.0.0' } }));

      const ctxExact = {
        files: [code, pkgJson],
        clock,
        config: {
          ...DEFAULT_TIMEBOMB_CONFIG,
          detectors: {
            ...DEFAULT_TIMEBOMB_CONFIG.detectors,
            minConfidence: 'exact' as const,
          },
        },
      };

      const findings = runAllDetectors(ctxExact);
      // Only TB-EOL-001 (exact) should remain, TB-DATE-001 (heuristic) filtered out
      expect(findings.every((f) => f.confidence === 'exact')).toBe(true);
      expect(findings.some((f) => f.detectorId === 'TB-EOL-001')).toBe(true);
      expect(findings.some((f) => f.detectorId === 'TB-DATE-001')).toBe(false);
    });

    it('returns findings deterministically sorted by ID', () => {
      const code = parseFile(
        'app.ts',
        '// TODO(2026-12-01): task a\n// TODO(2026-12-02): task b\n',
      );
      const findings = runAllDetectors(baseContext([code]));
      const ids = findings.map((f) => f.id);
      expect(ids).toEqual([...ids].sort());
    });
  });
});
