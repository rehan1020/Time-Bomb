# ADR 003: Script Naming Correction and Removal of Nominal "Lint" Label

## Status

Accepted (Supersedes ADR 002)

## Context

In ADR 002, we declined to install ESLint + typescript-eslint to avoid supply-chain bloat and preserve zero-network and fast CI discipline, retaining `tsc --noEmit` under the script name `"lint"`.

However, an audit of the repository (Fact V1) recognized that designating `tsc --noEmit` as `"lint"` misrepresents what actually executes. No AST linter or stylistic linting rules were active under that command; it was solely running the TypeScript compiler. Furthermore, tests like `lint-bans-wallclock` were auditing source files and CI configs via grep rather than executing a linter.

## Decision

We adopt honest naming and eliminate the `"lint"` label entirely:

1. **Script Rename**: All workspace `package.json` files and the root `package.json` rename the `tsc --noEmit` task to `"typecheck:strict"`.
2. **Removal of "Lint" Step in CI**: In `.github/workflows/ci.yml`, the redundant `"Lint"` step is removed. The job is accurately named `Build, Typecheck & Format Check`.
3. **Documentation Alignment**: `AGENTS.md`, `CONTRIBUTING.md`, `docs/PLAN.md`, and `docs/required-checks.md` remove all references to `pnpm lint`.
4. **Test Clarification**: The test `lint-bans-wallclock` in `test/ci-gates.test.ts` is renamed to `wall-clock-grep-covers-apps` to reflect its true function: verifying the wall-clock ban via static regex scanning.

## Consequences

- Product contract and operational guides strictly reflect reality: zero nominal or misleading "lint" claims.
- TypeScript compiler verification is invoked under `pnpm typecheck` / `pnpm typecheck:strict`.
- Prettier (`pnpm format:check`) continues to enforce formatting and style.
- Architectural and domain invariant gates (wall-clock prohibition, zero network, dependency cycles, determinism) remain enforced via deterministic automated tests.
