# Frequently Asked Questions (FAQ)

## Does Timebomb connect to the internet during scans?

**No.** By invariant (`NET-1`), Timebomb performs zero network requests during scanning or testing. Runtime and base-image EOL dates and GitHub Action deprecations come strictly from vendored snapshots shipped inside `@rehan-shashi/timebomb-eol-data`.

## Why must I pass `--now` for reproducible CI scans?

Timebomb forbids wall-clock calls (`Date.now()`, `new Date()`) across shipped scanner code. Passing `--now <ISO-8601>` ensures `daysRemaining`, severity bands, and reports are byte-identical across runs, timezones, and machines (`DET-1`). When omitted in the CLI, `--now` must either be supplied explicitly or defaults only via the top-level CLI boundary clock.

## Why is module reach file-granular instead of function-granular?

Per [ADR 007](decisions/007-parsing-and-module-reach.md) and [Known Limitations](limitations.md), Timebomb computes reach at **module/file granularity** (`hard` vs `optional` fallback-tagged imports) rather than full inter-procedural AST call graphs. Every edge derived from code scanning is explicitly tagged `static-heuristic`, and reported reach is always a lower bound (`lowerBound: true`).

## Can I write custom JavaScript detector plugins in `.timebomb.yml`?

**No.** Per [ADR 011](decisions/011-plugin-policy-0x.md), Timebomb does not load external executable plugins in `0.x` to protect `EXEC-1` (zero scanned code execution) and `DET-1`. Use `declaredEdges` in `.timebomb.yml` to declare architecture edges, and `waivers` or `--baseline` for custom suppression policies.

## Does Timebomb collect telemetry?

**No.** Timebomb sends zero analytics, error reports, or telemetry. See [Privacy Policy](../policies/PRIVACY.md).
