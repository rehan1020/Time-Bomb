# Timebomb Architecture

Timebomb is structured as a unidirectional pnpm monorepo of TypeScript ESM packages (`packages/*`) and deployment adapters (`apps/*`). Every cross-package dependency edge is verified acyclic in CI (`test/dependency-cycle.test.ts`).

## 1. Pipeline Stages (`@rehan-shashi/timebomb`)

1. **Deterministic File Walker (`@rehan-shashi/timebomb-core`)**: Walks the target repository iteratively (FIFO/symlink/size-cap/work-budget safe), canonicalizes paths to repo-relative POSIX NFC form, skips ignored/binary/oversized files with deterministic diagnostics, and sorts files by UTF-16 codepoints (`compareCodepoints`).
2. **Line & Structured Parsers (`@rehan-shashi/timebomb-parsers`)**: Reads bounded UTF-8 text (`maxLineLength` default `20,000` chars for line scanners, with `LINE_TOO_LONG` diagnostics), parses YAML safely (`yaml` with alias/node budgets and real line ranges per [ADR 001](decisions/001-parser-architecture.md)), and parses JSON safely with key/line spans ([ADR 007](decisions/007-parsing-and-module-reach.md)). Optional worker-thread/disk cache acceleration never alters output order or contents ([ADR 008](decisions/008-parse-cache.md)).
3. **Topology Extractors (`@rehan-shashi/timebomb-extractors`)**: Derives infrastructure and module dependency edges (`docker`, `compose`, `helm-k8s`, `ci`, `env`, `entrypoints`, `imports`, and user-configured `declaredEdges`). Edge direction is strictly `X -> Y` meaning **"`X` requires `Y`"** ([Graph Semantics](graph-semantics.md)).
4. **Pure Temporal Detectors (`@rehan-shashi/timebomb-detectors`)**: Evaluates `ALL_DETECTORS` against parsed files using strictly the injected `TimebombClock` (`--now`), tagging every finding with `exact` or `heuristic` confidence (`CONF-1`) and repo-relative file + line range evidence (`EVID-1`).
5. **Graph Linkage & Impact Propagation (`@rehan-shashi/timebomb-graph`)**: Links findings to extractor nodes via centralized canonical ID helpers (`@rehan-shashi/timebomb-schema`), merges `declaredEdges`, runs two-pass memoized reverse traversal + Tarjan SCCs + Cooper-Harvey-Kennedy reverse dominators, separating hard `requires` reach from degraded `optional` reach while blocking propagation across `observes` edges (`LOWER-1`).
6. **Integer Fixed-Point Scoring (`@rehan-shashi/timebomb-scoring`)**: Ranks findings and dominator chokepoints using strictly integer basis-point arithmetic (`DET-3`; zero transcendental floating-point math).
7. **Redaction & Emitters (`@rehan-shashi/timebomb-redact`, `@rehan-shashi/timebomb-report`, `@rehan-shashi/timebomb-card`)**: Strips private keys/JWTs/tokens (`SEC-1`) and neutralizes terminal/Markdown/HTML/SVG/SARIF injection (`SAFE-1`) prior to deterministic `stableStringify` emission.

## 2. Package Map

- `packages/schema`: Domain schemas (`ReportSchema` `1.0.0`–`1.7.0`), canonical ID helpers, `compareCodepoints`, `stableStringify`
- `packages/core`: Walker, strict config loader, `TimebombClock`, inline/baseline waiver parser, parse cache
- `packages/parsers`: Bounded line scanners, YAML/JSON structured helpers
- `packages/eol-data`: Vendored offline EOL snapshot & staleness rules
- `packages/detectors`: Pure temporal failure detectors (`TB-*`)
- `packages/extractors`: Static topology extractors + `declaredEdges` resolver
- `packages/graph`: `GraphStore`, reverse BFS, SCCs, dominator chokepoints
- `packages/scoring`: Integer criticality & SPOF ranker
- `packages/redact`: Secret scrubbing and sink sanitization
- `packages/report`: Deterministic JSON, Markdown, HTML, and SARIF emitters
- `packages/card`: SVG blast-radius card renderer
- `packages/cli`: CLI entrypoint and multi-stage scan/diff/whatif orchestrator
- `packages/action`: Fork-safe GitHub Action wrapper (`SEC-2`, [ADR 009](decisions/009-git-isolation-sec2.md))
- `apps/edge`, `apps/web`: Precomputed read-only showcase viewer & badge service ([ADR 010](decisions/010-web-edge-architecture.md))
