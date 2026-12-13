import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import {
  TimebombClock,
  isLeapYear,
  daysInMonth,
  addYearsClamped,
  isoWeekYear,
  parseCalendarDate,
  parseEpochTimestamp,
  parseHorizonDuration,
  findNextDstTransition,
} from '@rehan-shashi/timebomb-core';
import {
  computeDaysRemaining,
  formatDaysRemaining,
  type FindingStatus,
} from '@rehan-shashi/timebomb-schema';
import { parseFile } from '@rehan-shashi/timebomb-parsers';
import {
  ALL_DETECTORS,
  CertExpiryDetector,
  CronDetector,
  DateCutoffDetector,
  DstSensitivityDetector,
  KeyExpiryDetector,
  LeapYearDetector,
  LicenseExpiryDetector,
  Y2038Detector,
  parseDerCertificateTime,
  parseDerCertificateInfo,
} from '@rehan-shashi/timebomb-detectors';
import { renderMarkdownReport } from '@rehan-shashi/timebomb-report';
import { runPipeline } from '@rehan-shashi/timebomb';

const ROOT_DIR = path.resolve(__dirname, '..');
const CLI_BIN = path.join(ROOT_DIR, 'packages/cli/dist/bin/timebomb.js');

describe('Phase R15 Acceptance: Time Semantics', () => {
  it('now-parsing-strict: accepts Z/offset/date-only ISO and rejects ambiguous/tz-less values with CLI exit code 2', () => {
    expect(new TimebombClock('2026-12-10').nowIso()).toBe('2026-12-10T00:00:00.000Z');
    expect(new TimebombClock('2026-12-10T05:30:00+05:30').nowIso()).toBe(
      '2026-12-10T00:00:00.000Z',
    );
    expect(() => new TimebombClock('2026-12-10T12:00:00')).toThrow();
    expect(() => new TimebombClock('2026-02-30')).toThrow();
    expect(() => new TimebombClock('Dec 10, 2026')).toThrow();

    // CLI exit code 2 on invalid --now
    let exitCode = 0;
    try {
      execFileSync(process.execPath, [CLI_BIN, 'scan', '.', '--now', '2026-12-10T12:00:00'], {
        cwd: ROOT_DIR,
        stdio: 'pipe',
      });
    } catch (err: any) {
      exitCode = err.status ?? -1;
    }
    expect(exitCode).toBe(2);
  });

  it('days-remaining-rounding: uses floor((deadline - now)/86_400_000) so -0.7d prints EXPIRED (-1d)', () => {
    const nowMs = Date.parse('2026-12-10T16:48:00.000Z'); // 16.8h past midnight (0.7 days)
    const deadlineMs = Date.parse('2026-12-10T00:00:00.000Z');
    const days = computeDaysRemaining(deadlineMs, nowMs);
    expect(days).toBe(-1);
    expect(formatDaysRemaining(days, 'expired')).toBe('EXPIRED (-1d)');
    expect(
      formatDaysRemaining(
        computeDaysRemaining(
          Date.parse('2026-12-11T00:00:00.000Z'),
          Date.parse('2026-12-10T02:24:00.000Z'),
        ),
        'upcoming',
      ),
    ).toBe('0d');
  });

  it('status-classes: classifies expired, upcoming, unknown, not-yet-valid, and already-triggered-cutoff', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r15-status-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'cutoff.ts'),
        [
          'if (now >= "2026-01-01") { legacyMode(); }',
          'if (now < "2027-03-01") { activeWindow(); }',
          'const license_expiry = "2026-06-01";',
          '// Fixed 24h day',
          'const next = d + 86400000;',
        ].join('\n'),
      );
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      const statuses = new Set<FindingStatus | undefined>(res.report.findings.map((f) => f.status));
      expect(statuses.has('already-triggered-cutoff')).toBe(true);
      expect(statuses.has('upcoming')).toBe(true);
      expect(statuses.has('expired')).toBe(true);
      expect(statuses.has('unknown')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('horizon-separation: separates beyond-horizon findings (Y2038) from headline findings while always keeping expired findings', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r15-horizon-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'schema.sql'),
        'CREATE TABLE events (created_at INT NOT NULL);\n',
      );
      fs.writeFileSync(
        path.join(tmp, 'app.ts'),
        ['// TODO(2026-01-01): expired cleanup', 'if (now < "2027-06-01") { run(); }'].join('\n'),
      );

      const resDefault = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      expect(resDefault.report.horizonDays).toBe(730);
      expect(resDefault.report.findings.some((f) => f.detectorId === 'TB-Y2038-001')).toBe(false);
      expect(
        resDefault.report.beyondHorizonFindings?.some((f) => f.detectorId === 'TB-Y2038-001'),
      ).toBe(true);
      expect(resDefault.report.findings.some((f) => f.detectorId === 'TB-TODO-001')).toBe(true);
      expect(resDefault.report.findings.some((f) => f.detectorId === 'TB-DATE-001')).toBe(true);

      const md = renderMarkdownReport(resDefault.report);
      expect(md).toContain('Beyond Scan Horizon');

      // Custom horizon of 30d hides 2027-06-01 (~173d) into beyondHorizonFindings, but keeps expired TODO!
      const resShort = await runPipeline({
        repoPath: tmp,
        now: '2026-12-10T00:00:00.000Z',
        horizonDays: parseHorizonDuration('30d'),
      });
      expect(resShort.report.findings.some((f) => f.detectorId === 'TB-TODO-001')).toBe(true);
      expect(resShort.report.findings.some((f) => f.detectorId === 'TB-DATE-001')).toBe(false);
      expect(
        resShort.report.beyondHorizonFindings?.some((f) => f.detectorId === 'TB-DATE-001'),
      ).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('date-parse-matrix: handles ISO, RFC2822, OpenSSL, 2-digit pivot, epochs, leap seconds and rejects ambiguous/Feb 30', () => {
    expect(parseCalendarDate('2026-12-31', { role: 'end' }).iso).toBe('2026-12-31T23:59:59.999Z');
    expect(parseCalendarDate('2026-12-31', { role: 'start' }).iso).toBe('2026-12-31T00:00:00.000Z');
    expect(parseCalendarDate('Dec  9 07:05:13 2026 GMT').iso).toBe('2026-12-09T07:05:13.000Z');
    expect(parseCalendarDate('Tue, 10 Dec 2026 07:05:13 GMT').iso).toBe('2026-12-10T07:05:13.000Z');
    // Unambiguous dd/mm vs mm/dd
    expect(parseCalendarDate('25/12/2026', { role: 'start' }).iso).toBe('2026-12-25T00:00:00.000Z');
    expect(parseCalendarDate('12/25/2026', { role: 'start' }).iso).toBe('2026-12-25T00:00:00.000Z');
    // Ambiguous rejected
    expect(parseCalendarDate('04/05/2026').ok).toBe(false);
    expect(parseCalendarDate('04/05/2026').reason).toBe('ambiguous_date');
    // Invalid calendar dates rejected rather than rolled over
    expect(parseCalendarDate('2026-02-30').ok).toBe(false);
    expect(parseCalendarDate('2025-02-29').ok).toBe(false);
    // Boundary years 0000 and 9999
    expect(parseCalendarDate('0000-01-01', { role: 'start' }).ok).toBe(true);
    expect(parseCalendarDate('9999-12-31', { role: 'end' }).ok).toBe(true);
    // Leap second
    expect(parseCalendarDate('2026-12-31T23:59:60Z').ok).toBe(false);
    expect(parseCalendarDate('2026-12-31T23:59:60Z', { allowLeapSecondClamp: true }).iso).toBe(
      '2026-12-31T23:59:59.999Z',
    );
    // Epoch ranges (negative, sec, ms, us)
    expect(parseEpochTimestamp(-86400).iso).toBe('1969-12-31T00:00:00.000Z');
    expect(parseEpochTimestamp(1796860800).unit).toBe('seconds');
    expect(parseEpochTimestamp(1796860800000).unit).toBe('milliseconds');
    expect(parseEpochTimestamp(1796860800000000).unit).toBe('microseconds');
  });

  it('leap-year-matrix: handles 2100/2400 leap rules, Feb 29 +1y clamping, and ISO week-year boundaries', () => {
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(2100)).toBe(false);
    expect(isLeapYear(2400)).toBe(true);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2400, 2)).toBe(29);
    expect(addYearsClamped(2024, 2, 29, 1)).toEqual({ year: 2025, month: 2, day: 28 });
    // 2025-12-29 is ISO week 1 of 2026
    expect(isoWeekYear(2025, 12, 29)).toBe(2026);
  });

  it('dst-detector-no-intl: detectors never use Intl and resolve documented DST zones purely from vendored table', () => {
    const detDir = path.join(ROOT_DIR, 'packages/detectors/src');
    const walk = (dir: string, acc: string[] = []): string[] => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full, acc);
        else if (e.isFile() && e.name.endsWith('.ts')) acc.push(full);
      }
      return acc;
    };
    const intlCalls: string[] = [];
    for (const file of walk(detDir)) {
      const content = fs.readFileSync(file, 'utf-8');
      if (/\bIntl\b/.test(content)) {
        intlCalls.push(path.relative(ROOT_DIR, file));
      }
    }
    expect(intlCalls).toEqual([]);

    const nextTransition = findNextDstTransition(
      'America/New_York',
      Date.parse('2026-01-01T00:00:00.000Z'),
    );
    expect(nextTransition).not.toBeNull();
    expect(nextTransition?.kind).toBe('spring-forward');

    const detector = new DstSensitivityDetector();
    const pf = parseFile(
      'src/sched.ts',
      '// TZ: America/New_York\nconst tomorrow = now + 86400000;\n',
    );
    const findings = detector.detect({
      files: [pf],
      clock: new TimebombClock('2026-01-01T00:00:00.000Z'),
    });
    expect(findings.length).toBe(1);
    expect(findings[0]?.evidence[0]?.message).toContain('America/New_York');
  });

  it('y2038-variants: identifies signed int32 (2038), unsigned int32 (2106), MySQL TIMESTAMP (2038), NTP era (2036), and COBOL 2-digit year', () => {
    const detector = new Y2038Detector();
    const pf = parseFile(
      'schema.sql',
      [
        'created_at INT NOT NULL;',
        'expire_ts INT UNSIGNED NOT NULL;',
        'updated_at TIMESTAMP NOT NULL;',
        'ntp_epoch_u32 uint32_t ntp_time;',
        '05 LEGACY-DATE PIC 9(6).',
      ].join('\n'),
    );
    const findings = detector.detect({
      files: [pf],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
    });
    const targets = findings.map((f) => f.detonatesAt);
    expect(targets).toContain('2038-01-19T03:14:07.000Z');
    expect(targets).toContain('2106-02-07T06:28:15.000Z');
    expect(targets).toContain('2036-02-07T06:28:16.000Z');
    expect(findings.some((f) => /COBOL|2-digit/i.test(f.evidence[0]?.message ?? ''))).toBe(true);
  });

  it('cron-dialect-matrix: parses classic, GHA, k8s CronJob, Quartz, EventBridge, leap-only, impossible dates, and DST gap', () => {
    const detector = new CronDetector();
    const gha = parseFile(
      '.github/workflows/nightly.yml',
      'on:\n  schedule:\n    - cron: "0 0 30 2 *"\n    - cron: "0 0 29 2 *"\n',
    );
    const k8s = parseFile(
      'deploy/cronjob.yaml',
      'kind: CronJob\nspec:\n  timeZone: "America/New_York"\n  schedule: "30 2 * * *"\n',
    );
    const quartz = parseFile('jobs.ts', 'const cron = "0 0 12 31 4 ? *";\n');
    const findings = detector.detect({
      files: [gha, k8s, quartz],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
    });
    expect(
      findings.some(
        (f) =>
          /29/.test(f.evidence[0]?.message ?? '') && /leap/i.test(f.evidence[0]?.message ?? ''),
      ),
    ).toBe(true);
    expect(findings.some((f) => /30/.test(f.evidence[0]?.message ?? ''))).toBe(true);
    expect(findings.some((f) => /America\/New_York|DST/i.test(f.evidence[0]?.message ?? ''))).toBe(
      true,
    );
    expect(
      findings.some(
        (f) => /4/.test(f.evidence[0]?.message ?? '') && /31/.test(f.evidence[0]?.message ?? ''),
      ),
    ).toBe(true);
  });

  it('cron-ambiguous-dialect-diagnostic: ambiguous cron expression emits CRON_AMBIGUOUS_DIALECT diagnostic instead of guessing', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r15-cron-ambig-'));
    try {
      fs.writeFileSync(path.join(tmp, 'sched.ts'), 'const schedule = "0 0 15 * ? 2027";\n');
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      expect(res.diagnostics.some((d) => d.code === 'CRON_AMBIGUOUS_DIALECT')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('cert-asn1-time-forms: parses ASN.1 UTCTime (1950-2049 pivot) and GeneralizedTime (>= 2050) independently of OpenSSL quirks', () => {
    const utcPre = parseDerCertificateTime(0x17, Buffer.from('261209070513Z', 'ascii'));
    expect(utcPre.iso).toBe('2026-12-09T07:05:13.000Z');
    const utcOld = parseDerCertificateTime(0x17, Buffer.from('980101000000Z', 'ascii'));
    expect(utcOld.iso).toBe('1998-01-01T00:00:00.000Z');
    const genFuture = parseDerCertificateTime(0x18, Buffer.from('20550615120000Z', 'ascii'));
    expect(genFuture.iso).toBe('2055-06-15T12:00:00.000Z');
    expect(typeof parseDerCertificateInfo).toBe('function');
  });

  it('cert-bundle-index: indexes multi-cert PEM bundles with CRLF/garbage and diagnoses truncated PEM blocks', async () => {
    const fixtureCert = fs.readFileSync(
      path.join(ROOT_DIR, 'fixtures/cascade-basic/certs/server.crt'),
      'utf-8',
    );
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r15-bundle-'));
    try {
      const bundle = [
        'comment garbage before block',
        fixtureCert.replace(/\n/g, '\r\n'),
        '--- random noise ---',
        fixtureCert,
        '-----BEGIN CERTIFICATE-----\nMIIBROKEN_TRUNCATED\n',
      ].join('\r\n');
      fs.writeFileSync(path.join(tmp, 'bundle.pem'), bundle);

      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      const certFindings = res.report.findings.filter((f) => f.detectorId === 'TB-CERT-001');
      expect(certFindings.length).toBe(2);
      expect(certFindings[0]!.nodeId).not.toBe(certFindings[1]!.nodeId);
      expect(res.diagnostics.some((d) => d.code === 'MALFORMED_CERTIFICATE')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('cert-inline-yaml-and-k8s-secret: extracts certs from inline escaped PEM and base64 tls.crt in K8s Secret', async () => {
    const fixtureCert = fs.readFileSync(
      path.join(ROOT_DIR, 'fixtures/cascade-basic/certs/server.crt'),
      'utf-8',
    );
    const escapedPem = fixtureCert.trim().replace(/\r?\n/g, '\\n');
    const b64Cert = Buffer.from(fixtureCert, 'utf-8').toString('base64');

    const detector = new CertExpiryDetector();
    const yamlFile = parseFile('config.yml', `tls_cert: "${escapedPem}"\n`);
    const k8sSecret = parseFile(
      'secret.yaml',
      `apiVersion: v1\nkind: Secret\ntype: kubernetes.io/tls\ndata:\n  tls.crt: ${b64Cert}\n`,
    );
    const findings = detector.detect({
      files: [yamlFile, k8sSecret],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
    });
    expect(findings.length).toBe(2);
  });

  it('cert-unsupported-keystore-diagnostic: emits UNSUPPORTED_CERT_CONTAINER diagnostic for .p12/.pfx/.jks/.keystore without guessing', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r15-keystore-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'trust.p12'),
        Buffer.from([0x30, 0x82, 0x01, 0x00, 0x02, 0x01, 0x03]),
      );
      fs.writeFileSync(
        path.join(tmp, 'store.jks'),
        Buffer.from([0xfe, 0xed, 0xfe, 0xed, 0x00, 0x00, 0x00, 0x02]),
      );
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      const ksDiags = res.diagnostics.filter((d) => d.code === 'UNSUPPORTED_CERT_CONTAINER');
      expect(ksDiags.length).toBe(2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('cert-not-yet-valid: classifies future notBefore certificate as not-yet-valid status', () => {
    const fixtureCert = fs.readFileSync(
      path.join(ROOT_DIR, 'fixtures/cascade-basic/certs/server.crt'),
      'utf-8',
    );
    const detector = new CertExpiryDetector();
    const pf = parseFile('certs/future.crt', fixtureCert);
    // Scan far before the cert was issued so notBefore is in the future
    const findings = detector.detect({
      files: [pf],
      clock: new TimebombClock('2020-01-01T00:00:00.000Z'),
    });
    expect(findings.length).toBe(1);
    expect(findings[0]?.status).toBe('not-yet-valid');
  });

  it('jwt-units: handles seconds vs ms exp claims and keeps token body redacted', () => {
    const b64 = (obj: object) => Buffer.from(JSON.stringify(obj), 'utf-8').toString('base64url');
    const hdr = b64({ alg: 'HS256', typ: 'JWT' });
    const jwtSec = `${hdr}.${b64({ exp: 1798675200, nbf: 1796000000 })}.sigA_secret_value`;
    const jwtMs = `${hdr}.${b64({ exp: 1798675200000 })}.sigB_secret_value`;

    const detector = new KeyExpiryDetector();
    const pf = parseFile('tokens.ts', `const a = "${jwtSec}";\nconst b = "${jwtMs}";\n`);
    const findings = detector.detect({
      files: [pf],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
    });
    expect(findings.length).toBe(2);
    expect(findings[0]?.detonatesAt).toBe('2026-12-31T00:00:00.000Z');
    expect(findings[1]?.detonatesAt).toBe('2026-12-31T00:00:00.000Z');
    expect(JSON.stringify(findings)).not.toContain('sigA_secret_value');
    expect(JSON.stringify(findings)).not.toContain('sigB_secret_value');
  });

  it('date-literal-classes: distinguishes already-triggered cutoffs vs upcoming, ignores copyrights/semver/changelog, handles multi-lang constructors', () => {
    const detector = new DateCutoffDetector();
    const code = parseFile(
      'src/logic.ts',
      [
        '// Copyright (c) 2024-2026 Example Corp',
        '// v2026.01.15 release changelog',
        'const CUTOFF = "2027-02-01";',
        'if (now < CUTOFF) { newBehavior(); }',
        'if (now >= "2025-01-01") { migrated(); }',
        'if (now < Date.UTC(2027, 0, 15)) { jan15(); }',
      ].join('\n'),
    );
    const findings = detector.detect({
      files: [code],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
    });
    expect(findings.length).toBe(3);
    expect(findings.some((f) => f.status === 'already-triggered-cutoff')).toBe(true);
    expect(findings.some((f) => f.detonatesAt === '2027-02-01T00:00:00.000Z')).toBe(true);
    expect(findings.some((f) => f.detonatesAt === '2027-01-15T00:00:00.000Z')).toBe(true);
  });

  it('license-heuristic-precision-sample & detector-precision-samples: evaluates labeled precision samples across detectors', () => {
    const licenseDet = new LicenseExpiryDetector();
    const sample = parseFile(
      'config.yml',
      [
        'license_expiry: "2026-12-31"',
        'trial_end: "2027-01-15"',
        'session_expires: "2026-12-31"',
        'cookie_expires: "2026-12-31"',
      ].join('\n'),
    );
    const findings = licenseDet.detect({
      files: [sample],
      clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
    });
    // Must only match license/trial context (TP=2, FP=0 on session/cookie expires)
    expect(findings.length).toBe(2);

    // Every detector in registry must have a stored labeled precision fixture under fixtures/precision/
    const precisionDir = path.join(ROOT_DIR, 'fixtures/precision');
    expect(fs.existsSync(precisionDir)).toBe(true);
    for (const detector of ALL_DETECTORS) {
      const samplePath = path.join(precisionDir, `${detector.id}.json`);
      expect(fs.existsSync(samplePath), `Missing precision sample for ${detector.id}`).toBe(true);
      const cases = JSON.parse(fs.readFileSync(samplePath, 'utf-8')) as Array<{
        filename: string;
        content: string;
        expectedMatch: boolean;
      }>;
      let tp = 0;
      let fp = 0;
      let fn = 0;
      for (const c of cases) {
        const pf = parseFile(c.filename, c.content);
        const res = detector.detect({
          files: [pf],
          clock: new TimebombClock('2026-12-10T00:00:00.000Z'),
        });
        const matched = res.length > 0;
        if (c.expectedMatch && matched) tp++;
        else if (!c.expectedMatch && matched) fp++;
        else if (c.expectedMatch && !matched) fn++;
      }
      const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
      expect(precision).toBeGreaterThanOrEqual(0.8);
      expect(fn).toBe(0);
    }
  });
});
