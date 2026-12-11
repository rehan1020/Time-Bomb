# Changelog

All notable changes to this project are documented in this file.

The format follows Keep a Changelog and COMPAT-1 (`docs/compatibility.md`).

## [0.1.0] - 2026-12-11

First public release of `timebomb` (provisional name; `HUMAN: final name`), an offline, deterministic static analyzer for latent temporal failures and derived blast-radius dependency graphs.
Analyzed inputs include X.509 certificates, container/runtime EOL targets, GitHub workflows, cron schedules, JWT/license claims, Compose/Helm-K8s manifests, and JS/TS/Python imports; Terraform/Pulumi/Bicep/Nix/Bazel remain unsupported technologies and emit diagnostics without topology modeling.

**Status:** Pre-1.0 (`0.1.0` monorepo, schema `1.7.0`); code scanners use bounded heuristic line matching (`docs/decisions/001-parser-architecture.md`), module-level lower-bound reach, and zero network/code execution. See [docs/limitations.md](docs/limitations.md).

### Highlights

- Offline, zero-execution temporal scanner covering 11 stable detectors plus waiver expiry enforcement (`TB-WAIVER-EXPIRED`).
- Multi-layer blast-radius graph distinguishing `requires`, `optional`, and `observes` edges with origin exclusion (`LOWER-1`).
- Strict byte-identical determinism across checkout directories, OSes, timezones, and locales (`DET-1`/`DET-2`/`DET-3`/`PORT-1`).
- Pre-sink secret redaction (`SEC-1`) and terminal/Markdown/SARIF/HTML/SVG injection escaping (`SAFE-1`).
- Strict `.timebomb.yml` configuration, fingerprint-bound waivers, and offline SARIF `2.1.0` / PR diff support.

### Breaking Changes and Upgrade Notes

- First public release (`0.1.0`); no prior baseline release to break.

### Contract Changes (COMPAT-1)

- **Schema**: Report schema version `1.7.0` (backward-compatible reader support across `1.0.0` through `1.7.0`; see `docs/schema-changes.md`).
- **CLI & Exit Codes**: CLI commands (7): `scan`, `explain`, `explain-rule`, `whatif`, `why-critical`, `chokepoints`, `diff`.
- **CLI & Exit Codes**: CLI flags (24): `--date`, `--top`, `--fail-on`, `--fail-on-incomplete`, `--now`, `--horizon`, `--format`, `--config`, `--baseline`, `--min-confidence`, `--output`, `--graph-out`, `--allow-write-in-repo`, `--repo-ref`, `--include-experimental`, `--cache-dir`, `--no-cache`, `--workers`, `--quiet`, `--debug`, `--timings`, `--watchdog-ms`, `--help`, `--version`; documented exit codes `0`–`5` and SARIF `partialFingerprints` `timebomb/finding/v1` stability (`docs/compatibility.md`, `COMPAT-1`).
- **Rule Registry**: Active detector registry (11 detectors + `TB-WAIVER-EXPIRED` waiver rule): exact=`TB-CERT-001`, `TB-EOL-001`, `TB-GHA-001`; heuristic=`TB-DATE-001`, `TB-TODO-001`, `TB-KEY-001`, `TB-Y2038-001`, `TB-DST-001`, `TB-LEAP-001`, `TB-CRON-001`, `TB-LICENSE-001`; experimental=none. Rule IDs are never reused (`docs/compatibility.md`).
- **GitHub Action**: See `action.yml` for documented inputs (`repo-path`, `now`, `fail-on`, `sarif-file`, `post-comment`).

### Added

