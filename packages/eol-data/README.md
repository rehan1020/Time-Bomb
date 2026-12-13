# `@rehan-shashi/timebomb-eol-data`

Vendored EOL data snapshot, query engine, and staleness warning system for **Timebomb**.

## Purpose

Timebomb strictly enforces **zero network access at scan time**. To detect end-of-life runtimes, dependencies, base container images, and deprecated CI actions, all temporal reference dates are read directly from the offline vendored snapshot packaged here.

## Invariants & Rules

1. **Zero Network at Scan Time**: The scanner reads only local JSON data from disk. All network calls are blocked.
2. **Injected Clock Determinism**: All calculations of snapshot staleness and remaining days until EOL rely strictly on the injected clock (`--now`), never system wall-clock time.
3. **Staleness Warning (Acceptance Criteria)**: If the snapshot is older than 30 days relative to the scan clock, a warning is raised instructing maintainers to refresh the vendored data.

## Public API

```typescript
import {
  // Query & Lookup
  lookupRuntimeEol,
  lookupActionDeprecation,
  loadDefaultSnapshot,

  // Staleness Checking
  checkSnapshotStaleness,
  checkDefaultSnapshotStaleness,

  // Types
  EolSnapshot,
  RuntimeEolResult,
  GithubActionDeprecation,
  StalenessWarning,
} from '@rehan-shashi/timebomb-eol-data';
```

### Checking Snapshot Staleness

```typescript
const clock = '2026-11-06T12:00:00Z'; // from --now
const staleness = checkDefaultSnapshotStaleness(clock, 30);

if (staleness.isStale) {
  console.warn(staleness.warning);
  // [EOL Staleness] Snapshot is 35 days old (threshold: 30 days)...
}
```

### Looking Up Runtime EOL

```typescript
const nodeStatus = lookupRuntimeEol('nodejs', '18.19.0', clock);
if (nodeStatus?.isEol) {
  console.log(`Node 18 detonated on ${nodeStatus.eolDate}`);
}
```

### Looking Up Deprecated CI Actions

```typescript
const ghaStatus = lookupActionDeprecation('actions/checkout@v2', clock);
if (ghaStatus) {
  console.log(`Action deprecated since ${ghaStatus.deprecatedAt}: ${ghaStatus.reason}`);
}
```

## Refreshing Vendored Data (Maintainer Only)

Maintainers can run the offline refresh script out-of-band:

```bash
pnpm --filter @rehan-shashi/timebomb-eol-data refresh
```
