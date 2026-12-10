# Timebomb Scan Report

- **Target Repository**: `linkage-all`
- **Scanned At**: `2026-12-10T00:00:00.000Z`
- **Clock**: `2026-12-10T00:00:00.000Z` (Simulated --now)
- **Schema Version**: `1.2.0`

## Graph & Execution Summary

| Metric | Value |
|---|---|
| Total Nodes Analyzed | 14 |
| Total Dependency Edges | 7 |
| Latent Findings Detected | 12 |
| Critical Chokepoints (SPOF) | 6 |

## Latent Temporal Findings

| ID | Detector | Severity | Confidence | Detonates At | Days Remaining | Primary Location |
|---|---|---|---|---|---|---|
| `find_eee5313` | `TB-CERT-001` | **CRITICAL** | exact | 2026-12-09 | **EXPIRED (-1d)** | `certs/server.crt:1` |
| `find_bb1f6d6` | `TB-EOL-001` | **CRITICAL** | exact | 2026-04-30 | **EXPIRED (-224d)** | `Dockerfile:1` |
| `find_3981e12` | `TB-GHA-001` | **CRITICAL** | exact | 2023-06-01 | **EXPIRED (-1288d)** | `.github/workflows/ci.yml:9` |
| `find_8a44a2c` | `TB-EOL-001` | **CRITICAL** | exact | 2026-04-30 | **EXPIRED (-224d)** | `package.json:1` |
| `find_7b715c6` | `TB-KEY-001` | **CRITICAL** | heuristic | 2026-09-11 | **EXPIRED (-90d)** | `src/index.js:25` |
| `find_e63c993` | `TB-TODO-001` | **HIGH** | heuristic | 2026-11-30 | **EXPIRED (-10d)** | `src/index.js:9` |
| `find_0ac69d6` | `TB-LICENSE-001` | **HIGH** | heuristic | 2026-12-31 | 21d | `src/index.js:12` |
| `find_eddb5c5` | `TB-DATE-001` | **HIGH** | heuristic | 2026-12-31 | 21d | `src/index.js:4` |
| `find_99e8e01` | `TB-Y2038-001` | **MEDIUM** | heuristic | 2038-01-19 | 4058d | `src/index.js:15` |
| `find_22b36d6` | `TB-DST-001` | **LOW** | heuristic | None | Indefinite | `src/index.js:18` |
| `find_a05a255` | `TB-LEAP-001` | **LOW** | heuristic | None | Indefinite | `src/index.js:21` |
| `find_ffe5490` | `TB-CRON-001` | **HIGH** | heuristic | None | Indefinite | `.github/workflows/ci.yml:4` |

### Score Breakdown (Reach, Criticality, Failure-Mode, Time)

| Finding ID | Detector | Reach Factor | Criticality | Failure-Mode | Time Urgency | Rank Score | Detonation Date | Days Remaining |
|---|---|---|---|---|---|---|---|---|
| `find_eee5313` | `TB-CERT-001` | 3.00 | 0.94 | 1.00 | 2.00x | **2.82** | 2026-12-09 | **EXPIRED (-1d)** |
| `find_bb1f6d6` | `TB-EOL-001` | 2.00 | 0.88 | 1.00 | 2.00x | **1.76** | 2026-04-30 | **EXPIRED (-224d)** |
| `find_3981e12` | `TB-GHA-001` | 2.00 | 0.59 | 1.00 | 2.00x | **1.18** | 2023-06-01 | **EXPIRED (-1288d)** |
| `find_8a44a2c` | `TB-EOL-001` | 1.00 | 0.82 | 1.00 | 2.00x | **0.82** | 2026-04-30 | **EXPIRED (-224d)** |
| `find_7b715c6` | `TB-KEY-001` | 1.00 | 0.76 | 1.00 | 2.00x | **0.76** | 2026-09-11 | **EXPIRED (-90d)** |
| `find_e63c993` | `TB-TODO-001` | 1.00 | 0.76 | 1.00 | 2.00x | **0.76** | 2026-11-30 | **EXPIRED (-10d)** |
| `find_0ac69d6` | `TB-LICENSE-001` | 1.00 | 0.76 | 1.00 | 1.50x | **0.76** | 2026-12-31 | 21d |
| `find_eddb5c5` | `TB-DATE-001` | 1.00 | 0.76 | 1.00 | 1.50x | **0.76** | 2026-12-31 | 21d |
| `find_99e8e01` | `TB-Y2038-001` | 1.00 | 0.76 | 1.00 | 1.00x | **0.76** | 2038-01-19 | 4058d |
| `find_22b36d6` | `TB-DST-001` | 1.00 | 0.76 | 1.00 | 1.00x | **0.76** | None | Indefinite |
| `find_a05a255` | `TB-LEAP-001` | 1.00 | 0.76 | 1.00 | 1.00x | **0.76** | None | Indefinite |
| `find_ffe5490` | `TB-CRON-001` | 1.00 | 0.59 | 1.00 | 1.00x | **0.59** | None | Indefinite |

