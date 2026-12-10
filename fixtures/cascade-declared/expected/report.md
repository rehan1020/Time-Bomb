# Timebomb Scan Report

- **Target Repository**: `cascade-declared`
- **Scanned At**: `2026-12-10T00:00:00.000Z`
- **Clock**: `2026-12-10T00:00:00.000Z` (Simulated --now)
- **Schema Version**: `1.5.0`
- **Analyzed Technologies**: `compose`, `docker`, `javascript`

## Graph & Execution Summary

| Metric | Value |
|---|---|
| Total Nodes Analyzed | 13 |
| Total Dependency Edges | 7 |
| Latent Findings Detected | 2 |
| Critical Chokepoints (SPOF) | 6 |

## Latent Temporal Findings

| ID | Detector | Severity | Confidence | Detonates At | Days Remaining | Primary Location |
|---|---|---|---|---|---|---|
| `find_eee5313` | `TB-CERT-001` | **CRITICAL** | exact | 2026-12-09 | **EXPIRED (-1d)** | `certs/server.crt:1` |
| `find_bb1f6d6` | `TB-EOL-001` | **CRITICAL** | exact | 2026-04-30 | **EXPIRED (-224d)** | `Dockerfile:1` |

### Score Breakdown (Reach, Criticality, Failure-Mode, Time)

| Finding ID | Detector | Reach Factor | Criticality | Failure-Mode | Time Urgency | Rank Score | Detonation Date | Days Remaining |
|---|---|---|---|---|---|---|---|---|
| `find_eee5313` | `TB-CERT-001` | 5.00 | 0.94 | 1.00 | 2.00x | **4.70** | 2026-12-09 | **EXPIRED (-1d)** |
| `find_bb1f6d6` | `TB-EOL-001` | 4.00 | 0.91 | 1.00 | 2.00x | **3.64** | 2026-04-30 | **EXPIRED (-224d)** |

### Findings Ordered by Rank (Blast Radius × Criticality)

| Rank | Finding ID | Detector | Rank Score | Severity | Confidence | Primary Location |
|---|---|---|---|---|---|---|
| #1 | `find_eee5313` | `TB-CERT-001` | **4.70** | **CRITICAL** | exact | `certs/server.crt:1` |
| #2 | `find_bb1f6d6` | `TB-EOL-001` | **3.64** | **CRITICAL** | exact | `Dockerfile:1` |

### Findings Ordered by Time (Detonation Urgency)

| Urgency Rank | Finding ID | Detector | Detonates At | Days Remaining | Rank Score | Primary Location |
|---|---|---|---|---|---|---|
| #1 | `find_bb1f6d6` | `TB-EOL-001` | 2026-04-30 | **EXPIRED (-224d)** | 3.64 | `Dockerfile:1` |
| #2 | `find_eee5313` | `TB-CERT-001` | 2026-12-09 | **EXPIRED (-1d)** | 4.70 | `certs/server.crt:1` |

### Finding Details & Remediation

#### [CRITICAL] TB-CERT-001 (`find_eee53132eef3ba2701074f17734f023095faa811adf9d1b1ce41ec4b49e1702a`)
- **Node**: `node_1057c8815f68b0e14277f47bdb3d223e40e7f502721447b55d2bdf5ee4e521e0`
- **Detonation Date**: 2026-12-09T07:05:13.000Z
- **Remediation**: Rotate certificate for subject "CN=cascade.example.com" before 2026-12-09T07:05:13.000Z.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-CERT-001)
- **Evidence**:
  - `certs/server.crt:1-19`: X.509 CA certificate (serial 67049B672F82374B9226D2AF2843E830E68323D8) expires on 2026-12-09T07:05:13.000Z (-1 days remaining)
    ```
    Subject: CN=cascade.example.com\nIssuer: CN=cascade.example.com\nSHA256: 3C:0D:F3:DA:77:6E:50:FD:AD:F1:CE:23:FE:CB:BD:8A:02:4D:8A:80:4C:6E:50:C5:BC:BC:E9:08:E3:71:ED:9C\nValid To: 2026-12- ...[truncated]
    ```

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
| #1 | `certs/server.crt` | **5 downstream nodes** | 4.70 | `node_1057c88` |
| #2 | `node:20-alpine` | **4 downstream nodes** | 3.52 | `node_f9f1b9a` |
| #3 | `express` | **2 downstream nodes** | 1.64 | `node_19a5427` |
| #4 | `web` | **1 downstream nodes** | 0.94 | `node_906355f` |
| #5 | `redis:7-alpine` | **1 downstream nodes** | 0.88 | `node_5639d0b` |
| #6 | `src/server.js` | **1 downstream nodes** | 0.76 | `node_9f16ff6` |

