import { sanitizeForTerminal } from '@rehan-shashi/timebomb-redact';

export interface RuleDoc {
  id: string;
  title: string;
  confidenceTier: 'exact' | 'heuristic';
  signal: string;
  limitations: string;
  falsePositivePatterns: string[];
  remediation: string;
}

export const RULE_DOCS: Record<string, RuleDoc> = {
  'TB-CERT-001': {
    id: 'TB-CERT-001',
    title: 'X.509 Certificate & Keystore Expiry',
    confidenceTier: 'exact',
    signal:
      'Parses PEM/DER X.509 certificates and keystore entries using deterministic ASN.1/UTC time decoding.',
    limitations:
      'Static analysis checks committed certificates and keystores; dynamically provisioned runtime certs (ACME/Vault) are not evaluated.',
    falsePositivePatterns: [
      'Self-signed localhost/fixture certificates inside test directories without test path ignore rules.',
    ],
    remediation:
      'Rotate the expiring certificate via your PKI/ACME pipeline and rebuild/redeploy referencing images or secrets.',
  },
  'TB-EOL-001': {
    id: 'TB-EOL-001',
    title: 'End-of-Life Base Images & Runtime Pins',
    confidenceTier: 'exact',
    signal:
      'Matches Dockerfile base images, package.json engines.node, and runtime pins (.tool-versions, runtime.txt, go.mod, etc.) against vendored endoflife.date snapshot.',
    limitations:
      'Distro-backported LTS vendor patches (e.g., RHEL/Debian security backports) may extend upstream vendor support beyond community EOL dates.',
    falsePositivePatterns: [
      'Vendor-maintained enterprise base tags when upstream cycle matches an EOL community release.',
    ],
    remediation:
      'Upgrade the base image tag or runtime constraint to a currently supported LTS release.',
  },
  'TB-CRON-001': {
    id: 'TB-CRON-001',
    title: 'Unsatisfiable / Leap-Day / Sunset Cron Expressions',
    confidenceTier: 'heuristic',
    signal:
      'Flags impossible cron calendar combinations (e.g., Feb 30/31), leap-year-only schedules (Feb 29), and sunset dates.',
    limitations:
      'Evaluated at syntax level without live host scheduler timezone or custom wrapper scripts.',
    falsePositivePatterns: ['Descriptive cron strings in documentation examples or comments.'],
    remediation:
      'Update the cron expression to valid calendar dates or document explicit timezone dialect.',
  },
  'TB-GHA-001': {
    id: 'TB-GHA-001',
    title: 'GitHub Actions Deprecated Runners & Unpinned Actions',
    confidenceTier: 'exact',
    signal:
      'Parses workflow YAML uses: and runs-on: against deprecated GitHub-hosted runner images and mutable major tags.',
    limitations: 'Self-hosted runner labels outside standard GitHub runner names are not tracked.',
    falsePositivePatterns: ['Reusable workflow examples inside docs directories.'],
    remediation:
      'Pin third-party actions to a full 40-char commit SHA and migrate deprecated runner labels to current LTS images.',
  },
  'TB-DATE-001': {
    id: 'TB-DATE-001',
    title: 'Hardcoded Cutoff / Expiration Dates in Source Code',
    confidenceTier: 'heuristic',
    signal:
      'Detects hardcoded ISO/calendar date literals near time comparisons or expiration guards.',
    limitations:
      'Attaches to enclosing module node; does not trace dynamic runtime date arithmetic beyond literal comparisons.',
    falsePositivePatterns: [
      'Schema example timestamps, changelog headers, and historical epoch constants.',
    ],
    remediation:
      'Replace hardcoded expiration cutoffs with configuration-driven feature flags or clean deprecation removal.',
  },
  'TB-DST-001': {
    id: 'TB-DST-001',
    title: 'Daylight Saving Time Assumption Hazards',
    confidenceTier: 'heuristic',
    signal:
      'Detects naive 86400s day math or local-hour assumptions paired with DST-observing zone strings.',
    limitations:
      'Pure UTC environments are safe even when naive 86400s intervals appear in stateless batch code.',
    falsePositivePatterns: [
      'Fixed millisecond timeout durations unrelated to wall-clock calendar days.',
    ],
    remediation:
      'Perform scheduling arithmetic in UTC instants or use calendar-aware duration helpers.',
  },
  'TB-Y2038-001': {
    id: 'TB-Y2038-001',
    title: 'Signed 32-Bit Epoch Overflow (Year 2038)',
    confidenceTier: 'heuristic',
    signal:
      'Detects INT32 / 32-bit epoch storage (MySQL TIMESTAMP, C int32_t time_t, bit-shifted unix timestamps) bounded by 2038-01-19.',
    limitations: 'Only detects static SQL/code type declarations and 32-bit bit-masks.',
    falsePositivePatterns: ['32-bit non-timestamp integer columns named timestamp_id or checksum.'],
    remediation:
      'Migrate storage columns and runtime types to 64-bit integers or DATETIME(6)/TIMESTAMPTZ.',
  },
  'TB-TODO-001': {
    id: 'TB-TODO-001',
    title: 'Dated TODO / FIXME Expiration Comments',
    confidenceTier: 'heuristic',
    signal:
      'Parses TODO(YYYY-MM-DD) / FIXME(YYYY-MM-DD) comments with explicit removal or deprecation dates.',
    limitations: 'Only comments matching explicit ISO/calendar date tags are tracked.',
    falsePositivePatterns: [
      'Detector documentation/self-test comments illustrating TODO(YYYY-MM-DD) syntax.',
    ],
    remediation: 'Complete or remove the overdue TODO task or update the tracking milestone.',
  },
  'TB-KEY-001': {
    id: 'TB-KEY-001',
    title: 'Expiring JWTs & Hardcoded Credential TTLs',
    confidenceTier: 'heuristic',
    signal:
      'Decodes non-sensitive JWT exp claims (redacting tokens) and explicit API key expiry metadata.',
    limitations:
      'Live secrets remain redacted in all outputs per SEC-1; rotated server-side tokens are indistinguishable statically.',
    falsePositivePatterns: ['Placeholder JWTs inside unit tests without test path ignores.'],
    remediation:
      'Remove hardcoded credentials from source control and adopt short-lived OIDC/IAM workload identities.',
  },
  'TB-LEAP-001': {
    id: 'TB-LEAP-001',
    title: 'Leap-Year Arithmetic Hazards',
    confidenceTier: 'heuristic',
    signal:
      'Detects naive 365-day year math or Feb-29 date construction that crashes in non-leap years.',
    limitations: 'Attaches at module granularity.',
    falsePositivePatterns: ['Approximate UI duration labels ("365 days retention").'],
    remediation: 'Use leap-aware calendar addition helpers that clamp Feb 29 safely.',
  },
  'TB-LICENSE-001': {
    id: 'TB-LICENSE-001',
    title: 'Hardcoded License Expiration Constants',
    confidenceTier: 'heuristic',
    signal: 'Detects LICENSE_EXPIRY / subscription cutoff constants in source and config.',
    limitations: 'Actual license keys are redacted; dynamic server validation is out of scope.',
    falsePositivePatterns: ['Documentation fixtures mentioning trial license dates.'],
    remediation: 'Renew or move license verification out of hardcoded constants.',
  },
  'TB-WAIVER-EXPIRED': {
    id: 'TB-WAIVER-EXPIRED',
    title: 'Expired Timebomb Suppression Waiver',
    confidenceTier: 'exact',
    signal:
      'Flags inline timebomb-ignore comments or .timebomb.yml waivers whose until=YYYY-MM-DD date has passed relative to --now.',
    limitations: 'Evaluated deterministically against UTC end-of-day of the configured until date.',
    falsePositivePatterns: [
      'None; expired waivers always reactivate their underlying finding cleanly.',
    ],
    remediation:
      'Resolve the reactivated finding or renew the waiver with updated owner and reason.',
  },
};

export function runExplainRule(ruleId: string): string {
  const key = ruleId.trim().toUpperCase();
  const doc = RULE_DOCS[key];
  if (!doc) {
    throw new Error(`TBE-2008: Unknown rule ID '${sanitizeForTerminal(ruleId)}'`);
  }

  const lines: string[] = [
    `Rule: ${doc.id} — ${doc.title}`,
    `Confidence Tier: ${doc.confidenceTier}`,
    ``,
    `Signal:`,
    `  ${doc.signal}`,
    ``,
    `Limitations:`,
    `  ${doc.limitations}`,
    ``,
    `Known False-Positive Patterns:`,
    ...doc.falsePositivePatterns.map((p) => `  - ${p}`),
    ``,
    `Remediation (informational text only; never auto-executed):`,
    `  ${doc.remediation}`,
  ];
  return lines.join('\n');
}
