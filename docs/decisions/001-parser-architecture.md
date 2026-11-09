# ADR 001: Parser Engine Architecture — Option B (Line-Based Scanners with Honest Confidence)

## Status

Accepted

## Context

During the hardening audit of the Timebomb monorepo, audit fact F6 revealed that `web-tree-sitter` was listed as a runtime dependency in `packages/parsers/package.json` but was never actually imported or initialized. Instead, the language parsers (`code.ts`, `python.ts`, `dockerfile.ts`) were implemented as line-based string and regex scanners while presenting an AST interface (`AstNode`).

Furthermore, several extractors (`docker`, `entrypoints`, `env`, `imports`) and detectors (`tb-cron-001`, `tb-todo-001`) tagged regex-derived edges and findings as `static-exact` or `exact`, violating product invariant **CONF-1** ("every edge and finding is tagged static-exact | static-heuristic | declared; anything derived from regex or line matching is static-heuristic").

Two architectural paths were evaluated:

- **Option A**: Implement full WASM `web-tree-sitter` across TypeScript, JavaScript, Python, YAML, and Dockerfile with vendored WASM binaries, runtime grammar compilation, per-file execution budgets, and content-hash caching.
- **Option B**: Formally adopt line-based scanners, remove the unused `web-tree-sitter` dependency, enforce honest `static-heuristic` / `heuristic` confidence tagging across all regex-derived findings and edges, and file a tracked follow-up for Option A.

## Decision

We select **Option B**:

1. Remove `web-tree-sitter` from `packages/parsers/package.json` dependencies to eliminate dead bloat and prevent false expectations of WASM runtime execution.
2. Maintain the lightweight, zero-dependency line-based scanner layer with defensive handling of line endings (CRLF normalization), comments, and malformed inputs.
3. Enforce **CONF-1** strictly:
   - All regex/line-derived edges (`docker` FROM/COPY, `entrypoints` route matches, `env` variable reads, `imports` module references) MUST be tagged `static-heuristic`.
   - Only genuinely structured AST parsers (`yaml` via `parseDocument` / `parseAllDocuments`, `json` via `JSON.parse`, and `node:crypto` `X509Certificate`) may emit `static-exact` edges or `exact` findings.
   - Detectors relying on regex line matching (`TB-CRON-001`, `TB-TODO-001`, `TB-DATE-001`, `TB-DST-001`, `TB-KEY-001`, `TB-LEAP-001`, `TB-LICENSE-001`, `TB-Y2038-001`) MUST declare `defaultConfidence: 'heuristic'`.
4. File a tracked follow-up issue for Option A (WASM Tree-sitter migration).

## Consequences

- **Positive**: Zero native binary dependencies, zero WASM initialization overhead, fast startup and execution time, and honest confidence labeling that never misleads users about static extraction precision.
- **Negative**: Line-based scanners cannot resolve complex AST constructs such as dynamic computed property accesses or multi-line chained expressions.
- **Mitigation**: Timebomb's reach calculation explicitly tags all impacts with `lowerBound: true` and separates hard vs. degraded reach.

## Follow-Up Issue

- **Issue TB-FOLLOWUP-001**: Implement WASM-based Tree-sitter parsers for TypeScript/JavaScript and Python with vendored grammar WASM files, 500ms per-file timeout cap, and content-hash caching.