- **schema**: implement domain models, deterministic hashing, validators, and doc generator (WP1) (def29ba)
- **core,parsers**: implement walker, clock, config loader, and 6-language parser engine (WP2) (c1ec299)
- **detectors**: implement all 11 temporal failure detectors and runner registry (WP3, WP4) (680e91b)
- **extractors**: implement Docker, Compose, K8s, CI, Env, and Imports edge extractors with fallback tagger (WP6, WP7) (55eadb5)
- **graph**: implement graph store, traversal, reach propagation, and blast radius calculator (WP8) (e9af9aa)
- **scoring**: implement criticality tagging, rank model breakdown, and chokepoints ranking (WP9) (c9bf1e4)
- **report**: implement Markdown, JSON, SARIF, and HTML report emitters (WP10) (7d3e4e4)
- **cli**: implement full pipeline and all 6 CLI commands (WP10) (f316a77)
- **card,edge**: implement SVG countdown card and edge badge endpoints (WP11) (b166c48)
- **web**: static cascade graph report viewer (WP12) (90eaeb8)
- **action**: GitHub Action PR diff commenter and SARIF uploader (WP13) (0185189)
- **corpus**: batch runner tooling and methodology doc (WP14) (c83a992)
- **schema,detectors,extractors**: unify node identity and eliminate raw createNodeId calls (Phase R7a) (1b1101d)
- **extractors,schema,report**: honest confidence, dockerfile copy resolution, and diagnostics (Phase R7c) (8756916)
- **cli,report,fixtures**: add one-change diff scenario, edge evidence, and explicit repo-ref flag (Phase R10c) (6c2bbb6)
- **corpus,detectors**: implement pilot precision scan and summarize tooling with experimental tier (Phase R10e) (3c8036a)
- **determinism**: enforce work budgets, fixed-point scoring, stable stringify, and cross-OS path/encoding parity (Phase R12) (7604a50)
- **core,schema**: harden walker input robustness and environment tagging (Phase R14) (9205916)
- **core,detectors,schema,cli**: enforce UTC time semantics, ASN.1 DER parsing, cron dialects, and horizon separation (Phase R15) (12c2097)
- **eol-data,detectors,schema,scripts**: add EOL provenance, in-repo semver parser, multi-ecosystem & GHA runner deprecations (Phase R16) (29e43f5)
- **parsers,extractors,schema,cli**: harden YAML/JSON safety, Docker/Compose/K8s/Helm/CI/Env/Entrypoints extractors, and technology coverage (Phase R17) (f873be7)
- **extractors,parsers,docs**: harden module resolution, fallback precision, parse-error policy, and ADR 007 (Phase R18) (37bb708)
- **graph,scoring,cli,schema**: scale propagation, dominator SPOFs, cache, workers, and schema v1.6.0 (Phase R19) (c562207)
- **cli,core,schema,redact**: strict config validation, waivers/suppressions, fail-on grammar, and I/O discipline (Phase R20) (d443fe0)
- **action,report,ci**: harden PR workflows, SEC-2 git isolation, and SARIF limits (Phase R21) (31c6535)
- **edge,web,card,core**: harden edge SSRF/URL guards, Shields JSON, offline CSP viewer, and ADR 010 (Phase R22) (1eb08f1)

### Changed

- data update: snapshot `bc69fd4` (vendor endoflife.date snapshot, query API, and 30-day staleness warning (WP5)) (bc69fd4)

### Fixed

- **determinism**: enforce repo-relative identity, stable sorting, and injected clock (Phase R1) (43a900b)
- **core**: path-segment glob matcher and precise ignore rules (Phase R2) (b134f0c)
- **graph**: centralize node identities and establish cert-image-service-endpoint cascade (Phase R3) (0144e89)
- **parsers,detectors**: honest confidence tagging, robust parsing, and tree-sitter ADR (Phase R4) (e38404c)
- **scoring**: decouple time urgency from rank and implement path failure-mode weighting (Phase R6) (8b92a09)
- **core,cli**: resolve and merge declared edge selectors in pipeline (Phase R7b) (435ec27)
- **scripts,docs**: honest typecheck naming and well-formed checks table (Phase R8a) (96c6fcc)
- **graph,tests**: enforce relative linkage ids, reach origin exclusion, and 5-point network guard (Phase R8b) (bb56afd)
- **report**: eliminate double-bold and format multiline evidence snippets (Phase R8c) (f68013f)
- **core**: ignore .turbo directory in default scanner config and complete Final E2E status (3ceac45)
- **schema,core,graph,cli**: enforce deterministic codepoint comparator and ban localeCompare (Phase R9a) (67f4217)
- **detectors,extractors,core**: eliminate superlinear backtracking and add maxLineLength cap (Phase R11a) (161361b)
- **ci,core,eol-data**: resolve macOS realpath symlink handling, windows hash shell, locale grep, self-scan outDir, and wall-clock grep (5f7d439)

### Security

- Security: fixed an issue in redact,security (HUMAN: advisory link) (b4e3cce)

### Internal

- Internal: consolidated 28 internal build, test, CI, and documentation hardening commits across this release range (43705b9)

### Output Changes

