# Required Checks and CI Quality Gates

This document outlines the required CI status checks, local reproduction commands, and branch protection policies for the Timebomb repository.

## 1. Required CI Gates Matrix

All pull requests targeting `main` must pass the following automated GitHub Actions workflows:

| Gate Name / Job            | Command / Step                                                           | Purpose                                                                                     | Invariant Enforced                                                     |
| -------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Build**                  | `pnpm build` (`turbo run build`)                                         | Compiles all 14 workspace packages with TypeScript (`tsc -b`)                               | Pure compilation                                                       |
| **Clean Tree Check**       | `git diff --exit-code`                                                   | Ensures compilation generates no untracked or modified artifacts outside `dist/`            | Build hygiene                                                          |
| **Typecheck**              | `pnpm typecheck` (`turbo run typecheck`)                                 | Strict TypeScript typecheck across all workspaces                                           | Strict types                                                           |
| **Lint**                   | `pnpm lint` (`turbo run lint`)                                           | Verifies strict compiler compliance (`tsc --noEmit`) across packages                        | ADR 002                                                                |
| **Format Check**           | `pnpm format:check`                                                      | Verifies Prettier compliance across all TS, JS, JSON, MD, and YAML files                    | Code style                                                             |
| **Unit & Workspace Tests** | `pnpm test` (`turbo run test`)                                           | Executes Vitest suites in all 14 workspaces with `network-guard.ts` active                  | NET-1, EXEC-1                                                          |
| **Root Integration Tests** | `npx vitest run test/`                                                   | End-to-end cascade, determinism, confidence, linkage, and declared edges                    | EVID-1, LOWER-1                                                        |
| **Fixture Goldens Gate**   | `npx vitest run test/goldens.test.ts` & `git diff --exit-code fixtures/` | Ensures scan outputs match stored goldens byte-for-byte with zero drift                     | DET-1                                                                  |
| **Dependency Cycle Check** | `npx vitest run test/dependency-cycle.test.ts`                           | Validates unidirectional topological dependencies between packages                          | Architecture                                                           |
| **Wall-Clock Audit**       | `git grep -n -E '\bDate\.now\(\)                                         | \bnew Date\(\)' -- 'packages/_/src/\**' 'apps/_/src/**'`                                    | Prohibits un-injected wall clock usage in shipped package and app code | Clock Invariant |
| **Cross-Path Determinism** | `npx vitest run test/determinism.test.ts`                                | Verifies byte-identical output across distinct checkout directories and timestamp mutations | DET-1                                                                  |

## 2. Local Reproduction Commands

Run these five gates locally before pushing changes or opening a pull request:

```bash
# 1. Full monorepo build
pnpm build

# 2. Typecheck across all workspaces
pnpm typecheck

# 3. Lint verification
pnpm lint

# 4. Code formatting check
pnpm format:check

# 5. Full test suite (zero network enforced)
pnpm test
npx vitest run test/
```

To regenerate or verify stored goldens:

```bash
pnpm golden:update
git diff --exit-code fixtures/
```

To audit wall-clock calls across shipped code:

```bash
# Must return zero matches
git grep -n -E '\bDate\.now\(\)|\bnew Date\(\)' -- 'packages/*/src/**' 'apps/*/src/**' ':!packages/core/src/clock.ts'
```

## 3. GitHub Branch Protection Configuration

The `main` branch is protected by GitHub branch protection settings:

- **Require a pull request before merging** (minimum 1 approving review).
- **Require status checks to pass before merging**:
  - `Build, Lint & Typecheck (20.x)`
  - `Build, Lint & Typecheck (22.x)`
  - `Cross-Path Determinism & Architecture Gate`
- **Require branches to be up to date before merging**.
- **Require CODEOWNERS review for protected paths** (specifically `fixtures/**/expected/**` via `.github/CODEOWNERS`).
- **Do not allow bypassing the above settings**.
