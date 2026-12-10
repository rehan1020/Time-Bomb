# Timebomb Domain Schema Reference

- **Current Schema Version**: `1.7.0`
- **Supported Schema Versions**: `1.0.0, 1.1.0, 1.2.0, 1.3.0, 1.4.0, 1.5.0, 1.6.0, 1.7.0`

## 1. Node Entity

A **Node** represents any discrete, inspectable asset or program element tracked by Timebomb.

| Field      | Type                      | Description                                                                                                                                           |
| ---------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | `string`                  | Content-hash based stable identifier (`node_<sha256>`)                                                                                                |
| `type`     | Enum                      | Element kind: `cert`, `key`, `dependency`, `image`, `module`, `function`, `env`, `flag`, `cron`, `workflow`, `job`, `service`, `endpoint`, `external` |
| `label`    | `string`                  | Human-readable label (e.g. filename, service name, function name)                                                                                     |
| `location` | `Location`                | Source location: `file`, `startLine`, `endLine`, optional columns                                                                                     |
| `env`      | Enum                      | Environment scope: `prod`, `test`, `dev`, `docs`, `examples`, `vendor`, `generated`, `unknown`                                                        |
| `meta`     | `Record<string, unknown>` | Extensible metadata dictionary                                                                                                                        |

## 2. Edge Entity

An **Edge** defines a directional dependency relationship between two nodes.

| Field        | Type           | Description                                                                         |
| ------------ | -------------- | ----------------------------------------------------------------------------------- |
| `from`       | `string`       | Originating node ID                                                                 |
| `to`         | `string`       | Target node ID                                                                      |
| `kind`       | Enum           | `requires`, `optional`, `observes`                                                  |
| `confidence` | Enum           | `static-exact`, `static-heuristic`, `declared`                                      |
| `evidence`   | `EdgeEvidence` | **Required**: `file`, `line`, optional `endLine`, `snippetRef`, `description`       |
| `fallback`   | Enum           | Mitigation mechanism: `none`, `try-catch`, `circuit-breaker`, `flag-guard`, `retry` |

### Edge Propagation Rules

- `requires`: Hard dependency. Failure propagates immediately.
- `optional`: Degraded dependency. Failure degrades reach but does not hard-fail.
- `observes`: Non-blocking observation. **Never propagates impact.**

## 3. Finding Entity

A **Finding** represents a latent temporal hazard discovered by a detector.

| Field           | Type                 | Description                                                     |
| --------------- | -------------------- | --------------------------------------------------------------- |
| `id`            | `string`             | Content-hash based stable identifier (`find_<sha256>`)          |
| `detectorId`    | `string`             | Catalog detector identifier (e.g., `TB-CERT-001`, `TB-EOL-001`) |
| `nodeId`        | `string`             | Node ID where the hazard originates                             |
| `detonatesAt`   | `string              | null`                                                           | ISO 8601 UTC timestamp of detonation, or null if indefinite |
| `daysRemaining` | `number              | null`                                                           | Calendar days from clock until detonation                   |
| `severity`      | Enum                 | `critical`, `high`, `medium`, `low`, `info`                     |
| `confidence`    | Enum                 | `exact`, `heuristic`                                            |
| `evidence`      | `FindingEvidence[]`  | **Required non-empty**: file, line range, code snippet, message |
| `remediation`   | `FindingRemediation` | Actionable suggestion, diff snippet, documentation URL          |

## 4. Impact Entity

An **Impact** captures downstream blast radius from a detonated finding or hypothetical node failure.

| Field                  | Type           | Description                                                          |
| ---------------------- | -------------- | -------------------------------------------------------------------- |
| `findingId` / `nodeId` | `string`       | Target finding or node identifier (at least one required)            |
| `hardReach`            | `number`       | Count of distinct downstream nodes reached via hard `requires` edges |
| `degradedReach`        | `number`       | Count of distinct downstream nodes reached via `optional` edges      |
| `entryPoints`          | `string[]`     | Critical ingress points (HTTP endpoints, cron, workers) affected     |
| `paths`                | `ImpactPath[]` | Top-K traversal paths complete with edge evidence                    |
| `lowerBound`           | `true`         | Strictly enforced literal `true` invariant                           |

## 5. Report Entity

The top-level output emitted by the `timebomb scan` CLI command.

| Field           | Type           | Description                                                  |
| --------------- | -------------- | ------------------------------------------------------------ |
| `schemaVersion` | `string`       | Target schema version (`1.7.0`)                              |
| `repoRef`       | `string`       | Repository URL or commit ref                                 |
| `scannedAt`     | `string`       | ISO 8601 timestamp of scan execution                         |
| `clock`         | `ClockInfo`    | Clock timestamp and simulation status                        |
| `findings`      | `Finding[]`    | List of detected temporal findings                           |
| `graphStats`    | `GraphStats`   | Total node/edge counts, density, isolated nodes              |
| `chokepoints`   | `Chokepoint[]` | Critical single points of failure ranked by downstream reach |
| `impacts`       | `Impact[]`     | Optional blast-radius impact analysis per finding            |

## 6. Graph Serialization (`timebomb.graph.json`)

Complete serialized dependency graph representation.

| Field           | Type                      | Description                     |
| --------------- | ------------------------- | ------------------------------- |
| `schemaVersion` | `string`                  | Target schema version (`1.7.0`) |
| `createdAt`     | `string`                  | Optional creation timestamp     |
| `nodes`         | `Node[]`                  | All extracted graph nodes       |
| `edges`         | `Edge[]`                  | All extracted dependency edges  |
| `metadata`      | `Record<string, unknown>` | Pipeline execution metadata     |
