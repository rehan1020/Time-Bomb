# `@rehan-shashi/timebomb-schema`

The foundational schema package for **Timebomb**, containing domain entity definitions, deterministic hashing, runtime validators, and schema documentation generators.

## Purpose

`@rehan-shashi/timebomb-schema` acts as the single source of truth for all domain data models transferred between pipeline stages (Walk, Parse, Detect, Extract, Link, Propagate, Score, Emit).

## Domain Entities

| Entity          | Description                                       | Key Fields                                                                                                                 |
| --------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `Node`          | Program asset, configuration, or operational unit | `id` (hash), `type`, `label`, `location`, `env`, `meta`                                                                    |
| `Edge`          | Directional dependency between nodes              | `from`, `to`, `kind`, `confidence`, `evidence`, `fallback`                                                                 |
| `Finding`       | Detected temporal hazard / detonation risk        | `id` (hash), `detectorId`, `nodeId`, `detonatesAt`, `daysRemaining`, `severity`, `confidence`, `evidence[]`, `remediation` |
| `Impact`        | Blast radius calculated during propagation        | `findingId`/`nodeId`, `hardReach`, `degradedReach`, `entryPoints[]`, `paths[]`, `lowerBound: true`                         |
| `Report`        | Complete scan output                              | `schemaVersion`, `repoRef`, `scannedAt`, `clock`, `findings[]`, `graphStats`, `chokepoints[]`                              |
| `TimebombGraph` | Serialized graph format (`timebomb.graph.json`)   | `schemaVersion`, `nodes[]`, `edges[]`, `metadata`                                                                          |

## Invariants & Guarantees

1. **Evidence Guaranteed**: Every `Finding` and every `Edge` must provide file and line location evidence. Edges without evidence cannot be constructed or validated.
2. **Deterministic Content Hashes**: Node IDs (`createNodeId`), Edge IDs (`createEdgeId`), and Finding IDs (`createFindingId`) use SHA-256 over canonical normalized properties to ensure byte-identical outputs across runs.
3. **Honest Reach Lower Bound**: Every `Impact` model strictly enforces `lowerBound: true`.
4. **Hard vs Degraded Reach**: Hard dependencies (`requires`) and degraded dependencies (`optional`) are tracked and reported separately.

## Public API

```typescript
import {
  // Types & Schemas
  Node,
  NodeSchema,
  Edge,
  EdgeSchema,
  Finding,
  FindingSchema,
  Impact,
  ImpactSchema,
  Report,
  ReportSchema,
  TimebombGraph,
  TimebombGraphSchema,

  // Deterministic ID generators
  createNodeId,
  createEdgeId,
  createFindingId,

  // Validation functions (safe parse)
  validateNode,
  validateEdge,
  validateFinding,
  validateImpact,
  validateReport,
  validateGraph,

  // Assertion functions (throws SchemaValidationError)
  assertValidNode,
  assertValidEdge,
  assertValidFinding,
  assertValidImpact,
  assertValidReport,
  assertValidGraph,

  // Versioning
  CURRENT_SCHEMA_VERSION,
  SUPPORTED_SCHEMA_VERSIONS,
  isSupportedSchemaVersion,
} from '@rehan-shashi/timebomb-schema';
```

## Validation Example

```typescript
import { validateReport, assertValidGraph } from '@rehan-shashi/timebomb-schema';

// Safe parse returning typed success or error details
const result = validateReport(data);
if (!result.success) {
  console.error('Invalid report:', result.errors);
} else {
  console.log('Findings count:', result.data.findings.length);
}

// Asserting graph validity
try {
  const graph = assertValidGraph(rawGraphJson);
} catch (err) {
  if (err instanceof SchemaValidationError) {
    console.error('Graph validation failed:', err.errors);
  }
}
```

## Generating Documentation

```bash
pnpm --filter @rehan-shashi/timebomb-schema generate-docs
```

This updates `docs/schema.md` and `docs/schema-v1.json`.
