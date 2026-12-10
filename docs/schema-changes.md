# Schema Change Log

This file tracks all changes to the Timebomb domain schema (`packages/schema`).

## Version 1.7.0 (Hardening Phase R20)

- **Additive Changes**:
  - `Finding`: Added optional `suppression?: { kind, reason, owner?, until?, fingerprint?, sourceFile?, sourceLine? }` for auditable waiver/baseline metadata.
  - `Report`: Added optional `suppressedFindings?: Finding[]` holding findings muted by active inline comments, config waivers, or baselines so suppressed items remain auditable while excluded from active counts and `--fail-on` gates.
  - Backward compatibility: Version 1.7.0 validator accepts `1.0.0` through `1.7.0` reports (`SUPPORTED_SCHEMA_VERSIONS = ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0']`).

## Version 1.6.0 (Hardening Phase R19)

- **Additive Changes**:
  - `Report`: Added optional `incomplete?: boolean` and `incompleteReasons?: string[]` to flag partial reports caused by file-budget truncation, graph truncation (`GRAPH_TRUNCATED`), or worker failures so incomplete scans cannot pass clean gates silently.
  - Backward compatibility: Version 1.6.0 validator accepts `1.0.0` through `1.6.0` reports (`SUPPORTED_SCHEMA_VERSIONS = ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0']`).

## Version 1.5.0 (Hardening Phase R17)

- **Additive Changes**:
  - `Report`: Added optional `technologyCoverage?: { analyzed: string[]; detectedUnanalyzed: string[] }` reporting analyzed technologies vs detected-unanalyzed IaC/build files.
  - Backward compatibility: Version 1.5.0 validator accepts `1.0.0` through `1.5.0` reports (`SUPPORTED_SCHEMA_VERSIONS = ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0']`).

## Version 1.4.0 (Hardening Phase R16)

- **Additive Changes**:
  - `Report`: Added optional `eolSnapshot?: { id, fetchDate, checksum?, stale? }` provenance metadata.
  - Backward compatibility: Version 1.4.0 validator accepts `1.0.0` through `1.4.0` reports (`SUPPORTED_SCHEMA_VERSIONS = ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0']`).

## Version 1.3.0 (Hardening Phase R15)

- **Additive Changes**:
  - `Finding`: Added optional `status?: FindingStatus` (`'expired' | 'upcoming' | 'unknown' | 'not-yet-valid' | 'already-triggered-cutoff'`).
  - `Report`: Added optional `horizonDays?: number` and `beyondHorizonFindings?: Finding[]` to separate long-horizon upcoming hazards (e.g. Y2038) from headline findings while retaining expired items.
  - Backward compatibility: Version 1.3.0 validator accepts `1.0.0`, `1.1.0`, `1.2.0`, and `1.3.0` reports (`SUPPORTED_SCHEMA_VERSIONS = ['1.0.0', '1.1.0', '1.2.0', '1.3.0']`).

## Version 1.2.0 (Hardening Phase R14)

- **Additive Changes**:
  - `Environment`: Expanded enum to `['prod', 'test', 'dev', 'docs', 'examples', 'vendor', 'generated', 'unknown']`.
  - `Finding`: Added optional `env?: Environment` field carrying the path/override environment classification.
  - Backward compatibility: Version 1.2.0 validator accepts `1.0.0`, `1.1.0`, and `1.2.0` reports (`SUPPORTED_SCHEMA_VERSIONS = ['1.0.0', '1.1.0', '1.2.0']`).

## Version 1.1.0 (Hardening Phase R7c)

- **Additive Changes**:
  - `Diagnostic`: Added entity schema with `code`, `message`, optional `file`, `line`, and `severity` (`'error' | 'warning' | 'info'`).
  - `Report`: Added optional `diagnostics?: Diagnostic[]` field.
  - Backward compatibility: Version 1.1.0 validator accepts both `1.0.0` and `1.1.0` reports (`SUPPORTED_SCHEMA_VERSIONS = ['1.0.0', '1.1.0']`). Stored 1.0.0 reports remain valid without migration.

## Version 1.0.0 (Initial Release)

- Defined core entities:
  - `Node`: ID (stable SHA-256 hash), type, label, location, env, meta.
  - `Edge`: from, to, kind (`requires`, `optional`, `observes`), confidence (`static-exact`, `static-heuristic`, `declared`), evidence, fallback (`none`, `try-catch`, `circuit-breaker`, `flag-guard`, `retry`).
  - `Finding`: id, detectorId, nodeId, detonatesAt, daysRemaining, severity, confidence, evidence[], remediation.
  - `Impact`: findingId/nodeId, hardReach, degradedReach, entryPoints[], paths[], `lowerBound: true`.
  - `Report`: schemaVersion, repoRef, scannedAt, clock, findings[], graphStats, chokepoints[].
  - `TimebombGraph`: schemaVersion, nodes[], edges[], metadata.
- Deterministic hash generation for Node, Edge, and Finding IDs.
- Zero-network runtime validation using Zod.
