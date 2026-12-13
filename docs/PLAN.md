# Timebomb Hardening Plan & Requirements Mapping

This document maps the architectural hardening phases (R1 through R6) to Timebomb's core product contracts.

## 1. Requirements Traceability Matrix

| Requirement | Description                                                                     | Hardening Phase   | Enforcing Tests                                                                                     |
| ----------- | ------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------- |
| **DET-1**   | Determinism across checkout locations & injected clock                          | **Phase R1**      | `test/determinism.test.ts` (`determinism-cross-path`, `id-stability`, `no-wall-clock`)              |
| **NET-1**   | Zero network calls at scan time and in test harness                             | **Phase R1 & R5** | `test/network-guard.ts`, `packages/schema/test/network-guard.test.ts`                               |
| **EVID-1**  | Real repo-relative file and line range evidence on every finding and edge       | **Phase R1 & R3** | `test/determinism.test.ts` (`no-absolute-paths`), `test/cascade.test.ts` (`compose-evidence-lines`) |
| **CONF-1**  | Honest confidence classification (`static-exact` vs `static-heuristic`)         | **Phase R4**      | `test/confidence.test.ts`, ADR `docs/decisions/001-parser-architecture.md`                          |
| **LOWER-1** | Reach is a lower bound; separate hard vs degraded; observes never propagates    | **Phase R3 & R6** | `test/cascade.test.ts` (`propagation-semantics`), `packages/graph/test/graph.test.ts`               |
| **EXEC-1**  | Pure static analysis; no execution of scanned code or untrusted child processes | **Phase R5**      | `test/network-guard.ts` (child_process interception)                                                |

---

## 2. Phase Summaries

### Phase R1: Identity & Determinism

- Normalized all ID generators (`createNodeId`, `createEdgeId`, `createFindingId`) to forward slashes with no leading `./`.
- Fixed `ParsedFile.path` to be repo-relative across the monorepo.
- Removed wall-clock `new Date()` from `GraphStore.toGraph()`, passing injected clock time.
- Ensured deterministic sorting of files, graph edges, traversals, and report findings.

### Phase R2: File Walker Precision

- Replaced naive substring matching in `isIgnored()` with an anchored, path-segment-aware glob compiler.
- Fixed `.git` false-positive ignoring of `.github/workflows/ci.yml`.
- Enabled accurate extension matching for `**/*.min.js` and `**/*.bundle.js`.

### Phase R3: Graph Linkage & Cascade

- Centralized canonical Node ID helpers in `@rehan-shashi/timebomb-schema`.
- Aligned cert detector and Dockerfile extractor node IDs on `createCertNodeId(relPath, index)`.
- Extracted real YAML AST line positions for Docker Compose services, images, builds, volumes, and secrets.
- Implemented unbroken blast-radius cascade: `Cert -> Image -> Service -> Module -> Endpoint`.

### Phase R4: Honest Confidence & Parser Architecture

- Recorded ADR 001 selecting Option B (line-based scanners with honest heuristic confidence).
- Removed dead `web-tree-sitter` dependency.
- Tagged all regex-derived edges (`docker`, `entrypoints`, `env`, `imports`) and findings (`TB-CRON-001`, `TB-TODO-001`) as heuristic.

### Phase R5: CI Hardening & Architectural Gates

- Pinned all GitHub Action steps to immutable commit SHAs with version comments.
- Added per-package `vitest.config.ts` enforcing the test network guard across all workspaces.
- Added dependency-cycle architectural gate test (`test/dependency-cycle.test.ts`).
- Added CI jobs for cross-path determinism and wall-clock grep auditing.

### Phase R6: Scoring Semantics & Rank Decoupling

- Decoupled time urgency (`daysRemaining`) and display severity from numeric rank: time is solely a secondary sort axis (`daysRemaining` ascending, nulls last) exposed in every output.
- Redefined multi-factor rank model: `Score = Reach × Criticality × FailureMode`
  - **Reach**: `hardReach * 1.0 + degradedReach * 0.4` (floor = 1.0).
  - **Criticality**: evaluated from environment (`prod` vs `dev`/`test`) and entry-point tagging (`endpoint` types and blast radius reaching entry points).
  - **FailureMode**: evaluated from edge kinds along blast radius paths (`all-hard` paths = 1.0, any fallback-guarded or optional edge lowers toward 0.5).
- Added per-finding score breakdown table (`Reach`, `Criticality`, `FailureMode`, `Time Urgency`, `Rank Score`) and two distinct deterministic orderings (by rank, by time) to reports.
- Enforcing tests: `packages/scoring/test/scoring-semantics.test.ts` (`rank-no-double-count`, `rank-failure-mode`, `rank-stability`).

### Phase R7a: Unified Node Identity for All Detectors

