# Timebomb Scale, Memory & Performance Budgets

Documented operational envelope, truncation order, and synthetic benchmark targets (Phase R19 / DET-2).

## 1. Maximum Supported Repository Envelope

Timebomb operates within default Node.js heap limits using deterministic work budgets rather than wall-clock deadlines (`DET-2`):

| Resource Bound               | Default Limit                                             | Overflow Behavior                                                                          |
| ---------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Files walked                 | `10,000` (`limits.maxFiles`)                              | Deterministic sorted truncation + `MAX_FILES_TRUNCATED` + `report.incomplete = true`       |
| Individual file size         | `1,024 KB` (`limits.maxFileSizeKb`)                       | Skipped cleanly + diagnostic                                                               |
| Repository byte budget       | `50 MB` (`limits.maxTotalBytes`)                          | Deterministic skip + `TOTAL_BYTES_EXCEEDED` + `report.incomplete = true`                   |
| Line length (regex scanners) | `20,000` chars (`limits.maxLineLength`)                   | Line skipped + `LINE_TOO_LONG` diagnostic                                                  |
| Graph size                   | `100,000` nodes / `250,000` edges                         | Codepoint-sorted deterministic truncation + `GRAPH_TRUNCATED` + `report.incomplete = true` |
| Reverse traversal steps      | `500,000` steps per query (`DEFAULT_MAX_TRAVERSAL_STEPS`) | Bounded termination + `truncated` flag                                                     |
| Markdown report size         | `1 MB` (`maxBytes`)                                       | Header/summary preserved, trailing body truncated with explicit notice                     |
| SARIF results count          | `5,000` results (`maxResults`)                            | Deterministically capped (sorted by severity/ID) + `SARIF_RESULTS_TRUNCATED` notification  |

## 2. Incomplete Report & Gate Semantics

Whenever `MAX_FILES_TRUNCATED`, `TOTAL_BYTES_EXCEEDED`, `GRAPH_TRUNCATED`, or `WORKER_FAILURE` occurs:

- `report.incomplete` is set to `true` and `report.incompleteReasons` lists every triggering code sorted lexicographically.
- Both Markdown and SARIF emit prominent incomplete-scan warnings (`executionSuccessful: false` in SARIF invocations).
- Running CLI `scan --fail-on-incomplete` returns **exit code `5`** so truncated scans can never silently satisfy clean CI gates.

## 3. Graph File Streaming & Memory Safety

For `100k+` node graphs (`--graph-out`), `writeGraphStreaming` (`@rehan-shashi/timebomb-graph`) writes atomically via stream backpressure in O(1) extra serialization memory while remaining byte-identical to `stableStringify(graph, 2)`.

## 4. Synthetic Benchmark Suite & Regression Gate

Run `pnpm benchmark` (quick validation) or `node ./scripts/benchmark.mjs --full --check` (full scale + nightly regression check against `fixtures/benchmark-baseline.json`).

Hostile & scale profiles exercised:

1. Dense file counts (`1,000` / `10,000` / `50,000` synthetic modules) and LOC tiers (`10k` / `100k` / `1M` LOC).
2. `50,000`-node fan-in hub reverse traversal & dominator chokepoint computation.
3. Huge single YAML file within size cap (`4,000`+ keys / aliases within budget).
4. Deep import chains (`500` files linear depth) and large route table (`10,000`–`100,000` endpoint expressions).
5. Pathological glob stress trees.

Stored budgets in `fixtures/benchmark-baseline.json` record reference `p95Ms` and `peakRssMb` with tolerance (`toleranceMultiplier`) for the nightly CI regression gate.
