# Required Checks and CI Quality Gates

This document outlines the required CI status checks, local reproduction commands, and branch protection policies for the Timebomb repository.

## 1. Required CI Gates Matrix

All pull requests targeting `main` must pass the following automated GitHub Actions workflows:

| Gate Name / Job                | Command / Step                                                            | Purpose                                                                                        | Invariant Enforced |
| ------------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------ |
| **Build**                      | `pnpm build` (`turbo run build`)                                          | Compiles all 14 workspace packages with TypeScript (`tsc -b`)                                  | Pure compilation   |
| **Clean Tree Check**           | `git diff --exit-code`                                                    | Ensures compilation generates no untracked or modified artifacts outside `dist/`               | Build hygiene      |
| **Typecheck**                  | `pnpm typecheck` (`turbo run typecheck`)                                  | Strict TypeScript typecheck across all workspaces                                              | Strict types       |
| **Format Check**               | `pnpm format:check`                                                       | Verifies Prettier compliance across all TS, JS, JSON, MD, and YAML files                       | Code style         |
| **Unit & Workspace Tests**     | `pnpm test` (`turbo run test`)                                            | Executes Vitest suites in all 14 workspaces with `network-guard.ts` active                     | NET-1, EXEC-1      |
| **Root Integration Tests**     | `npx vitest run test/`                                                    | End-to-end cascade, determinism, confidence, linkage, and declared edges                       | EVID-1, LOWER-1    |
| **Fixture Goldens Gate**       | `npx vitest run test/goldens.test.ts` & `git diff --exit-code fixtures/`  | Ensures scan outputs match stored goldens byte-for-byte with zero drift                        | DET-1              |
| **Dependency Cycle Check**     | `npx vitest run test/dependency-cycle.test.ts`                            | Validates unidirectional topological dependencies between packages                             | Architecture       |
| **Wall-Clock Audit**           | `git grep` audit (see command below)                                      | Prohibits un-injected wall clock usage in shipped package and app code                         | Clock Invariant    |
| **Cross-Path Determinism**     | `npx vitest run test/determinism.test.ts`                                 | Verifies byte-identical output across distinct checkout directories and timestamp mutations    | DET-1              |
| **Process-Launch Matrix**      | `node scripts/determinism-hashes.mjs`                                     | Multi-environment process-launch hash validation against stored goldens                        | DET-1              |
| **Cross-OS Matrix**            | `determinism-cross-os` (ubuntu, windows, macos x Node 20.x, 22.x)         | Verifies byte-identical hashes across OSes and Node versions                                   | PORT-1, DET-1      |
| **Network-Denied Scan**        | `sudo unshare -n` execution of `scripts/net-isolation-probe.mjs` and scan | Validates zero-network execution in an isolated Linux network namespace                        | NET-1              |
| **Pack Smoke & Supply Chain**  | `pack-smoke` (`ubuntu, windows, macos` x Node `20.x, 22.x`)               | Validates `.npmrc`, license allowlist, pack `files` whitelist, `pack-smoke.mjs`, and doc links | COMPAT-1, DET-1    |
| **Cross-OS Unit & E2E Matrix** | `unit-cross-os` (`ubuntu, windows, macos` x Node `20.x, 22.x`)            | Executes full workspace & root integration tests across target OSes and Node LTS legs          | PORT-1, DET-1      |
| **Nightly Quality Suite**      | `nightly.yml` (schedule + manual dispatch)                                | Benchmarks, mutation sanity (`mutation-sanity.mjs`), doc links, and self-scan artifact         | DET-2              |

## 2. Local Reproduction Commands

Run these core gates locally before pushing changes or opening a pull request:

```bash
# 1. Full monorepo build
pnpm build

# 2. Typecheck across all workspaces
pnpm typecheck

# 3. Code formatting check
pnpm format:check

# 4. Full test suite (zero network enforced)
pnpm test
npx vitest run test/
```

To regenerate or verify stored goldens:

```bash
pnpm golden:update
git diff --exit-code fixtures/
```

To run process-launch determinism validation locally:

```bash
node scripts/determinism-hashes.mjs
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
  - `Build, Typecheck & Format Check (20.x)`
  - `Build, Typecheck & Format Check (22.x)`
  - `Cross-Path Determinism & Architecture Gate`
  - `Process-Launch Determinism (Asia/Kolkata, C)`
  - `Process-Launch Determinism (America/Los_Angeles, en_US.UTF-8)`
  - `Process-Launch Determinism (Europe/Istanbul, tr_TR.UTF-8)`
  - `Process-Launch Determinism (UTC, de_DE.UTF-8)`
  - `Compare Process-Launch Determinism Artifacts & Goldens`
  - `Network-Denied Execution Gate (unshare -n)`
- **Require branches to be up to date before merging**.
- **Require CODEOWNERS review for protected paths** (specifically `fixtures/**/expected/**` via `.github/CODEOWNERS`).
- **Do not allow bypassing the above settings**.

## 4. Human Setup & Governance Prerequisites

The following organization and repository administration actions require human administrator permissions and cannot be verified or enforced strictly from within repository code:

- [ ] Create the GitHub team `@timebomb/maintainers` in the organization.
- [ ] Configure branch protection rules on branch `main` in repository settings.
- [ ] Add required status checks matching CI workflow jobs:
  - [ ] `Build, Typecheck & Format Check (20.x)`
  - [ ] `Build, Typecheck & Format Check (22.x)`
  - [ ] `Cross-Path Determinism & Architecture Gate`
  - [ ] `Process-Launch Determinism (Asia/Kolkata, C)`
  - [ ] `Process-Launch Determinism (America/Los_Angeles, en_US.UTF-8)`
  - [ ] `Process-Launch Determinism (Europe/Istanbul, tr_TR.UTF-8)`
  - [ ] `Process-Launch Determinism (UTC, de_DE.UTF-8)`
  - [ ] `Compare Process-Launch Determinism Artifacts & Goldens`
  - [ ] `Network-Denied Execution Gate (unshare -n)`
- [ ] Enable "Require review from Code Owners" for paths covered by `.github/CODEOWNERS` (`fixtures/**/expected/**`).
- [ ] Require branches to be up to date before merging and disallow bypassing branch protection.