- Eliminated all raw `createNodeId` calls in detectors and extractors in favor of typed helpers in `@rehan-shashi/timebomb-schema`.
- Aligned findings to join extractor nodes: base-image EOL joins Docker image nodes, action deprecation joins CI workflow/action nodes, and code constructs attach to enclosing file module nodes.
- Created `fixtures/linkage-all` and documented edge direction semantics in `docs/graph-semantics.md`.
- Enforcing tests: `test/linkage.test.ts` (`no-raw-createNodeId`, `detector-node-linkage`, `eol-image-links-dockerfile`, `gha-links-workflow`).

### Phase R7b: Declared Edges & Selector Resolution

- Added deterministic node selector syntax `<nodeType>:<repo-relative-path>[#<label>]` and exact ID matching for `.timebomb.yml` declared edges.
- Integrated selector resolution and edge merging into Stage 5 of the analysis pipeline with confidence `declared`, fallback, and YAML source line tracking.
- Implemented diagnostic collection for unresolved endpoints, invalid kinds, ambiguity, and self-loops.
- Created `fixtures/cascade-declared` and updated `fixtures/cascade-observes` with valid selectors.
- Removed legacy unexercised `declared-edges-merged` and vacuous observes test.
- Enforcing tests: `test/declared-edges.test.ts` (`declared-edge-pipeline`, `observes-never-propagates`, `declared-bad-selector`).

### Phase R7c: Honest Confidence, Dockerfile COPY Resolution & Diagnostics

- Replaced naive build context path prefix matching in `compose.ts` with Dockerfile COPY/ADD parsing, `.dockerignore` filtering, and `module -> image` requires edges (`static-heuristic`).
- Added context-wide fallback (`static-heuristic` with `"no Dockerfile resolved; assumed full build context"`) when no Dockerfile is found.
- Tagged compose volumes mounts as `static-heuristic`.
- Added additive `diagnostics?: Diagnostic[]` to `Report` (version 1.0.0 -> 1.1.0) with backward compatibility.
- Surfaced diagnostics across emitters: JSON report (`diagnostics`), markdown (`## Diagnostics` section), and SARIF (`toolExecutionNotifications` and results).
- Documented schema version bump in `docs/schema-changes.md`.
- Enforcing tests: `test/compose-resolution.test.ts`, `test/diagnostics-and-confidence.test.ts`.

### Phase R7d: Stored Goldens, Non-Invasive Scanning & Determinism Hardening

- Removed automatic writing of `timebomb.graph.json` to scanned repository root by default; added explicit `--graph-out <path>` CLI option (Fact D8).
- Generated stored golden files (`report.json`, `graph.json`, `report.md`, `report.sarif`) for all six primary fixtures (`cascade-basic`, `cascade-optional`, `cascade-observes`, `cascade-unresolved`, `cascade-declared`, `linkage-all`).
- Created `scripts/update-goldens.mjs` and npm script `pnpm golden:update` for reproducible regeneration with pinned `--now`.
- Added `.github/CODEOWNERS` rule protecting stored goldens (`fixtures/**/expected/**`).
- Added `**/expected/**` to default ignore list so golden files never pollute repository scan results.
- Hardened cross-path determinism and ID stability tests against `cascade-basic` and `linkage-all`, including file timestamp mutation testing.
- Hardened `optional-endpoint-degraded-only` test (Fact T5), proving that endpoints in `cascade-optional` are strictly excluded from `hardReach`, present only in `degradedReach`, and that their failure-mode factor strictly lowers rank score.
- Enforced per-package NetworkGuard tests across all 14 workspace packages and apps.
- Enforcing tests: `test/goldens.test.ts`, `test/determinism.test.ts`, `test/cascade.test.ts`, `packages/core/test/walker-glob.test.ts`, and per-package `network-guard.test.ts`.

### Phase R7e: Lint Strategy, CI Hardening, and Documentation (D6, D7, D9)

- Recorded ADR 002 (`docs/decisions/002-eslint-setup.md`) evaluating and adopting Option 2 (TypeScript strict mode compiler verification + Prettier + invariant test gates, avoiding heavy ESLint dependency bloat).
- Updated `.github/workflows/ci.yml` with:
  - Wall-clock prohibition grep extended to audit `apps/*/src/**` as well as `packages/*/src/**`.
  - Dirty working tree check after build (`git diff --exit-code`).
  - Automated fixture goldens diff verification gate (`pnpm golden:update && git diff --exit-code fixtures/`).
- Authored `docs/required-checks.md` detailing all required CI status checks, local reproduction commands, and branch protection policies.
- Cleaned up `docs/status.md` WP2 description to accurately reflect line-based heuristic scanners per ADR 001.
- Updated `AGENTS.md` operational guide with `golden:update` and integration test commands.
- Enforcing tests: `test/ci-gates.test.ts` (`wall-clock-grep-covers-apps`, `ci-required-checks-listed`).

