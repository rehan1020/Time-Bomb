# Contributing to Timebomb

Thank you for your interest in contributing to Timebomb! Timebomb is an open-source static analyzer that detects latent temporal failures in repositories and propagates impact through a derived dependency graph.

## Principles & Non-Negotiable Rules

1. **Safety & Read-Only Scans**:
   - The scanner **never** executes repository code.
   - The scanner **never** touches the network at scan time. All external data (EOL dates, deprecation lists) is read from vendored snapshots in `packages/eol-data`.
2. **Determinism**:
   - All time comes from the injected clock (`--now`). Never call `Date.now()` or `new Date()` outside `packages/core/clock`.
   - Output must be byte-identical for identical inputs and `--now`.
   - Sort every collection by a stable key.
3. **Evidence Requirement**:
   - Every `Finding` and every `Edge` must carry evidence (file path, line range). No evidence, no emission.
4. **Honest Reach Reporting**:
   - Reach is always reported as a lower bound (`lowerBound: true`).
   - Hard-edge reach and degraded (soft-edge) reach are always separated. Edges of kind `observes` never propagate.
5. **Detector Isolation**:
   - Detectors are pure functions of `(parsed file set, clock, config)` and perform no I/O.
   - New detector = folder + fixture + doc page + golden test.
6. **Zero Network in Tests**:
   - All tests enforce zero network calls using the test network guard.

## Development Workflow

1. **Install Dependencies**:
   ```bash
   pnpm install
   ```
2. **Build**:
   ```bash
   pnpm build
   ```
3. **Run Tests**:
   ```bash
   pnpm test
   ```
4. **Run Typecheck**:
   ```bash
   pnpm typecheck
   ```
5. **Run Formatting**:
   ```bash
   pnpm format:check
   ```

## Commit Guidelines

We enforce [Conventional Commits](https://www.conventionalcommits.org/):

- `feat(schema): add support for custom metadata`
- `fix(detector-cert): handle malformed pem headers gracefully`
- `docs(taxonomy): document TB-KEY-001 confidence semantics`
- `test(schema): add golden tests for edge fallback validation`

## Adding a Detector

1. Check `docs/taxonomy.md` and `docs/compatibility.md` to ensure the detector ID (`TB-*`) is cataloged cleanly (rule IDs are never reused).
2. Add the detector implementation in `packages/detectors/src/tb-<id>/`.
3. Add fixtures in `fixtures/tb-<id>/`:
   - At least 1 true positive
   - At least 1 near-miss false positive
   - At least 1 edge case
4. Add documentation in `docs/rules/TB-<ID>.md`.
5. Update golden outputs via `pnpm golden:update` if report output changes and verify all offline link checks (`node scripts/check-docs-links.mjs`).
6. Ensure tests pass without network access and with stable ordering.

## Golden Fixture Governance

Stored golden fixtures (`fixtures/**/expected/**`) preserve detector, graph, and report stability across the monorepo:

- When an intentional detector, schema, or report emitter change modifies golden outputs, regenerate them using `pnpm golden:update`. Never edit goldens by hand.
- Verify using `git diff fixtures/` that only intended changes occurred.
- Any pull request that modifies files under `fixtures/**/expected/**` MUST include a `## Golden changes` section in the PR description explaining the delta. CI automatically verifies the presence of this section.
- Golden changes require code-owner review and approval from `@timebomb/maintainers` (enforced via `.github/CODEOWNERS`).
