# Empirical Methodology & Corpus Analysis

This document describes the empirical research and validation methodology behind **Timebomb**, the static analyzer for latent temporal failures and impact propagation.

---

## 1. Research Objectives

1. **Latent Temporal Failure Prevalence**: Quantify how frequently modern production repositories contain dormant timebombs (expired certificates, EOL runtimes, invalid crons, hardcoded date cutoffs, leap-day/DST bugs, Y2038 hazards).
2. **Blast Radius Disconnect**: Measure the distance between where a temporal vulnerability is introduced (leaf dependency, configuration secret, Docker base image) and where it detonates (public API endpoint, ingestion queue, cron trigger).
3. **Precision vs. Recall**: Ensure that all detectors maintain high precision (≥ 80% on labeled benchmark samples) to prevent developer alert fatigue.

---

## 2. Sampling Strategy

The Timebomb corpus represents a diverse, representative sample of production codebases:

- **Ecosystem Diversity**: Polyglot coverage across TypeScript/JavaScript, Python, Go, Dockerfiles, Kubernetes Helm charts, and GitHub Actions workflows.
- **Project Categories**:
  - Web applications & REST APIs (Express, FastAPI, Django, NestJS)
  - Cloud infrastructure & orchestration (Kubernetes manifests, Docker compose)
  - Developer tooling & CLI utilities
- **Opt-Out Guarantee**: Maintained in `corpus/opt-out.txt`. Any project maintainer can opt out of published analysis by opening an issue or adding an entry.

---

## 3. Deterministic Injected Clock Evaluation

Because temporal failures are time-dependent, static scanning must be completely deterministic:

- **Zero Network Execution (NET-1 Evidence)**:
  Scans never query remote servers, OCSP endpoints, or package registries at scan time. All EOL dates and action deprecations are vendored in deterministic offline snapshots. Complete NET-1 assurance consists of two independent verification pillars:
  1. _In-Process Network Guard_: The test harness intercepts `fetch`, `http`, `https`, `net`, `dns`, and `child_process` across all 14 workspaces (70 negative tests), preventing network calls throughout test execution.
  2. _Isolated-Namespace Execution (`net-denied-scan`)_: In CI on Linux (`ubuntu-latest`), real scans of fixtures and repository self-scans are executed inside a dedicated Linux network namespace (`sudo unshare -n`) with loopback only. Prior to scanning, `scripts/net-isolation-probe.mjs` verifies that DNS lookups, raw TCP connections (1.1.1.1:443), and HTTP requests all fail.
- **Clock Injection (`--now`)**: The analysis engine accepts an explicit time instant:
  $$\text{Clock} = T_{\text{simulated}}$$
  For any given repo commit and fixed $T_{\text{simulated}}$, the scan output is strictly byte-identical.
- **Process-Launch vs. In-Process Determinism**:
  - The in-process test (`determinism-tz-inprocess` in `test/determinism.test.ts`) varies `process.env.TZ` across repeated scan invocations within a single process to verify time zone offset handling in-process (noting that Node's ICU locale is fixed at process start).
  - Full cross-process locale and timezone isolation is enforced via process-launch matrix testing (`determinism-matrix` CI job and `scripts/determinism-hashes.mjs`), validating byte-identical outputs across diverse process environments (`Asia/Kolkata` + `C`, `America/Los_Angeles` + `en_US.UTF-8`, `Europe/Istanbul` + `tr_TR.UTF-8`, `UTC` + `de_DE.UTF-8`).
- **Time Window Simulation**:
  To measure survival time, repositories are evaluated across temporal slices:
  - $T_0$: Scan baseline
  - $T_0 + 30\text{ days}$: Imminent failure window
  - $T_0 + 90\text{ days}$: Medium-term failure window
  - $T_0 + 365\text{ days}$: Long-term failure window

---

## 4. Blast Radius & Reach Lower Bound Semantics

Unlike conventional security scanners that report vulnerabilities in isolation, Timebomb calculates downstream blast radius:

1. **Hard Reach (`requires`)**: Nodes that unconditionally fail when the upstream target fails.
2. **Degraded Reach (`optional`)**: Nodes protected by circuit breakers, try-catch blocks, retries, or feature flags.
3. **Observes (`observes`)**: Non-blocking edges (telemetry, logging) that never propagate failure.
4. **Lower Bound Principle**:
   Because static analysis cannot anticipate all dynamic runtime paths, all reported casualty counts are mathematically declared as lower bounds:
   $$\text{Reach}_{\text{actual}} \ge \text{Reach}_{\text{reported}}$$

---

## 5. Responsible Disclosure & Data Protection

- Raw secrets, internal hostnames, and credentials discovered during research scans are automatically redacted.
- Findings in private or proprietary codebases are never ingested into the public corpus.

---

## 6. Scanner Performance & Line Length Budget

To prevent catastrophic regex backtracking and ReDoS vulnerabilities on oversized or minified files:

- **Defense-in-Depth Cap (`maxLineLength`)**: Configuration key `maxLineLength` (default: 20,000 characters) enforces an upper bound on individual lines examined by regex/line-based detectors and extractors.
- **Skipped Lines & Diagnostics**: Any line exceeding `maxLineLength` is skipped by line-based scanners. The pipeline emits a structured diagnostic with code `LINE_TOO_LONG`, repository-relative file path, first offending line number, and count of skipped lines.
- **Structured Parsers Exemption**: Structured parsers (YAML, X.509/PEM, JSON claims) parse structured documents directly up to `maxFileSizeKb` (1,024 KB default) and are not bounded by line lengths.
