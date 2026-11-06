# Timebomb Project Status

Tracking work packages, delivery states, open follow-ups, and schema versions.

## Current Schema Version

- **Schema Version**: `1.0.0`

## Work Package Tracking

| WP       | Name               | Status                        | Owner         | Notes                                                    |
| -------- | ------------------ | ----------------------------- | ------------- | -------------------------------------------------------- |
| **WP0**  | Scaffold           | Completed                     | Lead Engineer | Workspaces, tooling, governance, CI, network guard       |
| **WP1**  | Schema Package     | Completed                     | Lead Engineer | Domain entities, Zod validators, doc generator           |
| **WP2**  | Core + Parsers     | Completed                     | Lead Engineer | File walker, deterministic clock, 6-language AST parsers |
| **WP3**  | Detectors Batch 1  | Unblocked (Ready for Track B) | Next          | CERT, EOL, CRON, TODO, GHA                               |
| **WP4**  | Detectors Batch 2  | Blocked (needs WP3)           | Unassigned    | DATE, Y2038, DST, LEAP, KEY, LICENSE                     |
| **WP5**  | EOL Data           | Completed                     | Lead Engineer | Vendored endoflife.date snapshot, staleness warning      |
| **WP6**  | Extractors Batch 1 | Unblocked (Ready for Track D) | Next          | docker, compose, helm, ci, env                           |
| **WP7**  | Extractors Batch 2 | Blocked (needs WP6)           | Unassigned    | imports, callgraphs, entrypoints                         |
| **WP8**  | Graph Package      | Blocked (needs WP1, 6)        | Unassigned    | Store, reach propagation, fallback tagger                |
| **WP9**  | Scoring Package    | Blocked (needs WP8)           | Unassigned    | Criticality tagging, rank model, chokepoints             |
| **WP10** | Report + CLI       | Blocked (needs WP3, 8, 9)     | Unassigned    | CLI commands, emitters (SARIF, MD, JSON)                 |
| **WP11** | Card + Edge App    | Blocked (needs WP10)          | Unassigned    | OG countdown card, badge endpoint                        |
| **WP12** | Web App            | Blocked (needs WP10)          | Unassigned    | Cascade graph viewer                                     |
| **WP13** | GitHub Action      | Blocked (needs WP10)          | Unassigned    | PR diff commenter, SARIF upload                          |
| **WP14** | Corpus Tooling     | Blocked (needs WP10)          | Unassigned    | Top-500 batch runner                                     |
| **WP15** | Hardening & Launch | Blocked (needs all)           | Unassigned    | Fuzzing, perf benchmarks, launch                         |
