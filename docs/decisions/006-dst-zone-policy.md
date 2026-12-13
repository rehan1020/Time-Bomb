# ADR 006: Locale-Free DST Transition Policy (No Host `Intl`)

- **Status**: Accepted
- **Date**: 2026-12-10
- **Phase**: R15 (Time Semantics)

## Context

`TB-DST-001` detects DST-sensitive code patterns (such as fixed `86_400_000` ms day arithmetic) and schedules running during DST spring-forward gaps or fall-back overlaps (e.g., `02:30` local time in `America/New_York` on a tz-aware `CronJob`). Using Node's `Intl.DateTimeFormat` or host OS `tzdata` inside detectors violates **DET-1** and **DET-3**, because host tzdata versions and ICU builds vary across OSes and machines.

## Decision

1. **Zero `Intl` in Detectors**: `packages/detectors` MUST NEVER import or call `Intl.DateTimeFormat` or depend on host timezone databases. Enforced by a CI/test gate (`dst-detector-no-intl`).
2. **Vendored Minimal Transition Snapshot**: Store a small, deterministic UTC transition snapshot for major documented IANA zones (`America/New_York`, `America/Los_Angeles`, `Europe/London`, `Europe/Berlin`, `Australia/Sydney`, plus `UTC`/`Etc/UTC`) in `@rehan-shashi/timebomb-core` (`src/datetime.ts`).
3. **Pattern Flagging + Documented Zone Lookup**: `TB-DST-001` flags naive fixed-24h arithmetic unconditionally (`heuristic`) and resolves next spring-forward gap / fall-back overlap transitions strictly from the vendored snapshot; unknown or unvendored zones report pattern risk without querying host tzdata.

## Alternatives Rejected

- Querying `Intl.DateTimeFormat` at scan time: rejected due to **DET-3** cross-platform / ICU non-determinism.
- Bundling full IANA tzdb compiler/runtime (~1+ MB dependency): rejected as heavyweight when a documented snapshot suffices cleanly for static analysis.

## Risks

- Vendored zone rules assume post-2007 DST rules unless updated alongside `@rehan-shashi/timebomb-eol-data` snapshots; mitigated by documenting the supported zone list clearly in `docs/time-semantics.md`.
