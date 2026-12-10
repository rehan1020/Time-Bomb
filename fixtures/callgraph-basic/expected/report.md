# Timebomb Scan Report

- **Target Repository**: `callgraph-basic`
- **Scanned At**: `2026-12-10T00:00:00.000Z`
- **Clock**: `2026-12-10T00:00:00.000Z` (Simulated --now)
- **Schema Version**: `1.5.0`
- **Analyzed Technologies**: `typescript`

## Graph & Execution Summary

| Metric | Value |
|---|---|
| Total Nodes Analyzed | 11 |
| Total Dependency Edges | 9 |
| Latent Findings Detected | 2 |
| Critical Chokepoints (SPOF) | 7 |

## Latent Temporal Findings

| ID | Detector | Severity | Confidence | Detonates At | Days Remaining | Primary Location |
|---|---|---|---|---|---|---|
| `find_b101d4a` | `TB-EOL-001` | **CRITICAL** | exact | 2025-04-30 | **EXPIRED (-589d)** | `package.json:1` |
| `find_ff19024` | `TB-TODO-001` | **HIGH** | heuristic | 2026-06-01 | **EXPIRED (-192d)** | `src/helpers.ts:8` |

### Score Breakdown (Reach, Criticality, Failure-Mode, Time)

| Finding ID | Detector | Reach Factor | Criticality | Failure-Mode | Time Urgency | Rank Score | Detonation Date | Days Remaining |
|---|---|---|---|---|---|---|---|---|
| `find_b101d4a` | `TB-EOL-001` | 7.00 | 0.91 | 1.00 | 2.00x | **6.37** | 2025-04-30 | **EXPIRED (-589d)** |
| `find_ff19024` | `TB-TODO-001` | 5.00 | 0.91 | 1.00 | 2.00x | **4.55** | 2026-06-01 | **EXPIRED (-192d)** |

### Findings Ordered by Rank (Blast Radius × Criticality)

| Rank | Finding ID | Detector | Rank Score | Severity | Confidence | Primary Location |
|---|---|---|---|---|---|---|
| #1 | `find_b101d4a` | `TB-EOL-001` | **6.37** | **CRITICAL** | exact | `package.json:1` |
| #2 | `find_ff19024` | `TB-TODO-001` | **4.55** | **HIGH** | heuristic | `src/helpers.ts:8` |

### Findings Ordered by Time (Detonation Urgency)

| Urgency Rank | Finding ID | Detector | Detonates At | Days Remaining | Rank Score | Primary Location |
|---|---|---|---|---|---|---|
| #1 | `find_b101d4a` | `TB-EOL-001` | 2025-04-30 | **EXPIRED (-589d)** | 6.37 | `package.json:1` |
| #2 | `find_ff19024` | `TB-TODO-001` | 2026-06-01 | **EXPIRED (-192d)** | 4.55 | `src/helpers.ts:8` |

### Finding Details & Remediation

#### [CRITICAL] TB-EOL-001 (`find_b101d4a03406fb3e20c7e11ea5174cce93dab974d0699cef37abda5453850aad`)
- **Node**: `node_4106cd1d723ed1d3c19134d2743d8ba6a323593db9faaf1b9174df7c25b1c669`
- **Detonation Date**: 2025-04-30T00:00:00.000Z
- **Remediation**: Update engines.node field to an active LTS release.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-EOL-001)
- **Evidence**:
  - `package.json:1-1`: engines.node "18.x" (cycle 18, EOL 2025-04-30, snapshot 2026-11-01) — semver range "18.x" has lowest satisfying cycle "18" (bounded)
    ```
    "node": "18.x"
    ```

#### [HIGH] TB-TODO-001 (`find_ff190241dc1c90ce4a1b2bbf0b2fad9187e2e70d553bf83f39911c32add62e76`)
- **Node**: `node_36b33dd0a95ae0995366b32422fa212f014a82102a3813142601f0fdc4c5c13e`
- **Detonation Date**: 2026-06-01T00:00:00.000Z
- **Remediation**: Address the pending work flagged by "TODO(2026-06-01)".
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-TODO-001)
- **Evidence**:
  - `src/helpers.ts:8-8`: Temporal comment marker set for 2026-06-01 has expired
    ```
    // TODO(2026-06-01): migrate audit storage
    ```

## Single Points of Failure (Chokepoints)

| Rank | Node Label | Reach (Blast Radius) | SPOF Score | Node ID |
|---|---|---|---|---|
| #1 | `node (18.x)` | **7 downstream nodes** | 5.74 | `node_4106cd1` |
| #2 | `package.json` | **6 downstream nodes** | 4.56 | `node_a76202c` |
| #3 | `src/helpers.ts` | **5 downstream nodes** | 3.80 | `node_36b33dd` |
| #4 | `src/services/payment.ts` | **4 downstream nodes** | 3.04 | `node_2ab314b` |
| #5 | `express` | **3 downstream nodes** | 2.46 | `node_19a5427` |
| #6 | `src/services/index.ts` | **3 downstream nodes** | 2.28 | `node_9458307` |
| #7 | `src/server.ts` | **2 downstream nodes** | 1.52 | `node_abeab50` |

## Diagnostics

| Severity | Code | Location | Message |
|---|---|---|---|
| **WARNING** | `UNRESOLVED_DYNAMIC_IMPORT` | `src/server.ts:18` | Non-literal dynamic import/require (import(pluginName)) cannot be statically resolved |

