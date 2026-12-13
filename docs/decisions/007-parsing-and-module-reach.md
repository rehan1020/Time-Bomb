# ADR 007: Parsing Strategy and Permanent Module-Level Reach Semantics (Option C)

- **Status**: Accepted (reaffirms and extends ADR 001)
- **Date**: 2026-12-10
- **Phase**: R18 (Parsing and Call Graph)

## Context

Timebomb analyzes heterogeneous repositories (TypeScript, JavaScript, Python, YAML, Dockerfile, SQL, JSON, PEM/DER) under strict **DET-1/DET-2/DET-3**, **NET-1**, **EXEC-1**, and **PORT-1** invariants across Ubuntu, Windows, and macOS on Node 20/22. Phase R18 evaluated three options for TS/JS/Python parsing and reach granularity:

- **Option A (`web-tree-sitter` WASM with vendored grammars)**:
  - _Install size_: adds WASM runtime + multi-MB per-language `.wasm` grammars checked into git.
  - _Determinism & Portability_: risks WASM memory allocation traps and V8 WASM differences across Node 20/22/24 architectures (x64/arm64).
  - _Maintenance_: requires keeping native/WASM grammar ABI builds synced manually offline.
- **Option B (TypeScript Compiler API runtime dependency + Python AST parser)**:
  - _Install size_: pulls `typescript` (~25+ MB unpacked) into production runtime dependencies of `@rehan-shashi/timebomb-parsers`.
  - _Speed & Budgets_: full type-checker initialization per repo violates fast deterministic work-budget scanning on large monorepos.
- **Option C (Hardened zero-dependency in-repo scanners + explicit module-level reach)**:
  - _Install size_: **0 B** added external runtime dependencies.
  - _Determinism & Speed_: linear-time bounded line/token scanners, 100% deterministic across Node 20/22/24 and Windows/Linux/macOS, guarded by deterministic work budgets (**DET-2**).

## Decision

We select **Option C**:

1. Keep module-level reach as the permanent graph granularity for code dependencies (`endpoint -> module -> module -> asset/env/dependency`), eliminating all misleading function-level call-graph claims in documentation (`docs/limitations.md`).
2. Harden `ImportsExtractor` to handle TS/JS `tsconfig.json` `paths`/`baseUrl`, `package.json` `exports`/`imports`, workspace cross-imports, barrel `index` + `export ... from` re-exports, strict omission of `import type` / `export type`, `.d.ts` skipping, dynamic `import(expr)` / `require(var)` diagnostics, and Python relative/package `__init__.py` resolution.
3. Harden `tagEdgeFallbacks` (`fallback-tagger.ts`) so `try/catch` blocks that immediately rethrow do NOT falsely downgrade hard dependencies, while handled `try/catch`, `Promise.allSettled`/`.catch`, documented circuit-breaker/retry helpers, and feature-flag guards downgrade accurately to `optional`.
4. Count unresolved dynamic calls (`eval`, `new Function`, computed dynamic calls, `importlib`) as explicit diagnostics, keeping reach explicitly labeled `lowerBound: true`.
5. Enforce parse-error-region safety: findings in files/lines inside parse error regions are never tagged `exact` (`confidence: 'heuristic'`).

## Alternatives Rejected

- Option A (`web-tree-sitter` WASM) & Option B (TS Compiler API at runtime): rejected on install size, WASM cross-runtime operational risk, and speed/budget complexity relative to the measured precision gains of module-level static analysis.

## Risks

- Intra-file dead-branch or multi-function non-reaching imports in the same module file can over-approximate module impact (`lowerBound` still holds at symbol boundary, slightly coarser at file level); documented transparently in `docs/limitations.md`.