- report output changed: updated stored goldens in fixtures/cascade-basic, fixtures/cascade-declared, fixtures/cascade-observes, fixtures/cascade-optional, fixtures/cascade-unresolved, fixtures/linkage-all (068b4ae)
- report output changed: updated stored goldens in fixtures/cascade-basic, fixtures/cascade-declared, fixtures/cascade-observes, fixtures/cascade-optional, fixtures/cascade-unresolved, fixtures/linkage-all (f68013f)
- report output changed: updated stored goldens in fixtures/diff-head (6c2bbb6)
- report output changed: updated stored goldens in fixtures/cascade-basic, fixtures/cascade-declared, fixtures/cascade-observes, fixtures/cascade-optional, fixtures/cascade-unresolved, fixtures/diff-head, fixtures/linkage-all (7604a50)
- report output changed: updated stored goldens in fixtures/cascade-basic, fixtures/cascade-declared, fixtures/cascade-observes, fixtures/cascade-optional, fixtures/cascade-unresolved, fixtures/diff-head, fixtures/linkage-all (b4e3cce)
- report output changed: updated stored goldens in fixtures/cascade-basic, fixtures/cascade-declared, fixtures/cascade-observes, fixtures/cascade-optional, fixtures/cascade-unresolved, fixtures/diff-head, fixtures/linkage-all (9205916)
- report output changed: updated stored goldens in fixtures/cascade-basic, fixtures/cascade-declared, fixtures/cascade-observes, fixtures/cascade-optional, fixtures/cascade-unresolved, fixtures/diff-head, fixtures/linkage-all (12c2097)
- report output changed: updated stored goldens in fixtures/cascade-basic, fixtures/cascade-declared, fixtures/cascade-observes, fixtures/cascade-optional, fixtures/cascade-unresolved, fixtures/diff-head, fixtures/linkage-all (29e43f5)
- report output changed: updated stored goldens in fixtures/cascade-basic, fixtures/cascade-declared, fixtures/cascade-observes, fixtures/cascade-optional, fixtures/cascade-unresolved, fixtures/helm-basic, fixtures/linkage-all (f873be7)
- report output changed: fixtures/callgraph-basic/expected/*: Added expected JSON, graph, markdown, and SARIF goldens for new callgraph-basic fixture. (37bb708)
- report output changed: fixtures/*/expected/{graph.json,report.json,report.md}: schemaVersion bumped from 1.5.0 to 1.6.0 via pnpm golden:update; zero changes to findings, edges, impacts, or chokepoints. (c562207)
- report output changed: fixtures/*/expected/{graph.json,report.json,report.md}: schemaVersion bumped from 1.6.0 to 1.7.0 via pnpm golden:update. (d443fe0)
- report output changed: fixtures/*/expected/report.sarif: Added partialFingerprints, automationDetails.id, and driver.version 1.7.0 via pnpm golden:update. (31c6535)
- report output changed: updated stored goldens in fixtures/realworld-express-compose, fixtures/realworld-k8s-helm, fixtures/realworld-python-fastapi, fixtures/realworld-unsupported-tf (96a05a4)

### Dependencies

- Runtime dependency: `yaml` `2.9.1`
- Runtime dependency: `zod` `3.25.76`
- Development dependencies: `5` root workspace devDependencies (not shipped in published tarballs).

### Known Limitations

- Code dependency edges (`imports`, `entrypoints`, `env`) operate at **module (file) granularity**, NOT function-level call-graph inference.
- An edge `endpoint -> module A -> module B -> asset` indicates that `endpoint` is declared in a module that imports `module B` (directly or through barrels/re-exports), which depends on the expiring or broken asset.
- Dynamic `import(expr)`, `require(variable)`, `importlib.import_module(...)`, `eval()`, and `new Function()` cannot be resolved statically without executing code (**EXEC-1**); Timebomb emits explicit diagnostics (`UNRESOLVED_DYNAMIC_IMPORT`, `UNRESOLVED_DYNAMIC_CALL`) instead of inventing edges.
- Every `Impact` sets `lowerBound: true` because unobserved dynamic paths may exist outside static imports.
- **Frontend-to-Backend HTTP/gRPC calls**: Cross-service network calls (`fetch('/api/orders')` in React calling an Express service) are **never inferred heuristically**. Model cross-service relationships explicitly via `declaredEdges` in `.timebomb.yml`.
- **Helm & Kustomize**: `helm` and `kustomize` binaries are never executed (**EXEC-1**). Non-templated YAML keys in Helm templates are extracted with `static-heuristic` confidence, and `HELM_TEMPLATE_NOT_RENDERED` / `KUSTOMIZATION_PATCH_UNRESOLVED` diagnostics are emitted.
- **Terraform, Pulumi, CloudFormation, Bicep, Nix, Bazel**: Out of scope for topology extraction. Presence triggers `UNSUPPORTED_TECH_DETECTED` diagnostics and appears in `technologyCoverage.detectedUnanalyzed`.
- **Encrypted Keystores (`.p12`, `.pfx`, `.jks`, `.keystore`)**: Not cracked or guessed offline; reported with `UNSUPPORTED_CERT_CONTAINER`.
- **DST Zones (`TB-DST-001`)**: Uses the static vendored transition table (**ADR 006**); never queries host OS `tzdata` or `Intl`.
- **GPS Week Rollover**: Out of scope (**docs/time-semantics.md**).
- Files with syntax parse errors carry parse diagnostics; any heuristic finding emitted in an error region is explicitly capped at `heuristic` confidence.
- Open risk (**RISK-PORT-02**): Cross-OS / cross-Node (ubuntu/windows/macos × Node 20/22) hash divergence unverified on GitHub Actions runners [open (enforced in CI, pending human run)]

### Verification

- `HUMAN: green CI run URL`
- `HUMAN: determinism-matrix and net-denied-scan results`
- `HUMAN: provenance/SBOM/checksum links`

### Contributors

- Timebomb Builder
- rehan1020

### Full Changelog

- https://github.com/rehan1020/Time-Bomb/compare/205a0b2...v0.1.0
