# Compatibility and Stability Policy (COMPAT-1)

Timebomb enforces the **COMPAT-1** stability contract across CLI flags, exit codes, rule IDs, JSON schema versions, and SARIF fingerprints.

## 1. Versioning Policy (`0.x` -> `1.0.0`)

- During **`0.x`**, additive improvements (new optional schema fields, new diagnostics, new opt-in flags, new detectors) increment the **minor** version; bug fixes increment the **patch** version.
- Breaking changes to documented CLI flags, exit codes, JSON schema structure, or default output behavior are avoided whenever possible in `0.x`; when strictly necessary, they require a documented deprecation warning across at least one minor release before removal.
- Starting at **`1.0.0`**, full Semantic Versioning applies: zero breaking changes within a major version.

## 2. Stable CLI Interface

The following subcommands and global flags are stable:

- Subcommands: `scan`, `explain`, `explain-rule`, `whatif`, `why-critical`, `chokepoints`, `diff`
- Core flags: `--now`, `--horizon`, `--format`, `--output` (`-o`), `--graph-out`, `--config`, `--baseline`, `--min-confidence`, `--fail-on`, `--fail-on-incomplete`, `--repo-ref`, `--include-experimental`, `--cache-dir`, `--no-cache`, `--workers`, `--watchdog-ms`, `--quiet` (`-q`), `--help` (`-h`), `--version` (`-v`)

## 3. Exit Code Contract

| Exit Code | Meaning                                                                                                            | Documentation                         |
| --------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `0`       | Scan completed cleanly (or `--fail-on` predicate did not match active findings)                                    | [Troubleshooting](troubleshooting.md) |
| `1`       | `--fail-on` gate matched one or more unsuppressed active findings                                                  | [Troubleshooting](troubleshooting.md) |
| `2`       | Usage error, strict config validation error (`TBE-2xxx`), bad `--now`, waiver error, or unsafe in-repo output path | [Troubleshooting](troubleshooting.md) |
| `3`       | Unexpected internal error (`TBE-3xxx`)                                                                             | [Troubleshooting](troubleshooting.md) |
| `4`       | Outer wall-clock watchdog aborted execution (`TBE-0004`); no partial report committed                              | [Troubleshooting](troubleshooting.md) |
| `5`       | Scan truncated or incomplete (cache/worker/budget cap) and `--fail-on-incomplete` was set                          | [Troubleshooting](troubleshooting.md) |

## 4. Schema Versioning & Backwards Compatibility

- Current report schema version: **`1.7.0`**.
- Supported read/validation schema versions: `1.0.0`, `1.1.0`, `1.2.0`, `1.3.0`, `1.4.0`, `1.5.0`, `1.6.0`, `1.7.0` (see [Schema Changes](schema-changes.md) and [JSON Schema v1](schema-v1.json)).
- Additive minor versions never remove or tighten required fields from earlier `1.x` schemas; validators accept all `1.0.0`–`1.7.0` reports unchanged.
- SARIF `partialFingerprints` (`timebomb/finding/v1`) and `automationDetails.id` use canonical repo-relative paths and rule IDs so GitHub code scanning alert correlation remains stable across commits and OSes.

## 5. Rule IDs & Never-Reuse Policy

**Rule IDs are never reused.** If a rule is retired or superseded, its ID stays permanently reserved in this catalog and emits a deprecation diagnostic or documented alias rather than shifting meaning.

| Rule ID             | Confidence  | Rule Documentation                              |
| ------------------- | ----------- | ----------------------------------------------- |
| `TB-CERT-001`       | `exact`     | [TB-CERT-001](rules/TB-CERT-001.md)             |
| `TB-CRON-001`       | `heuristic` | [TB-CRON-001](rules/TB-CRON-001.md)             |
| `TB-DATE-001`       | `heuristic` | [TB-DATE-001](rules/TB-DATE-001.md)             |
| `TB-DST-001`        | `heuristic` | [TB-DST-001](rules/TB-DST-001.md)               |
| `TB-EOL-001`        | `exact`     | [TB-EOL-001](rules/TB-EOL-001.md)               |
| `TB-GHA-001`        | `exact`     | [TB-GHA-001](rules/TB-GHA-001.md)               |
| `TB-KEY-001`        | `heuristic` | [TB-KEY-001](rules/TB-KEY-001.md)               |
| `TB-LEAP-001`       | `heuristic` | [TB-LEAP-001](rules/TB-LEAP-001.md)             |
| `TB-LICENSE-001`    | `heuristic` | [TB-LICENSE-001](rules/TB-LICENSE-001.md)       |
| `TB-TODO-001`       | `heuristic` | [TB-TODO-001](rules/TB-TODO-001.md)             |
| `TB-WAIVER-EXPIRED` | `exact`     | [TB-WAIVER-EXPIRED](rules/TB-WAIVER-EXPIRED.md) |
| `TB-Y2038-001`      | `heuristic` | [TB-Y2038-001](rules/TB-Y2038-001.md)           |

## 6. Deprecation Window

Deprecated flags, config keys, or rules receive structured diagnostics for at least one minor `0.x` release (and at least 6 months post-`1.0.0`) before removal. See [ADR 011](decisions/011-plugin-policy-0x.md) for the `0.x` no-plugin policy.
