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

- Centralized canonical Node ID helpers in `@timebomb/schema`.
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

- Decouple time urgency from numeric rank: time is solely a secondary sort axis (`daysRemaining` ascending).
- Redefine multi-factor rank model: Reach (hard vs degraded weight), Criticality (env + entrypoint), and FailureMode (path edge kinds).
