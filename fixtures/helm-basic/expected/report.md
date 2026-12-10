# Timebomb Scan Report

- **Target Repository**: `helm-basic`
- **Scanned At**: `2026-12-10T00:00:00.000Z`
- **Clock**: `2026-12-10T00:00:00.000Z` (Simulated --now)
- **Schema Version**: `1.6.0`
- **Analyzed Technologies**: `helm`, `kubernetes`

## Graph & Execution Summary

| Metric | Value |
|---|---|
| Total Nodes Analyzed | 6 |
| Total Dependency Edges | 2 |
| Latent Findings Detected | 0 |
| Critical Chokepoints (SPOF) | 2 |

## Latent Temporal Findings

No latent temporal hazards detected. Clean scan.
## Single Points of Failure (Chokepoints)

| Rank | Node Label | Reach (Blast Radius) | SPOF Score | Node ID |
|---|---|---|---|---|
| #1 | `Secret/api-tls-secret` | **1 downstream nodes** | 0.94 | `node_9f71d70` |
| #2 | `node:18-alpine` | **1 downstream nodes** | 0.88 | `node_2f057ad` |

## Diagnostics

| Severity | Code | Location | Message |
|---|---|---|---|
| **INFO** | `HELM_TEMPLATE_NOT_RENDERED` | `Chart.yaml:1` | helm-template-not-rendered: Helm chart at "." contains Go templates evaluated statically only (helm binary never executed) |

