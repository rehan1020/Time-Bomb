# Timebomb Pilot Precision Labeling Rubric

This document defines the ground-truth labeling standards and classification rubric for evaluating detector precision against real-world repositories (Work Package 14 / GAP-P).

---

## 1. Label Definitions

Every detected finding in `labels.csv` must be labeled with exactly one of the four standardized tags:

| Label                     | Definition                                                                                                                                                      | Scope & Examples                                                                                                                                                               |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`TP`** (True Positive)  | A real temporal failure hazard located in a production-relevant, deployable, or user-facing code path.                                                          | Expired production SSL cert, EOL runtime in production Dockerfile/compose, active sunset conditional, deprecating GitHub Actions step in production workflow.                  |
| **`TP-test-only`**        | A real temporal hazard or real expired date, but located exclusively in test fixtures, unit tests, mock data, example code, or vendored test assets.            | Expired test mock certs (`test/fixtures/*.crt`), EOL base image in a test-runner container, mock token with past expiry inside test assertions.                                |
| **`FP`** (False Positive) | Not a genuine temporal failure hazard. Result of parser misinterpretation, regex over-matching, dead/commented code, unrelated literal, or non-temporal string. | Regex explanation in a code comment containing an ISO date string, integer literal misinterpreted as epoch timestamp, string containing "todo" without actual temporal intent. |
| **`UNSURE`**              | Cannot conclusively determine ground-truth hazard status solely from the evidence snippet and local context.                                                    | Complex dynamic expressions where date interpretation depends on remote configuration or unresolvable runtime inputs.                                                          |

---

## 2. Precision Metrics

Precision is evaluated across two standard dimensions:

1. **Strict Precision**:
   $$\text{Precision}_{\text{strict}} = \frac{\text{TP}}{\text{TP} + \text{TP-test-only} + \text{FP}}$$
   Strict precision treats test-only findings as noise from the perspective of production alerting.

2. **Lenient Precision**:
   $$\text{Precision}_{\text{lenient}} = \frac{\text{TP} + \text{TP-test-only}}{\text{TP} + \text{TP-test-only} + \text{FP}}$$
   Lenient precision measures whether the detector successfully identified a real temporal hazard, regardless of whether the file was intended for tests or production.

A detector is flagged with **`BELOW-80%-STRICT`** if its strict precision is below 80% on a sample of at least 10 evaluable findings ($n \ge 10$).

---

## 3. Per-Detector "Real" Hazard Criteria

### TB-DATE-001 (Date Cutoff Conditional)

A **real** hazard occurs when runtime program logic branches, rejects, or triggers alternate behavior based on comparison against a fixed calendar date. For a finding to be real, the comparison must be an active executable conditional (not inside comments or string templates) that causes logic degradation once the target date arrives.

### TB-TODO-001 (Temporal Comment Marker)

A **real** hazard represents an intentional sunset or expiration commitment explicitly declared in source code using markers such as `TODO(YYYY-MM-DD)` or `FIXME(YYYY)`. For a finding to be real, the comment must record an actual operational commitment or deadline where code is intended to be changed, migrated, or deleted by the specified date.

### TB-CERT-001 (X.509 Certificate Expiry)

A **real** hazard occurs when an authentic X.509 certificate file contains an expired or imminent `notAfter` validity timestamp. To qualify as real, the asset must be a valid structured X.509 certificate in PEM or DER encoding that is consumed by application ingress, TLS listeners, or cryptographic identity layers.

### TB-KEY-001 (Token / Key Expiry Claim)

A **real** hazard represents an embedded cryptographic key, API credential, or signed token (such as a JWT) containing an explicit expiration timestamp (`exp`). The hazard is real if the token or credential has expired or will expire, causing authentication rejection at runtime.

### TB-EOL-001 (End-of-Life Runtime / Dependency)

A **real** hazard occurs when a pinned language runtime, operating system base image, framework, or dependency has reached its official End-of-Life (EOL) date according to vendor lifecycle data. The hazard is real when production execution or container builds depend on the unsupported runtime or dependency version.

### TB-Y2038-001 (Year 2038 32-bit Epoch Overflow)

A **real** hazard involves the storage, manipulation, or transmission of Unix epoch timestamps using signed 32-bit integers (`int32`, `time_t`, SQL `INT`) that will overflow on 2038-01-19T03:14:07Z. The hazard is real if the integer column or variable represents seconds since the Unix epoch in production schema or arithmetic.

### TB-DST-001 (DST Transition Sensitivity)

A **real** hazard arises from naive wall-clock time arithmetic that assumes fixed 24-hour day durations or ignores Daylight Saving Time (DST) transition offsets (such as repeated or skipped 1:00 AM - 2:00 AM intervals). The hazard is real if scheduling, billing, or telemetry calculations drift or fail during clock transitions.

### TB-LEAP-001 (Leap Year Sensitivity)

A **real** hazard occurs when calendar arithmetic assumes every year contains exactly 365 days, hardcodes February 28 without February 29 handling, or constructs invalid dates like `YYYY-02-29` in non-leap years. The hazard is real if annual billing, anniversary scheduling, or date parsing crashes on leap days.

### TB-CRON-001 (Nonexistent Scheduled Date)

A **real** hazard occurs when a cron expression specifies day-of-month and month combinations that do not exist on the calendar (such as `0 0 31 2,4,6,9,11 *` or February 30). The hazard is real if the job scheduler silently skips execution or fails to trigger on the intended schedule.

### TB-GHA-001 (GitHub Action Deprecation)

A **real** hazard represents a CI/CD workflow step pinning a GitHub Action version or runner environment with an announced deprecation or sunset deadline (such as `actions/checkout@v2` using deprecated Node.js 16 runners). The hazard is real if CI workflows will fail to run when GitHub disables the deprecated action runtime.

### TB-LICENSE-001 (License / Trial Expiration)

A **real** hazard represents commercial software licenses, trial evaluation keys, or subscription tokens embedded in configuration that contain an explicit expiration date. The hazard is real if application features or server processes lock up upon reaching the license expiration date.
