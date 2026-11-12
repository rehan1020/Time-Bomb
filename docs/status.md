# Timebomb Project Status

Tracking work packages, delivery states, open follow-ups, and schema versions.

## Current Schema Version

- **Schema Version**: `1.1.0`

## Work Package Tracking

| WP       | Name               | Status    | Owner         | Notes                                                                            |
| -------- | ------------------ | --------- | ------------- | -------------------------------------------------------------------------------- |
| **WP0**  | Scaffold           | Completed | Lead Engineer | Workspaces, tooling, governance, CI, network guard                               |
| **WP1**  | Schema Package     | Completed | Lead Engineer | Domain entities, Zod validators, doc generator, golden fixtures                  |
| **WP2**  | Core + Parsers     | Completed | Lead Engineer | File walker, deterministic clock, line-based heuristic scanners (ADR 001), cache |
| **WP3**  | Detectors Batch 1  | Completed | Lead Engineer | CERT, EOL, CRON, TODO, GHA pure detectors                                        |
| **WP4**  | Detectors Batch 2  | Completed | Lead Engineer | DATE, Y2038, DST, LEAP, KEY, LICENSE pure detectors                              |
| **WP5**  | EOL Data           | Completed | Lead Engineer | Vendored endoflife.date snapshot, staleness warning > 30 days                    |
| **WP6**  | Extractors Batch 1 | Completed | Lead Engineer | docker, compose, helm, ci, env extractors                                        |
| **WP7**  | Extractors Batch 2 | Completed | Lead Engineer | imports (TS/Py), entrypoints, fallback tagger                                    |
| **WP8**  | Graph Package      | Completed | Lead Engineer | GraphStore, reach propagation (hard/soft), cycle termination                     |
| **WP9**  | Scoring Package    | Completed | Lead Engineer | Criticality tagging, multi-factor rank model, chokepoints ranking                |
| **WP10** | Report + CLI       | Completed | Lead Engineer | Emitters (Markdown, JSON, SARIF, HTML) & 6 commands (scan, diff...)              |
| **WP11** | Card + Edge App    | Completed | Lead Engineer | 1200x630 OG countdown card, badge endpoint, URL-swap edge handler                |
| **WP12** | Web App            | Completed | Lead Engineer | Static concentric cascade graph viewer with reach sizing                         |
| **WP13** | GitHub Action      | Completed | Lead Engineer | Action wrapper, PR reach delta commenter, and SARIF upload                       |
| **WP14** | Corpus Tooling     | Completed | Lead Engineer | Top-repo batch runner, opt-out enforcement, methodology doc                      |
| **WP15** | Hardening & Launch | Completed | Lead Engineer | Parser fuzzing, perf cache budget, zero-network security gate                    |

## Hardening Phases (R1 - R9 & Final)

