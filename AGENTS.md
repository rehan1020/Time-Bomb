# Agent Operational Guide: Timebomb Monorepo

Welcome to the Timebomb monorepo. This repository contains the static analysis engine and cascade propagator for latent temporal failures.

## 1. Core Invariants (Product Contract)

Every contribution, automated edit, and pull request MUST preserve all six product invariants without exception:

| Invariant   | Name               | Guarantee                                                                                                                                                                                                                                              |
| ----------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **DET-1**   | Determinism        | Identical repo content + identical `--now` produces byte-identical report JSON, graph file, SARIF, and Markdown, regardless of directory location, OS platform, or machine environment. Paths are strictly repo-relative with forward slashes.         |
| **NET-1**   | Zero Network       | Zero network access at scan time and throughout all unit and integration tests. Enforced via `test/network-guard.ts`.                                                                                                                                  |
| **EVID-1**  | Evidence Integrity | Every `Finding` and every `Edge` carries a repo-relative file path and a positive line number (`startLine`, `endLine`). No synthetic or fabricated evidence.                                                                                           |
| **CONF-1**  | Honest Confidence  | Every edge and finding is tagged `static-exact`, `static-heuristic`, or `declared`. Anything derived from regex or string line scanning is strictly `static-heuristic`. Only structured parses (`yaml`, `json`, `X509Certificate`) are `static-exact`. |
| **LOWER-1** | Lower-Bound Reach  | Blast-radius reach is strictly a lower bound (`lowerBound: true`). Hard dependencies and degraded dependencies are calculated and displayed separately. Non-blocking `observes` dependencies never propagate reach.                                    |
| **EXEC-1**  | Zero Execution     | Timebomb is a pure static analyzer. Scanned repository code is never executed, eval'd, or spawned in subprocesses.                                                                                                                                     |

### Clock Invariant

All timestamps and elapsed time calculations MUST use the injected clock (`TimebombClock` from `@rehan-shashi/timebomb-core`).
Forbidden in shipped code: `Date.now()`, `new Date()` (with zero arguments), `performance.now()` for domain logic. The only sanctioned clock source is `context.clock`.

---

## 2. Monorepo Structure

```
packages/
  ├── schema/       # Domain types, Zod validators, and canonical node/edge/finding ID helpers
  ├── core/         # Deterministic walker, injected TimebombClock, and config loader
  ├── parsers/      # Lightweight line-based language scanners and parser cache
  ├── detectors/    # Pure temporal failure detectors (TB-CERT, TB-EOL, TB-CRON, etc.)
  ├── extractors/   # Dependency and topology extractors (docker, compose, helm, imports, env)
  ├── graph/        # GraphStore, reach propagation, reverse traversal, chokepoints
  ├── scoring/      # Criticality scoring, rank model, failure-mode weighting
  ├── report/       # Report emitters (JSON, Markdown, SARIF)
  ├── card/         # Visual blast-radius card renderer
  ├── cli/          # CLI commands (scan, whatif, explain, why-critical, chokepoints, diff)
  └── action/       # GitHub Action entrypoint
```

---

## 3. Standard Quality Gates

Before committing any change, ensure all standard gates pass cleanly:

```bash
pnpm build            # Compiles all 14 workspace packages (tsc -b)
pnpm typecheck        # Strict TypeScript type check across monorepo
pnpm format:check     # Prettier formatting verification
pnpm test             # Full Vitest suite with network guard active
npx vitest run test/  # Root integration, determinism, and golden tests
```

To update stored test goldens after intentional schema or emitter changes:

```bash
pnpm golden:update    # Regenerates stored fixture goldens with pinned clock
```

---

## 4. Golden Fixture Governance

Stored golden files (`fixtures/**/expected/**`) are protected by `.github/CODEOWNERS`:

- When an intentional detector, schema, or report formatting change modifies golden output, regenerate using `pnpm golden:update`. Never edit goldens by hand.
- Any PR that modifies files under `fixtures/**/expected/**` MUST contain a `## Golden changes` section in the PR description detailing what changed and why.
- Golden changes require code-owner review and approval from `@timebomb/maintainers`.