### Phase R8a: Lint Honesty and Script Naming Correction (V1, V6)

- Adopted ADR 003 superseding ADR 002: renamed nominal `lint` scripts to `typecheck:strict` across all 14 packages and root `package.json`.
- Removed misleading "Lint" steps and claims from `.github/workflows/ci.yml`, `AGENTS.md`, `CONTRIBUTING.md`, `docs/PLAN.md`, and `docs/required-checks.md`.
- Fixed markdown table formatting in `docs/required-checks.md` by moving unescaped multi-pipe commands out of table cells.
- Renamed and enhanced test `wall-clock-grep-covers-apps` and added `required-checks-table-wellformed`.
- Enforcing tests: `test/ci-gates.test.ts` (`wall-clock-grep-covers-apps`, `required-checks-table-wellformed`, `ci-required-checks-listed`).

### Phase R8b: Test Identity and Reach Definition (V2, V4, V7)

- Updated `test/linkage.test.ts` to parse files with `{ relativePath: f.relativePath }` matching the pipeline, eliminating drive-letter paths in node ID generation. Added `linkage-ids-are-relative` acceptance test (V2).
- Confirmed that `calculateImpact` and `reverseTraverse` in `@rehan-shashi/timebomb-graph` strictly exclude the detonated origin node from `hardReach` and `degradedReach` (V4 recorded as "not reproduced"; fixed misleading comment in `test/cascade.test.ts`).
- Added test `reach-excludes-origin` to `@rehan-shashi/timebomb-graph` and documented the formal reach contract in `docs/graph-semantics.md`.
- Verified and enforced 5-point network guard test suite across all 14 workspace packages and apps (`fetch`, `http.request`, `net.connect`, `dns.lookup`, `child_process.spawn`).
- Added `schema-1.0-compat` test validating stored schema 1.0.0 fixture against current schema 1.1.0 validators.
- Enforcing tests: `test/linkage.test.ts` (`linkage-ids-are-relative`), `packages/graph/test/graph.test.ts` (`reach-excludes-origin`), `test/cascade.test.ts` (`optional-endpoint-degraded-only`), per-package `network-guard.test.ts`, `test/diagnostics-and-confidence.test.ts` (`schema-1.0-compat`).

### Phase R8c: Report Rendering and Markdown Robustness (V5)

- Confirmed Fact V5: Urgency table in markdown report rendered double bold `****EXPIRED (-224d)****`, and multi-line evidence snippets lacked 4-space indentation under list items.
- Fixed `packages/report/src/markdown.ts`:
  - Formatted days remaining once in time-urgency table without double nesting `**...**`.
  - Emitted multi-line evidence snippets with 4-space indentation across all snippet lines under the list item, escaping internal triple backticks.
  - Escaped pipes (`\|`) across all markdown table cells to prevent table column delimiter distortion.
- Regenerated stored fixture goldens with `pnpm golden:update`, verifying that only formatting differences occurred.
- Enforcing tests: `packages/report/test/report.test.ts` (`markdown-no-double-bold`, `markdown-multiline-snippet-wellformed`, `markdown-table-cells-escape-pipes`), `test/goldens.test.ts`.

### Phase R8d: Golden Governance and Human Setup State (V3)

- Confirmed Fact V3: CI "Fixture Goldens Gate" catches un-regenerated goldens, but cannot verify whether human branch protection or CODEOWNERS reviews are enforced on GitHub without admin setup.
- Documented "Human Setup & Governance Prerequisites" in `docs/required-checks.md` with unchecked checkboxes for org/repo administration.
- Documented golden change requirements and workflow in `CONTRIBUTING.md` and `AGENTS.md`.
- Added `.github/PULL_REQUEST_TEMPLATE.md` with PR description requirements, core product invariant checklists (DET-1, NET-1, EVID-1, CONF-1, LOWER-1, EXEC-1, Clock), and a mandatory "Golden changes" section.
- Added automated CI step "Golden Changes PR Description Governance" in `.github/workflows/ci.yml` reading `GITHUB_EVENT_PATH` with `jq` to enforce that any PR modifying `fixtures/**/expected/**` contains a `Golden changes` section.
- Enforcing tests: `test/ci-gates.test.ts` (`pr-template-has-golden-section`, `ci-golden-governance-step-present`).

### Phase R9a: Codepoint Comparator and Elimination of localeCompare (W3)