### Findings Ordered by Rank (Blast Radius × Criticality)

| Rank | Finding ID | Detector | Rank Score | Severity | Confidence | Primary Location |
|---|---|---|---|---|---|---|
| #1 | `find_eee5313` | `TB-CERT-001` | **2.82** | **CRITICAL** | exact | `certs/server.crt:1` |
| #2 | `find_bb1f6d6` | `TB-EOL-001` | **1.76** | **CRITICAL** | exact | `Dockerfile:1` |
| #3 | `find_3981e12` | `TB-GHA-001` | **1.18** | **CRITICAL** | exact | `.github/workflows/ci.yml:9` |
| #4 | `find_8a44a2c` | `TB-EOL-001` | **0.82** | **CRITICAL** | exact | `package.json:1` |
| #5 | `find_7b715c6` | `TB-KEY-001` | **0.76** | **CRITICAL** | heuristic | `src/index.js:25` |
| #6 | `find_e63c993` | `TB-TODO-001` | **0.76** | **HIGH** | heuristic | `src/index.js:9` |
| #7 | `find_0ac69d6` | `TB-LICENSE-001` | **0.76** | **HIGH** | heuristic | `src/index.js:12` |
| #8 | `find_eddb5c5` | `TB-DATE-001` | **0.76** | **HIGH** | heuristic | `src/index.js:4` |
| #9 | `find_99e8e01` | `TB-Y2038-001` | **0.76** | **MEDIUM** | heuristic | `src/index.js:15` |
| #10 | `find_22b36d6` | `TB-DST-001` | **0.76** | **LOW** | heuristic | `src/index.js:18` |
| #11 | `find_a05a255` | `TB-LEAP-001` | **0.76** | **LOW** | heuristic | `src/index.js:21` |
| #12 | `find_ffe5490` | `TB-CRON-001` | **0.59** | **HIGH** | heuristic | `.github/workflows/ci.yml:4` |

### Findings Ordered by Time (Detonation Urgency)

| Urgency Rank | Finding ID | Detector | Detonates At | Days Remaining | Rank Score | Primary Location |
|---|---|---|---|---|---|---|
| #1 | `find_3981e12` | `TB-GHA-001` | 2023-06-01 | **EXPIRED (-1288d)** | 1.18 | `.github/workflows/ci.yml:9` |
| #2 | `find_bb1f6d6` | `TB-EOL-001` | 2026-04-30 | **EXPIRED (-224d)** | 1.76 | `Dockerfile:1` |
| #3 | `find_8a44a2c` | `TB-EOL-001` | 2026-04-30 | **EXPIRED (-224d)** | 0.82 | `package.json:1` |
| #4 | `find_7b715c6` | `TB-KEY-001` | 2026-09-11 | **EXPIRED (-90d)** | 0.76 | `src/index.js:25` |
| #5 | `find_e63c993` | `TB-TODO-001` | 2026-11-30 | **EXPIRED (-10d)** | 0.76 | `src/index.js:9` |
| #6 | `find_eee5313` | `TB-CERT-001` | 2026-12-09 | **EXPIRED (-1d)** | 2.82 | `certs/server.crt:1` |
| #7 | `find_0ac69d6` | `TB-LICENSE-001` | 2026-12-31 | **21d** | 0.76 | `src/index.js:12` |
| #8 | `find_eddb5c5` | `TB-DATE-001` | 2026-12-31 | **21d** | 0.76 | `src/index.js:4` |
| #9 | `find_99e8e01` | `TB-Y2038-001` | 2038-01-19 | **4058d** | 0.76 | `src/index.js:15` |
| #10 | `find_22b36d6` | `TB-DST-001` | None | Indefinite | 0.76 | `src/index.js:18` |
| #11 | `find_a05a255` | `TB-LEAP-001` | None | Indefinite | 0.76 | `src/index.js:21` |
| #12 | `find_ffe5490` | `TB-CRON-001` | None | Indefinite | 0.59 | `.github/workflows/ci.yml:4` |

### Finding Details & Remediation

