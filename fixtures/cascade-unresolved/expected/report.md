# Timebomb Scan Report

- **Target Repository**: `cascade-unresolved`
- **Scanned At**: `2026-12-10T00:00:00.000Z`
- **Clock**: `2026-12-10T00:00:00.000Z` (Simulated --now)
- **Schema Version**: `1.5.0`
- **Analyzed Technologies**: `docker`

## Graph & Execution Summary

| Metric | Value |
|---|---|
| Total Nodes Analyzed | 4 |
| Total Dependency Edges | 1 |
| Latent Findings Detected | 1 |
| Critical Chokepoints (SPOF) | 1 |

## Latent Temporal Findings

| ID | Detector | Severity | Confidence | Detonates At | Days Remaining | Primary Location |
|---|---|---|---|---|---|---|
| `find_bb1f6d6` | `TB-EOL-001` | **CRITICAL** | exact | 2026-04-30 | **EXPIRED (-224d)** | `Dockerfile:1` |

### Score Breakdown (Reach, Criticality, Failure-Mode, Time)

| Finding ID | Detector | Reach Factor | Criticality | Failure-Mode | Time Urgency | Rank Score | Detonation Date | Days Remaining |
|---|---|---|---|---|---|---|---|---|
| `find_bb1f6d6` | `TB-EOL-001` | 1.00 | 0.88 | 1.00 | 2.00x | **0.88** | 2026-04-30 | **EXPIRED (-224d)** |

### Findings Ordered by Rank (Blast Radius × Criticality)

| Rank | Finding ID | Detector | Rank Score | Severity | Confidence | Primary Location |
|---|---|---|---|---|---|---|
| #1 | `find_bb1f6d6` | `TB-EOL-001` | **0.88** | **CRITICAL** | exact | `Dockerfile:1` |

### Findings Ordered by Time (Detonation Urgency)

| Urgency Rank | Finding ID | Detector | Detonates At | Days Remaining | Rank Score | Primary Location |
|---|---|---|---|---|---|---|
| #1 | `find_bb1f6d6` | `TB-EOL-001` | 2026-04-30 | **EXPIRED (-224d)** | 0.88 | `Dockerfile:1` |

### Finding Details & Remediation

#### [CRITICAL] TB-EOL-001 (`find_bb1f6d677d24ef02e5c1920e2a140877487e91aed1ea092784a668d57ff81cc6`)
- **Node**: `node_f9f1b9acbbc8ad2b36a9c2c05850b2fcacc9418d7c1fb048ba607e8a4ed7ae70`
- **Detonation Date**: 2026-04-30T00:00:00.000Z
- **Remediation**: Upgrade node:20-alpine to an active supported release cycle.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-EOL-001)
- **Evidence**:
  - `Dockerfile:1-1`: image node:20-alpine (cycle 20, EOL 2026-04-30, snapshot 2026-11-01)
    ```
    FROM node:20-alpine
    ```

## Single Points of Failure (Chokepoints)

| Rank | Node Label | Reach (Blast Radius) | SPOF Score | Node ID |
|---|---|---|---|---|
| #1 | `nonexistent/cert.pem` | **1 downstream nodes** | 0.94 | `node_aaf20ed` |

## Diagnostics

| Severity | Code | Location | Message |
|---|---|---|---|
| **WARNING** | `EXTRACTOR_UNRESOLVED_ASSET` | `Dockerfile:3` | Dockerfile references unresolved certificate asset nonexistent/cert.pem |

