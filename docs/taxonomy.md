# Timebomb Detector Taxonomy

This document is the **Source of Truth** for detector IDs (`TB-*`), their signals, detection methods, date sources, and default confidence ratings.

## Detector Catalog

| ID                 | Name                             | Signal                                                | Detection Method                                                                         | Date Source                | Default Confidence | Tier     |
| ------------------ | -------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------- | ------------------ | -------- |
| **TB-DATE-001**    | Date Cutoff Conditional          | Hardcoded date cutoff in a conditional                | Line-based regex conditional scan ([ADR 001](decisions/001-parser-architecture.md))      | The literal date           | `heuristic`        | `stable` |
| **TB-TODO-001**    | Temporal Comment Marker          | `TODO(date)` or `FIXME(year)` markers                 | Comment regex plus date parsing                                                          | Parsed date                | `heuristic`        | `stable` |
| **TB-CERT-001**    | X.509 Certificate Expiry         | Committed X.509 cert expiry                           | PEM/DER detection, parse `notAfter` field                                                | `notAfter` timestamp       | `exact`            | `stable` |
| **TB-KEY-001**     | Token / Key Expiry Claim         | Embedded key/token with expiry claim                  | JWT `exp` in fixtures/config; key metadata                                               | Claim expiration timestamp | `heuristic`        | `stable` |
| **TB-EOL-001**     | End-of-Life Runtime / Dependency | Pinned runtime/dependency/base image past or near EOL | Dockerfile `FROM`, `.nvmrc`, `python_requires`, lockfiles vs EOL snapshot                | Vendored EOL date          | `exact`            | `stable` |
| **TB-Y2038-001**   | Year 2038 32-bit Epoch Overflow  | 32-bit time usage                                     | C/C++ `time_t`/`int32` epoch, SQL `INT` timestamp columns, Prisma/ORM `Int` epoch fields | `2038-01-19T03:14:07Z`     | `heuristic`        | `stable` |
| **TB-DST-001**     | DST Transition Sensitivity       | DST-sensitive logic                                   | Naive local-time arithmetic, fixed 24h day assumptions, hour-based cron in DST zones     | Next DST transition        | `heuristic`        | `stable` |
| **TB-LEAP-001**    | Leap Year Sensitivity            | Leap-day sensitivity                                  | Hardcoded 365-day year, Feb-29 literals, year-add arithmetic                             | Next Feb 29                | `heuristic`        | `stable` |
| **TB-CRON-001**    | Nonexistent Scheduled Date       | Cron hits nonexistent dates                           | Parse cron/schedule: day-31, Feb 30, DOM+DOW interaction                                 | Next missed fire date      | `heuristic`        | `stable` |
| **TB-GHA-001**     | GitHub Action Deprecation        | CI deprecation deadlines                              | Workflow `uses:` / runner labels vs vendored deprecation list                            | Deprecation list date      | `exact`            | `stable` |
| **TB-LICENSE-001** | License / Trial Expiration       | Trial/license expiry in fixtures or configs           | Heuristic key/field names plus date parse                                                | Parsed date                | `heuristic`        | `stable` |

## Detector Invariants

1. **Pure Functions**: Detectors take `(parsed file set, clock, config)` and return a list of findings without side effects or I/O.
2. **Evidence Guaranteed**: Every emitted finding MUST provide the source file and line range.
3. **Precision First**: Target precision is ≥ 80% on labeled corpora. When in doubt, downgrade confidence to `heuristic` or omit.
4. **Linear Scaling & Line Cap (`maxLineLength`)**: All regex and line-based detectors operate in linear time with bounded patterns. Lines exceeding `maxLineLength` (default: 20,000 characters) are skipped to prevent ReDoS, emitting diagnostic `LINE_TOO_LONG`. Structured parsers (YAML, X.509/PEM, JSON claims) are exempt from the line cap.

## Known False-Positive Patterns

The following recurring false-positive patterns have been observed during repository scans:

- **TB-DATE-001 in Code Comments / Regex Examples**: Single-line code comments explaining date matching patterns or containing illustrative dates (e.g. `// Matches comparisons with hardcoded ISO dates: e.g. < new Date('2026-12-31')`) match regex heuristics. These should be treated as `false-positive` until comment-stripping or AST-aware scanning is introduced.

### Shipped-Code Illustrative Comment Matching (`TB-DATE-001`)

The line-matching heuristic in `TB-DATE-001` matches illustrative dates in docstrings or explanatory comments within shipped source code. Specifically, the detector matches its own comment in `packages/detectors/src/tb-date-001/index.ts:11` (or line 12):

```ts
// Matches comparisons with hardcoded ISO dates: e.g. < new Date('2026-12-31') or > '2026-12-31'
```

Because the regex line scanner is purely line-based and does not strip comments or evaluate an AST, this pattern produces 2 false positives on self-scan. These are documented and tracked in `docs/self-scan.md` under Follow-up `TB-FOLLOWUP-02`.
