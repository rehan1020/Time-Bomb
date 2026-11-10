# ADR 002: Linting Strategy and TypeScript Compiler Verification

## Status

Superseded by ADR 003: naming correction

## Context

An audit of the repository identified Fact D6: each package's `lint` script in `package.json` was defined as `tsc --noEmit`. No root ESLint configuration or ESLint dependency was installed in the repository.

We evaluated two options for linting strategy across the monorepo:

### Option 1: Install ESLint and typescript-eslint Across Monorepo

- Install `eslint`, `@typescript-eslint/parser`, `@typescript-eslint/eslint-plugin`, and shared config packages.
- Add `.eslintrc.cjs` or `eslint.config.js` with lint rules.
- Pros: Conventional JS/TS linter for syntactic conventions.
- Cons:
  - Adds ~35-50 transitive npm dependencies to the monorepo, expanding supply-chain attack surface.
  - Significantly slows down CI gate execution time.
  - Overlaps heavily with Prettier (which already formats and verifies style across all `.ts, .tsx, .js, .json, .md, .yml, .yaml` files) and TypeScript compiler strict mode (`noUnusedLocals`, `noUnusedParameters`, strict null checks, strict function types).
  - Risk of introducing network-fetching dependencies that challenge the offline/zero-network discipline (NET-1).

### Option 2: Unified TypeScript Strict Gate + Prettier + Domain Invariant Audits

- Retain TypeScript compiler strict-mode checking (`tsc --noEmit`) as the type and semantic lint gate.
- Maintain Prettier (`pnpm format:check`) as the definitive formatting and style gate.
- Enforce domain-specific static analysis gates via dedicated, reproducible verification tests:
  - Wall-clock prohibition audit (`test/determinism.test.ts:no-wall-clock` and CI git grep covering `packages/*/src` and `apps/*/src`).
  - Network guard enforcement across all workspace packages (`test/network-guard.ts`).
  - Architecture cycle gate (`test/dependency-cycle.test.ts`).
  - Golden byte-for-byte fidelity gate (`test/goldens.test.ts`).
- Standardize `pnpm lint` to execute `turbo run lint` across all workspaces.

## Decision

We adopt **Option 2**.

The Timebomb engine is a specialized static analyzer where domain invariants (zero network, zero wall-clock, repo-relative evidence, lower-bound reach, deterministic serialization) are the critical quality concerns. These invariants are strictly verified through deterministic tests and compiler gates rather than AST lint styling rules. TypeScript's strict compilation flags (`noImplicitAny`, `strictNullChecks`, `noUnusedLocals`, `noUnusedParameters`) together with Prettier and our automated architectural gates provide comprehensive, zero-drift code verification without unnecessary dependency weight.

## Consequences

- Zero external linting dependencies added; monorepo remains lightweight and clean.
- `pnpm lint` executes `turbo run lint` across all packages, running `tsc --noEmit`.
- Prettier (`pnpm format:check`) remains the strict style gate.
- Domain rules (wall-clock ban, dependency cycles, network guard) are enforced via CI steps and vitest gates.
