# Schema Change Log

This file tracks all changes to the Timebomb domain schema (`packages/schema`).

## Version 1.0.0 (Initial Release)

- Defined core entities:
  - `Node`: ID (stable SHA-256 hash), type, label, location, env, meta.
  - `Edge`: from, to, kind (`requires`, `optional`, `observes`), confidence (`static-exact`, `static-heuristic`, `declared`), evidence, fallback (`none`, `try-catch`, `circuit-breaker`, `flag-guard`, `retry`).
  - `Finding`: id, detectorId, nodeId, detonatesAt, daysRemaining, severity, confidence, evidence[], remediation.
  - `Impact`: findingId/nodeId, hardReach, degradedReach, entryPoints[], paths[], `lowerBound: true`.
  - `Report`: schemaVersion, repoRef, scannedAt, clock, findings[], graphStats, chokepoints[].
  - `TimebombGraph`: schemaVersion, nodes[], edges[], metadata.
- Deterministic hash generation for Node, Edge, and Finding IDs.
- Zero-network runtime validation using Zod.
