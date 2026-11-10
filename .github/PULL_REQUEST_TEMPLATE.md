## Description

<!-- Provide a brief summary of changes introduced in this PR. -->

## Invariant Checklist

Every contribution and PR must preserve all six product invariants without exception:

- [ ] **DET-1 (Determinism)**: Identical repo content + identical `--now` produces byte-identical report JSON, graph file, SARIF, and Markdown regardless of OS or checkout path. Repo-relative paths with forward slashes.
- [ ] **NET-1 (Zero Network)**: Zero network access at scan time and throughout all unit and integration tests (`test/network-guard.ts`).
- [ ] **EVID-1 (Evidence Integrity)**: Every `Finding` and every `Edge` carries a repo-relative file and a positive line range (`startLine`, `endLine`). No synthetic or unanchored evidence.
- [ ] **CONF-1 (Honest Confidence)**: Every edge and finding is tagged `static-exact`, `static-heuristic`, or `declared`. Line/regex scanning is strictly `static-heuristic`.
- [ ] **LOWER-1 (Lower-Bound Reach)**: Blast-radius reach is strictly a lower bound (`lowerBound: true`). Hard dependencies and degraded dependencies are calculated and displayed separately. Non-blocking `observes` edges never propagate reach.
- [ ] **EXEC-1 (Zero Execution)**: Scanned repository code is never executed, eval'd, or spawned in subprocesses.
- [ ] **Clock Invariant**: All timestamps and elapsed time calculations exclusively use injected `TimebombClock` (`context.clock`). No un-injected wall-clock calls (`Date.now()`, zero-argument `new Date()`).

## Golden changes

<!--
If this pull request modifies stored golden fixtures under fixtures/**/expected/**:
1. Explain the rationale for the change (e.g., intentional detector addition or emitter fix).
2. List the affected fixtures.
3. Confirm goldens were generated via `pnpm golden:update` and inspected with `git diff fixtures/`.
4. Changes to golden files require approval from @timebomb/maintainers (enforced via .github/CODEOWNERS).

If no goldens are modified, state "None".
-->

None.
