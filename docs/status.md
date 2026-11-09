# Timebomb Project Status

Tracking work packages, delivery states, open follow-ups, and schema versions.

## Current Schema Version

- **Schema Version**: `1.0.0`

## Work Package Tracking

| WP       | Name               | Status    | Owner         | Notes                                                               |
| -------- | ------------------ | --------- | ------------- | ------------------------------------------------------------------- |
| **WP0**  | Scaffold           | Completed | Lead Engineer | Workspaces, tooling, governance, CI, network guard                  |
| **WP1**  | Schema Package     | Completed | Lead Engineer | Domain entities, Zod validators, doc generator, golden fixtures     |
| **WP2**  | Core + Parsers     | Completed | Lead Engineer | File walker, deterministic clock, 6-language AST parsers, cache     |
| **WP3**  | Detectors Batch 1  | Completed | Lead Engineer | CERT, EOL, CRON, TODO, GHA pure detectors                           |
| **WP4**  | Detectors Batch 2  | Completed | Lead Engineer | DATE, Y2038, DST, LEAP, KEY, LICENSE pure detectors                 |
| **WP5**  | EOL Data           | Completed | Lead Engineer | Vendored endoflife.date snapshot, staleness warning > 30 days       |
| **WP6**  | Extractors Batch 1 | Completed | Lead Engineer | docker, compose, helm, ci, env extractors                           |
| **WP7**  | Extractors Batch 2 | Completed | Lead Engineer | imports (TS/Py), entrypoints, fallback tagger                       |
| **WP8**  | Graph Package      | Completed | Lead Engineer | GraphStore, reach propagation (hard/soft), cycle termination        |
| **WP9**  | Scoring Package    | Completed | Lead Engineer | Criticality tagging, multi-factor rank model, chokepoints ranking   |
| **WP10** | Report + CLI       | Completed | Lead Engineer | Emitters (Markdown, JSON, SARIF, HTML) & 6 commands (scan, diff...) |
| **WP11** | Card + Edge App    | Completed | Lead Engineer | 1200x630 OG countdown card, badge endpoint, URL-swap edge handler   |
| **WP12** | Web App            | Completed | Lead Engineer | Static concentric cascade graph viewer with reach sizing            |
| **WP13** | GitHub Action      | Completed | Lead Engineer | Action wrapper, PR reach delta commenter, and SARIF upload          |
| **WP14** | Corpus Tooling     | Completed | Lead Engineer | Top-repo batch runner, opt-out enforcement, methodology doc         |
| **WP15** | Hardening & Launch | Completed | Lead Engineer | Parser fuzzing, perf cache budget, zero-network security gate       |

## Hardening Phases (R1 - R6)

| Phase     | Description                                     | Status    | Scope                                                                          |
| --------- | ----------------------------------------------- | --------- | ------------------------------------------------------------------------------ |
| **R1**    | Identity and Determinism (DET-1, NET-1, EVID-1) | Completed | `schema`, `core`, `detectors`, `extractors`, `graph`, `cli`, `report`, `tests` |
| **R2**    | Walker (`packages/core`)                        | Completed | `packages/core`                                                                |
| **R3**    | Graph Linkage (Cascade)                         | Pending   | `schema`, `detectors`, `extractors`, `graph`, `cli`, fixtures, tests           |
| **R4**    | Honest Confidence & Parsing                     | Pending   | `parsers`, `detectors`, `extractors`, `docs`                                   |
| **R5**    | Gates & CI                                      | Pending   | Root config, per-package vitest configs, `.github/workflows`, tests            |
| **R6**    | Scoring Semantics                               | Pending   | `scoring`, `report`, `cli`, `docs`                                             |
| **Final** | End-to-End Verification                         | Pending   | All packages                                                                   |