#### [CRITICAL] TB-CERT-001 (`find_eee53132eef3ba2701074f17734f023095faa811adf9d1b1ce41ec4b49e1702a`)
- **Node**: `node_1057c8815f68b0e14277f47bdb3d223e40e7f502721447b55d2bdf5ee4e521e0`
- **Detonation Date**: 2026-12-09T07:05:13.000Z
- **Remediation**: Rotate certificate for subject "CN=cascade.example.com" before 2026-12-09T07:05:13.000Z.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-CERT-001)
- **Evidence**:
  - `certs/server.crt:1-19`: X.509 certificate expires on 2026-12-09T07:05:13.000Z (-1 days remaining)
    ```
    Subject: CN=cascade.example.com\nIssuer: CN=cascade.example.com\nSHA256: 3C:0D:F3:DA:77:6E:50:FD:AD:F1:CE:23:FE:CB:BD:8A:02:4D:8A:80:4C:6E:50:C5:BC:BC:E9:08:E3:71:ED:9C\nValid To: Dec  9 0 ...[truncated]
    ```

#### [CRITICAL] TB-EOL-001 (`find_bb1f6d677d24ef02e5c1920e2a140877487e91aed1ea092784a668d57ff81cc6`)
- **Node**: `node_f9f1b9acbbc8ad2b36a9c2c05850b2fcacc9418d7c1fb048ba607e8a4ed7ae70`
- **Detonation Date**: 2026-04-30T00:00:00.000Z
- **Remediation**: Upgrade node:20-alpine to an active supported release cycle.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-EOL-001)
- **Evidence**:
  - `Dockerfile:1-1`: Base image node:20-alpine (cycle 20) reached EOL on 2026-04-30
    ```
    FROM node:20-alpine
    ```

#### [CRITICAL] TB-GHA-001 (`find_3981e1270c1ebd2ee949b94ba14de3507d00677a32b0c1060fe8a15df616e3ac`)
- **Node**: `node_cdc76e18de644636163b88ecd284f3d55bc210d48cf4bce7e1ae10cb0e481054`
- **Detonation Date**: 2023-06-01T00:00:00.000Z
- **Remediation**: Upgrade action from actions/checkout\@v2 to actions/checkout\@v4.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-GHA-001)
- **Evidence**:
  - `.github/workflows/ci.yml:9-9`: Action actions/checkout\@v2 was deprecated on 2023-06-01T00:00:00.000Z (Deprecated Node12 runner)
    ```
    - uses: actions/checkout\@v2
    ```

#### [CRITICAL] TB-EOL-001 (`find_8a44a2c62c28760dc30f57ace2e8963f03f2a8a9d72188aaf649a377ff371b79`)
- **Node**: `node_4106cd1d723ed1d3c19134d2743d8ba6a323593db9faaf1b9174df7c25b1c669`
- **Detonation Date**: 2026-04-30T00:00:00.000Z
- **Remediation**: Update engines.node field to an active LTS release.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-EOL-001)
- **Evidence**:
  - `package.json:1-1`: engines.node "&gt;=20.0.0" targets EOL cycle 20
    ```
    "node": "&gt;=20.0.0"
    ```

#### [CRITICAL] TB-KEY-001 (`find_7b715c6e9068368ce5ee304be1500afe23e6a1bf8b06434251ec739123d9eaa1`)
- **Node**: `node_acca83d028e6cd444328a65a6f410f05aa885c2413cc1552a78ed79164438a1b`
- **Detonation Date**: 2026-09-11T10:44:16.000Z
- **Remediation**: Rotate expired token and store credentials in secure secret management instead of committed files.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-KEY-001)
- **Evidence**:
  - `src/index.js:25-25`: Committed token carries an expiration claim ("exp": 1789123456) that expired on 2026-09-11T10:44:16.000Z
    ```
    JWT exp claim: 1789123456 (2026-09-11T10:44:16.000Z)
    ```

#### [HIGH] TB-TODO-001 (`find_e63c993a16e2c2d326ee9c4ff2da8019d217e876ef28595fab4a53703362d347`)
- **Node**: `node_acca83d028e6cd444328a65a6f410f05aa885c2413cc1552a78ed79164438a1b`
- **Detonation Date**: 2026-11-30T00:00:00.000Z
- **Remediation**: Address the pending work flagged by "TODO(2026-11-30)".
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-TODO-001)
- **Evidence**:
  - `src/index.js:9-9`: Temporal comment marker set for 2026-11-30 has expired
    ```
    // TODO(2026-11-30): migrate legacy token validation
    ```

#### [HIGH] TB-LICENSE-001 (`find_0ac69d6854b15134e6046b550ae3ce65beceb0cb7687e6827b40d9feaf5f7557`)
- **Node**: `node_acca83d028e6cd444328a65a6f410f05aa885c2413cc1552a78ed79164438a1b`
- **Detonation Date**: 2026-12-31T00:00:00.000Z
- **Remediation**: Renew commercial software license or update test fixture validity date.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-LICENSE-001)
- **Evidence**:
  - `src/index.js:12-12`: License / trial validity marker set to "2026-12-31" expires in 21 days
    ```
    const license_expiry = '2026-12-31';
    ```

