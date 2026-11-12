# ADR 004: Supported Node.js Runtimes and EOL Policy

## Status

PROPOSED

## Context

Under the simulated project clock (`2026-12-10T00:00:00.000Z`), Node.js 20.x reached official End-of-Life (EOL) on `2026-04-30`.

Currently, the monorepo has:

- Root `package.json` specifying `"engines": { "node": ">=20.0.0" }`.
- CI workflow `.github/workflows/ci.yml` running a matrix across `[20.x, 22.x]` on ubuntu-latest.
- Self-scan detector `TB-EOL-001` flagging `package.json:1` with a `critical` severity finding (`find_8a44a2c...`) because the engine range permits an EOL runtime.

This ADR outlines the runtime support options for maintainers to decide prior to public release.

## Proposed Options

### Option 1: Bump engines to `>=22.0.0` and drop 20.x from CI matrix

- **Rationale**: Strict alignment with current LTS lifecycles. Prevents any self-scan EOL findings in shipped code without ignore overrides.
- **Consequences for End Users**: Users on older enterprise hosts running Node 20 will receive engine incompatibility warnings when running Timebomb.
- **Consequences for Corpus & CI**: CI execution time is reduced by eliminating the Node 20.x matrix leg. Corpus benchmarks run strictly on Node 22+.

### Option 2: Keep Node 20.x as a courtesy leg with documented EOL status

- **Rationale**: Provides backward compatibility for users migrating off Node 20 while acknowledging that Node 20 is past EOL.
- **Consequences for End Users**: Users on Node 20 can continue executing Timebomb CLI and actions.
- **Consequences for Self-Scan**: The finding in `package.json:1` remains expected and is either documented in `docs/self-scan.md` or acknowledged via an explicit declaration.

### Option 3: Keep current behavior (`>=20.0.0` engine range, dual CI matrix)

- **Rationale**: Minimizes immediate configuration changes while keeping the findings honest and transparent.
- **Consequences**: Self-scan continues detecting `TB-EOL-001` on root `package.json`.

## Decision

HUMAN: decide whether to (1) bump engines to >=22 and drop 20.x from CI matrix, (2) keep 20.x as a courtesy leg with documented EOL status, or (3) keep current behavior.

## Consequences

- No changes to `package.json` engines or `.github/workflows/ci.yml` matrix are made by automated agents.
- Shipped code and verification logs remain honest regarding Node 20 EOL timing.