- Confirmed Fact W3: Shipped code contained 18 calls to `localeCompare` across 6 packages (`cli`, `core`, `detectors`, `extractors`, `graph`, `report`, `scoring`), risking locale-dependent ICU divergence under different OS platforms and system locales (DET-1).
- Implemented `compareCodepoints(a, b)` in `@rehan-shashi/timebomb-schema` (and re-exported from `@rehan-shashi/timebomb-core`) using deterministic Unicode binary codepoint ordering (`a < b ? -1 : a > b ? 1 : 0`).
- Replaced all 18 occurrences in shipped source and 2 test call sites with `compareCodepoints`.
- Added automated determinism gate `no-localeCompare-in-shipped-source` in `test/determinism.test.ts` scanning `packages/*/src/**` and `apps/*/src/**` to permanently ban `localeCompare` in shipped code.
- Verified that stored goldens in `fixtures/**/expected/**` remained 100% byte-identical.
- Enforcing tests: `test/determinism.test.ts` (`no-localeCompare-in-shipped-source`), `test/goldens.test.ts`.

### Phase R9b: Fail-Closed Golden Governance and Content Verification (W1, W2)

- Confirmed Defect W1: CI step previously used shallow checkout and swallowed diff errors with `2>/dev/null || true`, allowing it to fail open if the git merge base was missing.
- Confirmed Defect W2: The CI step checked merely for the presence of the string `"Golden changes"`, which was satisfied by the placeholder heading from `PULL_REQUEST_TEMPLATE.md` itself without real justification.
- Fixed `.github/workflows/ci.yml`:
  - Enforced `fetch-depth: 0` on checkout steps to ensure full git history and valid merge bases.
  - Eliminated `2>/dev/null` and error-swallowing `|| true` on `git diff`.
  - Added strict Node validator that parses text under `## Golden changes`, strips HTML comments, and rejects empty explanations or placeholder `"None"` when goldens have changed.
- Enforcing tests: `test/ci-gates.test.ts` (`ci-fetch-depth-zero`, `ci-golden-governance-fail-closed`, `pr-golden-body-content-check`).

### Phase R9c: Deep Safety and Cross-TZ/Locale Verification (W5)

- Added deep safety boundary tests (`test/safety.test.ts`):
  - `safety-symlink-outside-root`: rejects symlinks pointing outside repository root with structured skip reason `symlink_outside_root`.
  - `safety-oversized-file`: skips files exceeding `maxFileSizeKb` (2MB payload) with `size_exceeded`.
  - `safety-binary-file`: skips binary files containing null bytes (`0x00`) with `binary_file`.
  - `safety-10k-line-dockerfile`: parses and extracts 10,000-line Dockerfile within budget (< 5s).
  - `safety-100k-char-regex-bait`: parses and runs detectors on 100,000-character line without ReDoS (< 15s).
- Added multi-TZ and multi-locale determinism verification (`test/determinism.test.ts`):
  - `determinism-tz-locale`: executes scans under diverse timezones (`Asia/Kolkata`, `America/Los_Angeles`, `Europe/Istanbul`) and locales (`C`, `en_US.UTF-8`, Turkish `tr_TR.UTF-8`), verifying byte-identical JSON, Markdown, SARIF, and graph outputs.
- Enforcing tests: `test/safety.test.ts`, `test/determinism.test.ts` (`determinism-tz-locale`).

### Phase R9d: Final End-to-End Verification & Real Recorded Runs (W4)

- Addressed Defect W4: Substituted hollow claims with real execution logs across a 7-point verification suite.
- Point 1: Executed full gate pipeline (`pnpm install --frozen-lockfile`, `pnpm build`, `pnpm typecheck`, `pnpm typecheck:strict`, `pnpm format:check`, `pnpm test`, `npx vitest run test/`).
- Point 2: Regenerated goldens with `pnpm golden:update` and proved zero-diff with `git diff --exit-code fixtures/`.
- Point 3: Verified cross-path and cross-TZ/locale determinism with pinned clock `--now`.
- Point 4: Ran full CLI walkthrough on `cascade-basic` (`scan`, `explain`, `whatif`, `why-critical`, `chokepoints`, `diff`) capturing real terminal output.
- Point 5: Performed double self-scan from root checkout and temp directory, proving byte-identical report JSON (`60,181` bytes), Markdown (`31,780` bytes), and SARIF (`32,284` bytes).
- Point 6: Tested adversarial stress repository (nested dirs, null bytes, oversized payloads, 10k lines, ReDoS bait, broken YAML) completing in 1.7s (< 60s cap).
- Point 7: Audited network isolation under `test/network-guard.ts` with 70/70 negative security tests passed across all 14 workspace packages.
- Authored comprehensive verification log in `docs/verification-log.md` and updated `docs/status.md`.
- Enforcing tests: `docs/verification-log.md`, `test/determinism.test.ts`, `network-guard.test.ts`.
