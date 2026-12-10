# ADR 011: Plugin and Custom Rule Policy in 0.x

- **Status**: Accepted
- **Date**: 2026-12-10
- **Phase**: R24 (Compatibility & Extensibility Governance)

## Context

Users analyzing organization-specific config formats frequently request custom or third-party detector plugins. However, Timebomb maintains strict product invariants across all scans:

- **EXEC-1**: Timebomb never executes untrusted code during scans.
- **NET-1**: Zero network access at scan time or in tests.
- **DET-1 / DET-2 / DET-3**: Scans must be byte-identical across OSes, Node versions, timezones, and slow/fast hardware, using no wall-clock calls and linear-time work budgets.
- **CONF-1 / EVID-1 / SEC-1**: Every finding must carry validated confidence, exact repo-relative file/line evidence, and secret redaction.

Loading arbitrary third-party JavaScript modules into the scanner process directly undermines EXEC-1, NET-1, DET-1, and SEC-1 unless isolated in an audited VM/WASM sandbox.

## Decision

**There is no plugin system in 0.x.** Built-in detectors are compiled, tested, and verified inside this monorepo (`packages/detectors/`).

Users needing organization-specific topology links or policy exemptions in `0.x` should use:

1. `declaredEdges` in `.timebomb.yml` (adds domain-specific `requires` / `observes` / `optional` dependencies with confidence `declared`).
2. Config waivers (`waivers:` in `.timebomb.yml`) or `--baseline` for site-specific suppression.
3. Custom `--fail-on` predicates for organization-specific CI gating.

## Constraints for Any Future 1.x Declarative Rule System

If custom rules are introduced in `1.0+`, they MUST:

1. Be purely **declarative** (data patterns / structured YAML selectors), never arbitrary executable JavaScript/TypeScript.
2. Execute under the same linear-time work budgets (`maxLineLength`) and injected `TimebombClock` without `Date.now()`, `Intl`, or network access.
3. Pass all `SAFE-1` redaction/escaping pipelines and `EVID-1` line-range validation before reaching any emitter.

## Alternatives Rejected

- **Dynamic `import()` / CommonJS `require()` plugins from `node_modules` or `.timebomb/plugins/`**: Rejected because arbitrary plugin code violates EXEC-1, bypasses deterministic sorting/clock guarantees, and creates supply-chain & RCE risk in CI runners scanning PRs.

## Risks

- Organizations with proprietary infrastructure formats must contribute built-in extractors upstream or represent dependencies via `declaredEdges`. Mitigated by explicit, documented contribution guidelines in `CONTRIBUTING.md`.