#### [HIGH] TB-DATE-001 (`find_eddb5c55e9714b37484742c0d20477b706b3cff125bea05173e9a6f4d43794ee`)
- **Node**: `node_acca83d028e6cd444328a65a6f410f05aa885c2413cc1552a78ed79164438a1b`
- **Detonation Date**: 2026-12-31T00:00:00.000Z
- **Remediation**: Refactor hardcoded date cutoff to use a dynamic feature flag or configuration setting.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-DATE-001)
- **Evidence**:
  - `src/index.js:4-4`: Conditional logic contains hardcoded date boundary comparing against "2026-12-31".
    ```
    if (Date.now() &lt; new Date('2026-12-31')) {
    ```

#### [MEDIUM] TB-Y2038-001 (`find_99e8e018dbc91a68131ada71234771cdaff21e3cc7f4804b9e01576c1240573d`)
- **Node**: `node_acca83d028e6cd444328a65a6f410f05aa885c2413cc1552a78ed79164438a1b`
- **Detonation Date**: 2038-01-19T03:14:07.000Z
- **Remediation**: Migrate 32-bit integer timestamp column or variable to 64-bit integer (BIGINT / int64) or TIMESTAMP WITH TIME ZONE.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-Y2038-001)
- **Evidence**:
  - `src/index.js:15-15`: 32-bit signed integer used for timestamp storage (expires_at INT), subject to Year 2038 integer overflow.
    ```
    // CREATE TABLE sessions (expires_at INT NOT NULL);
    ```

#### [LOW] TB-DST-001 (`find_22b36d69de5475ba41e89bec563e8c0f54b41e6a8df3009e31dc657211a4cc5a`)
- **Node**: `node_acca83d028e6cd444328a65a6f410f05aa885c2413cc1552a78ed79164438a1b`
- **Detonation Date**: Indefinite
- **Remediation**: Use calendar-aware date arithmetic (e.g. Temporal, date-fns addDays, or luxon) instead of adding fixed milliseconds.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-DST-001)
- **Evidence**:
  - `src/index.js:18-18`: Fixed 86,400-second (24-hour) day arithmetic detected, which breaks during daylight saving time (23h or 25h days).
    ```
    const nextDay = Date.now() + 86400000;
    ```

#### [LOW] TB-LEAP-001 (`find_a05a25562d3668a3e2d3863cc10729ee251b43e756948a37e65d33e22d02e88f`)
- **Node**: `node_acca83d028e6cd444328a65a6f410f05aa885c2413cc1552a78ed79164438a1b`
- **Detonation Date**: Indefinite
- **Remediation**: Use calendar-aware year-addition methods or explicit leap year calculations.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-LEAP-001)
- **Evidence**:
  - `src/index.js:21-21`: Hardcoded 365-day year calculation or literal Feb-29 assumption detected, vulnerable to leap-year anomalies.
    ```
    const leapDate = '2028-02-29';
    ```

#### [HIGH] TB-CRON-001 (`find_ffe54907c0a9fdbaa4b8aba129b2b511a56ad053fb43e6567249ec537ca465a4`)
- **Node**: `node_3973d2ce0a743f70365005597348a33d065eef961fb88fcc82bcee1ec397617f`
- **Detonation Date**: Indefinite
- **Remediation**: Adjust cron schedule to a valid day (e.g. day 1 or 28/30) to avoid missed triggers.
- **Documentation**: [Link](https://docs.timebomb.dev/detectors/TB-CRON-001)
- **Evidence**:
  - `.github/workflows/ci.yml:4-4`: Cron schedule "cron: '0 0 31 2 *'" attempts to schedule on day 31 of month 2, which never exists on the calendar.
    ```
    - cron: '0 0 31 2 *'
    ```

## Single Points of Failure (Chokepoints)

| Rank | Node Label | Reach (Blast Radius) | SPOF Score | Node ID |
|---|---|---|---|---|
| #1 | `certs/server.crt` | **3 downstream nodes** | 2.82 | `node_1057c88` |
| #2 | `node:20-alpine` | **2 downstream nodes** | 1.76 | `node_f9f1b9a` |
| #3 | `node (&gt;=20.0.0)` | **1 downstream nodes** | 0.82 | `node_4106cd1` |
| #4 | `actions/checkout\@v2` | **2 downstream nodes** | 0.52 | `node_cdc76e1` |
| #5 | `0 0 31 2 *` | **1 downstream nodes** | 0.50 | `node_3973d2c` |
| #6 | `build` | **1 downstream nodes** | 0.32 | `node_28c06de` |