| Phase     | Description                                        | Status                                                | Scope                                                                                                                                                      |
| --------- | -------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **R1**    | Identity and Determinism (DET-1, NET-1, EVID-1)    | Completed                                             | `schema`, `core`, `detectors`, `extractors`, `graph`, `cli`, `report`, `tests`                                                                             |
| **R2**    | Walker (`packages/core`)                           | Completed                                             | `packages/core`                                                                                                                                            |
| **R3**    | Graph Linkage (Cascade)                            | Completed                                             | `schema`, `detectors`, `extractors`, `graph`, `cli`, fixtures, tests                                                                                       |
| **R4**    | Honest Confidence & Parsing                        | Completed                                             | `parsers`, `detectors`, `extractors`, `docs`                                                                                                               |
| **R5**    | Gates & CI                                         | Completed                                             | Root config, per-package vitest configs, `.github/workflows`, tests                                                                                        |
| **R6**    | Scoring Semantics                                  | Completed                                             | `scoring`, `report`, `cli`, `docs`                                                                                                                         |
| **R7a**   | Unified Node Identity for All Detectors (D1)       | Completed                                             | `schema`, `detectors`, `extractors`, `cli/pipeline`, fixtures, tests                                                                                       |
| **R7b**   | Declared Edges (D2, T3, T4)                        | Completed                                             | `core`, `cli/pipeline`, `extractors`, `graph`, fixtures, docs                                                                                              |
| **R7c**   | Honest Confidence and Diagnostics (D3, D4, D5)     | Completed                                             | `extractors`, `detectors`, `cli/pipeline`, `schema`, `report`                                                                                              |
| **R7d**   | Test Integrity and Goldens (T1, T2, T5, D8)        | Completed                                             | tests, fixtures, `cli`, `report`, package scripts, docs                                                                                                    |
| **R7e**   | Lint, Gates, Status (D6, D7, D9)                   | Completed                                             | root config, package scripts, `.github/workflows`, docs, `AGENTS.md`                                                                                       |
| **R8a**   | Lint Honesty (V1, V6)                              | Completed                                             | root config, package scripts, `.github/workflows`, docs, `AGENTS.md`                                                                                       |
| **R8b**   | Test Identity and Reach Definition (V2, V4, V7)    | Completed                                             | tests, graph, scoring, report, fixtures, docs                                                                                                              |
| **R8c**   | Report Rendering (V5)                              | Completed                                             | report, fixtures/*/expected, docs                                                                                                                          |
| **R8d**   | Golden Governance and Doc State (V3)               | Completed                                             | .github, docs, AGENTS.md, CONTRIBUTING.md                                                                                                                  |
| **R9a**   | Codepoint Comparator & No-localeCompare (W3)       | Completed                                             | `schema`, `core`, `detectors`, `extractors`, `graph`, `report`, `scoring`                                                                                  |
| **R9b**   | Fail-Closed Golden Governance & Checks (W1, W2)    | Completed                                             | `.github/workflows/ci.yml`, `test/ci-gates.test.ts`                                                                                                        |
| **R9c**   | Deep Safety & TZ/Locale Verification (W5)          | Completed                                             | `packages/core`, `test/safety.test.ts`, `test/determinism.test.ts`                                                                                         |
| **R9d**   | Final End-to-End Execution & Log (W4)              | Completed                                             | `docs/verification-log.md`, `docs/status.md`                                                                                                               |
| **R10a**  | Process-Launch Determinism (X2)                    | Completed                                             | `scripts/determinism-hashes.mjs`, `.github/workflows/ci.yml`, `test/determinism.test.ts`, docs                                                             |
| **R10b**  | Network-Denied Scan (X3)                           | Completed                                             | `scripts/net-isolation-probe.mjs`, `.github/workflows/ci.yml`, `test/ci-gates.test.ts`, docs                                                               |
| **R10c**  | Diff Scenario and Explicit RepoRef (X5, X6)        | Completed                                             | `fixtures/diff-*`, `cli`, `report`, `core`, `test/diff.test.ts`, `test/goldens.test.ts`, docs                                                              |
| **R10d**  | Self-Scan Findings Classification (X4)             | Completed                                             | `docs/self-scan.md`, `.timebomb.yml`, `docs/taxonomy.md`, `.github/workflows/ci.yml`, test                                                                 |
| **R10e**  | Pilot Precision Tooling & Experimental (GAP-P)     | Completed                                             | `corpus/pilot`, `docs/labeling-rubric.md`, `detectors`, `cli`, `core`, `test/pilot.test.ts`                                                                |
| **R10f**  | Verification Log Refresh & Checklist (X1)          | Completed                                             | `docs/verification-log.md`, `docs/status.md`, `test/verification-log.test.ts`                                                                              |
| **R11a**  | Linear-Time Line Scanning (Y1)                     | Completed                                             | core, detectors, extractors, parsers, cli, report, docs, `test/safety.test.ts`                                                                             |
| **R11b**  | Network-Denied CI Job Hardening (Y2)               | Completed                                             | `.github/workflows/ci.yml`, `packages/action`, `test/ci-gates.test.ts`, `test/packages.test.ts`                                                            |
| **R11c**  | Log Honesty & Locale Setup (Y3, Y6)                | Completed                                             | `docs/verification-log.md`, `test/verification-log.test.ts`, `test/ci-gates.test.ts`                                                                       |
| **R11d**  | Doc Corrections & Runtime Policy Proposal (Y4, Y5) | Completed                                             | `docs/self-scan.md`, `docs/decisions/004-supported-runtimes.md`, `docs/taxonomy.md`, tests                                                                 |
| **R11e**  | Launch-Readiness Kit & Draft Policies              | Completed                                             | `policies/`, `docs/runbooks/`, `docs/launch/`, `docs/pilot-runbook.md`, `test/launch-readiness.test.ts`                                                    |
| **R11f**  | Verification Log Refresh & Closeout (Y1-Y6)        | Completed                                             | `docs/verification-log.md`, `docs/status.md`                                                                                                               |
| **Final** | End-to-End Verification                            | Completed (local run); CI evidence pending human link | Verified locally across monorepo across all 31 hardening phases (R1-R11); CI link pending human link (see [docs/verification-log.md](verification-log.md)) |
