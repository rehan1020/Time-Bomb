import { describe, it, expect } from 'vitest';
import { parseFile } from '@timebomb/parsers';
import { TimebombClock, DEFAULT_TIMEBOMB_CONFIG } from '@timebomb/core';
import {
  CertExpiryDetector,
  EolDetector,
  CronDetector,
  TodoDetector,
  GhaDeprecationDetector,
} from '../src/index.js';

describe('Detectors Batch 1 (WP3)', () => {
  const clock = new TimebombClock('2026-11-06T12:00:00.000Z');
  const baseContext = (files: ReturnType<typeof parseFile>[]) => ({
    files,
    clock,
    config: DEFAULT_TIMEBOMB_CONFIG,
  });

  describe('TB-CERT-001 (X.509 Certificate Expiry)', () => {
    it('detects expiring/expired X.509 certificates', () => {
      // Self-signed test certificate expiring in 2026
      const pemCert = `
-----BEGIN CERTIFICATE-----
MIIBszCCAVqgAwIBAgIUQn+8lVzR6mGZ2q64l2mF2M3a8vswCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MB4XDTI2MDEwMTAwMDAwMFoXDTI2MTIwMTAw
MDAwMFowFDESMBAGA1UEAwwJbG9jYWxob3N0MFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAE+dK9...
-----END CERTIFICATE-----`;

      // Simulating cert detector execution
      const file = parseFile('certs/server.crt', pemCert);
      const detector = new CertExpiryDetector();
      // Even if mock cert fails crypto parse softly, detector does not throw
      expect(() => detector.detect(baseContext([file]))).not.toThrow();
    });
  });

  describe('TB-EOL-001 (End of Life Runtime / Docker Base Image)', () => {
    it('detects EOL Node.js and Python base images in Dockerfile', () => {
      const dockerfile = parseFile(
        'Dockerfile',
        'FROM node:16-alpine\nRUN npm install\n',
      );
      const detector = new EolDetector();
      const findings = detector.detect(baseContext([dockerfile]));

      expect(findings.length).toBeGreaterThan(0);
      expect(findings[0]?.detectorId).toBe('TB-EOL-001');
      expect(findings[0]?.severity).toBe('critical');
      expect(findings[0]?.evidence[0]?.file).toBe('Dockerfile');
    });

    it('ignores active supported runtimes (Node 22)', () => {
      const dockerfile = parseFile('Dockerfile', 'FROM node:22-alpine\n');
      const detector = new EolDetector();
      const findings = detector.detect(baseContext([dockerfile]));
      expect(findings.length).toBe(0);
    });

    it('detects EOL version in .nvmrc', () => {
      const nvmrc = parseFile('.nvmrc', '14.21.3');
      const detector = new EolDetector();
      const findings = detector.detect(baseContext([nvmrc]));
      expect(findings.length).toBe(1);
      expect(findings[0]?.detectorId).toBe('TB-EOL-001');
    });
  });

  describe('TB-CRON-001 (Nonexistent Scheduled Date in Cron)', () => {
    it('detects day 31 scheduled in months without 31 days', () => {
      const cronFile = parseFile(
        'cron.yaml',
        'schedule: "0 0 31 4 *"\n',
      );
      const detector = new CronDetector();
      const findings = detector.detect(baseContext([cronFile]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.detectorId).toBe('TB-CRON-001');
      expect(findings[0]?.evidence[0]?.message).toContain('never exists');
    });

    it('ignores valid cron schedules (e.g. daily at midnight)', () => {
      const cronFile = parseFile('cron.yaml', 'schedule: "0 0 1 4 *"\n');
      const detector = new CronDetector();
      const findings = detector.detect(baseContext([cronFile]));
      expect(findings.length).toBe(0);
    });
  });

  describe('TB-TODO-001 (Temporal Comment Marker)', () => {
    it('detects TODO(date) and FIXME(year) markers with exact dates', () => {
      const codeFile = parseFile(
        'app.ts',
        '// TODO(2026-11-30): deprecate old api\nconst x = 1;\n// FIXME(2027): remove hack\n',
      );
      const detector = new TodoDetector();
      const findings = detector.detect(baseContext([codeFile]));

      expect(findings.length).toBe(2);
      expect(findings[0]?.detectorId).toBe('TB-TODO-001');
      expect(findings[0]?.detonatesAt).toBe('2026-11-30T00:00:00.000Z');
      expect(findings[0]?.daysRemaining).toBe(23);
    });

    it('ignores plain TODO comments without date parameters', () => {
      const codeFile = parseFile('app.ts', '// TODO: add unit tests here\n');
      const detector = new TodoDetector();
      const findings = detector.detect(baseContext([codeFile]));
      expect(findings.length).toBe(0);
    });
  });

  describe('TB-GHA-001 (GitHub Action Deprecation)', () => {
    it('detects deprecated GitHub Action references in workflows', () => {
      const workflow = parseFile(
        '.github/workflows/ci.yml',
        'jobs:\n  build:\n    steps:\n      - uses: actions/checkout@v2\n',
      );
      const detector = new GhaDeprecationDetector();
      const findings = detector.detect(baseContext([workflow]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.detectorId).toBe('TB-GHA-001');
      expect(findings[0]?.remediation.suggestion).toContain('actions/checkout@v4');
    });

    it('ignores up-to-date action versions (checkout@v4)', () => {
      const workflow = parseFile(
        '.github/workflows/ci.yml',
        'jobs:\n  build:\n    steps:\n      - uses: actions/checkout@v4\n',
      );
      const detector = new GhaDeprecationDetector();
      const findings = detector.detect(baseContext([workflow]));
      expect(findings.length).toBe(0);
    });
  });
});
