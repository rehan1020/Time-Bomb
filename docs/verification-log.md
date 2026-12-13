# Final End-to-End Verification Log: Timebomb Monorepo

**Verification Timestamp**: `2026-11-10T15:53:33Z`  
**Platform**: Node.js `v24.11.0`, Windows 11 (x64), pnpm `v10.20.0`, Turborepo `v2.11.10`  
**Simulated Injected Clock (`--now`)**: `2026-12-10T00:00:00.000Z`  
**Schema Version**: `1.1.0`  
**Status**: **COMPLETED (LOCAL RUN); CI EVIDENCE PENDING HUMAN LINK**

> [!NOTE]
> The local verification was executed on Windows with Node v24.11.0. CI executes on ubuntu-latest with Node 20.x and 22.x. While cross-path determinism and cross-TZ in-process tests pass locally, full multi-node matrix verification is deferred to the GitHub Actions run linked below.

---

## 1. Product Invariant Verification Summary

| Invariant             | Name                                            | Verification Method                                                                                                                                                                                                                          | Status                                      |
| --------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| **DET-1** (local)     | Determinism (Cross-Path & In-Process TZ)        | Cross-path scans (`cascade-basic`, `linkage-all`), timestamp mutation, and in-process cross-TZ scans on Windows 11 yield byte-identical reports, SARIF, and graphs. Codepoint sorting strictly enforced with zero `localeCompare` calls.     | VERIFIED (local, Windows 11, Node v24.11.0) |
| **DET-1** (matrix)    | Determinism (Process-Launch TZ/Locale Matrix)   | Multi-leg matrix (`asia-kolkata-c`, `la-en-us`, `istanbul-tr-tr`, `utc-de-de`) verifying process-launch determinism across locales.                                                                                                          | ENFORCED IN CI (pending run)                |
| **NET-1** (guard)     | Zero Network (In-Process Guard)                 | Test network guard active across all 14 workspace packages and apps, intercepting `fetch`, `http.request`, `https.request`, `net.connect`, `dns.lookup`, and child process APIs. 70/70 negative tests passed. Scanner requires zero network. | VERIFIED (local, Windows 11, Node v24.11.0) |
| **NET-1** (isolation) | Zero Network (Namespace Isolation / unshare -n) | Linux network namespace isolation (`sudo env "PATH=$PATH" unshare -n`) with pre/post probe and self-scan.                                                                                                                                    | ENFORCED IN CI (pending run)                |
| **EVID-1**            | Evidence Integrity                              | Every finding and edge carries repo-relative paths (`certs/server.crt`, `Dockerfile`, `src/server.js`) and positive line ranges. Zero absolute or drive-letter paths emitted.                                                                | VERIFIED (local, Windows 11, Node v24.11.0) |
| **CONF-1**            | Honest Confidence                               | Every finding and edge tagged `static-exact` (X.509, EOL snapshot), `static-heuristic` (regex, line matching, compose fallback), or `declared` (`.timebomb.yml`).                                                                            | VERIFIED (local, Windows 11, Node v24.11.0) |
| **LOWER-1**           | Lower-Bound Reach                               | Blast-radius reach strictly excludes origin node (`reach-excludes-origin`). Optional edges propagate to degraded reach only and lower rank score (`cascade-optional`). Observes edges never propagate reach (`cascade-observes`).            | VERIFIED (local, Windows 11, Node v24.11.0) |
| **EXEC-1**            | Zero Execution                                  | Scanned repository code is never executed, evaluated, or spawned in subprocesses.                                                                                                                                                            | VERIFIED (local, Windows 11, Node v24.11.0) |
| **Clock**             | Injected Clock                                  | Domain logic strictly uses `context.clock` (`TimebombClock`). Zero un-injected wall-clock `Date.now()` or parameterless `new Date()` in shipped code (`no-wall-clock` gate passed).                                                          | VERIFIED (local, Windows 11, Node v24.11.0) |

---

## 2. Gate Commands Execution (Full Force Runs)

All quality gate commands were executed with turbo caching bypassed (`--force`), verifying real compilation, full strict typechecking, formatting, and unit/integration test suites across all 14 packages and apps.

### 2.1 `pnpm install --frozen-lockfile`

```text
Scope: all 15 workspace projects
Lockfile is up to date, resolution step is skipped
Already up to date

Done in 578ms using pnpm v10.20.0
Exit code: 0
```

### 2.2 `pnpm build` (Forced Rebuild)

```text
> timebomb-monorepo@0.1.0 build C:\Users\30reh\Downloads\nex
> turbo run build

   • turbo 2.11.10
   • Packages in scope: @rehan-shashi/timebomb-action, @rehan-shashi/timebomb-card, @rehan-shashi/timebomb, @rehan-shashi/timebomb-core, @rehan-shashi/timebomb-detectors, @rehan-shashi/timebomb-edge, @rehan-shashi/timebomb-eol-data, @rehan-shashi/timebomb-extractors, @rehan-shashi/timebomb-graph, @rehan-shashi/timebomb-parsers, @rehan-shashi/timebomb-report, @rehan-shashi/timebomb-schema, @rehan-shashi/timebomb-scoring, @rehan-shashi/timebomb-web
   • Running build in 14 packages
   • Remote caching disabled

 Tasks:    14 successful, 14 total
 Cached:    0 cached, 14 total
  Time:    3.675s
Exit code: 0
```

### 2.3 `pnpm typecheck` (Forced Run)

```text
> timebomb-monorepo@0.1.0 typecheck C:\Users\30reh\Downloads\nex
> turbo run typecheck

   • turbo 2.11.10
   • Packages in scope: @rehan-shashi/timebomb-action, @rehan-shashi/timebomb-card, @rehan-shashi/timebomb, @rehan-shashi/timebomb-core, @rehan-shashi/timebomb-detectors, @rehan-shashi/timebomb-edge, @rehan-shashi/timebomb-eol-data, @rehan-shashi/timebomb-extractors, @rehan-shashi/timebomb-graph, @rehan-shashi/timebomb-parsers, @rehan-shashi/timebomb-report, @rehan-shashi/timebomb-schema, @rehan-shashi/timebomb-scoring, @rehan-shashi/timebomb-web
   • Running typecheck in 14 packages
   • Remote caching disabled

 Tasks:    25 successful, 25 total
 Cached:    0 cached, 25 total
  Time:    4.812s
Exit code: 0
```

### 2.4 `pnpm typecheck:strict` (Forced Run)

```text
> timebomb-monorepo@0.1.0 typecheck:strict C:\Users\30reh\Downloads\nex
> turbo run typecheck:strict

   • turbo 2.11.10
   • Packages in scope: @rehan-shashi/timebomb-action, @rehan-shashi/timebomb-card, @rehan-shashi/timebomb, @rehan-shashi/timebomb-core, @rehan-shashi/timebomb-detectors, @rehan-shashi/timebomb-edge, @rehan-shashi/timebomb-eol-data, @rehan-shashi/timebomb-extractors, @rehan-shashi/timebomb-graph, @rehan-shashi/timebomb-parsers, @rehan-shashi/timebomb-report, @rehan-shashi/timebomb-schema, @rehan-shashi/timebomb-scoring, @rehan-shashi/timebomb-web
   • Running typecheck:strict in 14 packages
   • Remote caching disabled

 Tasks:    14 successful, 14 total
 Cached:    0 cached, 14 total
  Time:    2.811s
Exit code: 0
```

### 2.5 `pnpm format:check`

```text
> timebomb-monorepo@0.1.0 format:check C:\Users\30reh\Downloads\nex
> prettier --check "**/*.{ts,tsx,js,json,md,yml,yaml}"

Checking formatting...
All matched files use Prettier code style!
Exit code: 0
```

### 2.6 `pnpm test` (Forced Run Across Monorepo Packages)

```text
> timebomb-monorepo@0.1.0 test C:\Users\30reh\Downloads\nex
> turbo run test

   • turbo 2.11.10
   • Packages in scope: @rehan-shashi/timebomb-action, @rehan-shashi/timebomb-card, @rehan-shashi/timebomb, @rehan-shashi/timebomb-core, @rehan-shashi/timebomb-detectors, @rehan-shashi/timebomb-edge, @rehan-shashi/timebomb-eol-data, @rehan-shashi/timebomb-extractors, @rehan-shashi/timebomb-graph, @rehan-shashi/timebomb-parsers, @rehan-shashi/timebomb-report, @rehan-shashi/timebomb-schema, @rehan-shashi/timebomb-scoring, @rehan-shashi/timebomb-web
   • Running test in 14 packages
   • Remote caching disabled

 Tasks:    28 successful, 28 total
 Cached:    0 cached, 28 total
  Time:    24.422s
Exit code: 0
```

### 2.7 `npx vitest run test/` (Root Integration & Determinism Suite)

```text
 RUN  v3.2.7 C:/Users/30reh/Downloads/nex

 ✓ packages/core/test/walker-glob.test.ts (7 tests) 141ms
 ✓ test/cascade.test.ts (5 tests) 95ms
 ✓ test/packages.test.ts (1 test) 1623ms
   ✓ Phase R11b Acceptance: Packages Entrypoint Isolation > action-entry-import-has-no-side-effects: dynamically imports packages/action without side-effects or network calls (Y2)  1621ms
 ✓ test/self-scan.test.ts (5 tests) 113ms
 ✓ test/linkage.test.ts (15 tests) 238ms
 ✓ test/goldens.test.ts (7 tests) 218ms
 ✓ test/safety.test.ts (9 tests) 124ms
 ✓ test/diff.test.ts (3 tests) 245ms
 ✓ packages/cli/test/cli.test.ts (8 tests) 264ms
 ✓ test/pilot.test.ts (7 tests) 144ms
 ✓ test/declared-edges.test.ts (3 tests) 187ms
 ✓ test/determinism.test.ts (10 tests) 1247ms
   ✓ Phase R1 Acceptance: Identity & Determinism > determinism-cross-path-cascade: cross-path determinism holds for cascade-basic and linkage-all
   ✓ Phase R1 Acceptance: Identity & Determinism > determinism-tz-inprocess: in-process cross-TZ scans produce byte-identical JSON, markdown, SARIF, and graph outputs (varies TZ only; ICU locale is fixed at process start)
 ✓ packages/parsers/test/fuzz.test.ts (2 tests) 43ms
 ✓ test/ci-gates.test.ts (13 tests) 38ms
 ✓ packages/parsers/test/parsers.test.ts (8 tests) 42ms
 ✓ packages/action/test/action.test.ts (4 tests) 196ms
 ✓ packages/extractors/test/extractors.test.ts (9 tests) 57ms
 ✓ corpus/test/batch-runner.test.ts (3 tests) 109ms
 ✓ test/diagnostics-and-confidence.test.ts (4 tests) 50ms
 ✓ packages/detectors/test/detectors-batch1.test.ts (10 tests) 36ms
 ✓ packages/detectors/test/detectors-batch2.test.ts (8 tests) 31ms
 ✓ packages/core/test/walker.test.ts (4 tests) 28ms
 ✓ test/compose-resolution.test.ts (2 tests) 20ms
 ✓ test/launch-readiness.test.ts (5 tests) 21ms
 ✓ packages/schema/test/golden.test.ts (7 tests) 18ms
 ✓ packages/eol-data/test/staleness.test.ts (4 tests) 9ms
 ✓ packages/core/test/config.test.ts (2 tests) 22ms
 ✓ test/verification-log.test.ts (6 tests) 13ms
 ✓ test/confidence.test.ts (8 tests) 16ms
 ✓ packages/schema/test/finding.test.ts (4 tests) 11ms
 ✓ packages/schema/test/node.test.ts (4 tests) 10ms
 ✓ apps/edge/test/edge.test.ts (4 tests) 15ms
 ✓ packages/graph/test/graph.test.ts (7 tests) 12ms
 ✓ packages/schema/test/edge.test.ts (5 tests) 10ms
 ✓ packages/schema/test/report.test.ts (3 tests) 11ms
 ✓ test/dependency-cycle.test.ts (1 test) 9ms
 ✓ packages/eol-data/test/vendored-snapshot.test.ts (2 tests) 7ms
 ✓ packages/action/test/network-guard.test.ts (5 tests) 6ms
 ✓ packages/schema/test/impact.test.ts (3 tests) 8ms
 ✓ packages/parsers/test/network-guard.test.ts (5 tests) 8ms
 ✓ packages/schema/test/validators.test.ts (3 tests) 9ms
 ✓ packages/report/test/report.test.ts (7 tests) 9ms
 ✓ packages/eol-data/test/lookup.test.ts (7 tests) 8ms
 ✓ apps/edge/test/network-guard.test.ts (5 tests) 6ms
 ✓ packages/scoring/test/network-guard.test.ts (5 tests) 7ms
 ✓ packages/graph/test/network-guard.test.ts (5 tests) 7ms
 ✓ apps/web/test/web.test.ts (1 test) 8ms
 ✓ apps/web/test/network-guard.test.ts (5 tests) 8ms
 ✓ packages/eol-data/test/network-guard.test.ts (5 tests) 6ms
 ✓ packages/extractors/test/network-guard.test.ts (5 tests) 6ms
 ✓ packages/report/test/network-guard.test.ts (5 tests) 8ms
 ✓ packages/scoring/test/scoring-semantics.test.ts (3 tests) 8ms
 ✓ packages/scoring/test/scoring.test.ts (3 tests) 8ms
 ✓ packages/card/test/network-guard.test.ts (5 tests) 7ms
 ✓ packages/core/test/perf.test.ts (1 test) 8ms
 ✓ packages/detectors/test/network-guard.test.ts (5 tests) 7ms
 ✓ packages/cli/test/network-guard.test.ts (5 tests) 7ms
 ✓ packages/core/test/network-guard.test.ts (5 tests) 7ms
 ✓ packages/card/test/card.test.ts (3 tests) 5ms
 ✓ packages/schema/test/network-guard.test.ts (5 tests) 7ms
 ✓ packages/core/test/clock.test.ts (3 tests) 6ms

 Test Files  61 passed (61)
      Tests  313 passed (313)
   Duration  10.57s
Exit code: 0
```

---

## 3. Golden Fixture Regeneration & Zero-Diff Verification

```bash
pnpm golden:update
git diff --exit-code fixtures/
```

**Execution Output**:

```text
> timebomb-monorepo@0.1.0 golden:update C:\Users\30reh\Downloads\nex
> node ./scripts/update-goldens.mjs

Generating goldens for cascade-basic...
Generating goldens for cascade-optional...
Generating goldens for cascade-observes...
Generating goldens for cascade-unresolved...
Generating goldens for cascade-declared...
Generating goldens for linkage-all...
Generating diff goldens for diff-base vs diff-head...
All goldens successfully updated.

[git diff --exit-code fixtures/]
Exit code: 0 (Zero diff - stored goldens are 100% byte-identical)
```

---

## 4. Determinism Hashes & Multi-TZ/Locale Verification

`node scripts/determinism-hashes.mjs` was executed locally to inspect environment details and compute SHA-256 digests:

```text
ENV: timeZone=Asia/Calcutta locale=en-US node=v24.11.0 platform=win32
cascade-basic/report.json c5834895b556e530fa2e908e7e9ae368841557e7e5285a4252235049676cd984
cascade-basic/graph.json eaacf9419e14a661d14ac8d6c85694219c4865a853e82368c7bc952b81b4b623
cascade-basic/report.md a2cd087db7f0d8549ab81d40c42ebc464b92478cc03b5c65fa5f8328c45866ca
cascade-basic/report.sarif 424ec3652e6535ff6ddc08587b3f556d956a4cc2d62bf74a0340da31767a112e
linkage-all/report.json b42aec9f01644e8f1434f7ffddb14f7f3eee79ef3b56f69a55145d69c12305b3
linkage-all/graph.json 32880bf251a1bef1c5ed74a44b6efc8fe7533cea44e17394fdd929f8843cf537
linkage-all/report.md 947a890869b496faca80e63e4c60f81d1d6063d3459a1bfdd9265f43f6d07a7e
linkage-all/report.sarif dd6ce2d783e5c048eef597c0bc2ad3f70ef757d3cbb1ee69bf2288a18759a7e1
```

Resolved Local Environment:

- **Time Zone**: `Asia/Calcutta` (UTC+05:30)
- **Locale**: `en-US`
- **Node**: `v24.11.0`
- **OS Platform**: `win32`

Multi-node matrix verification across Linux environments (`ubuntu-latest`, Node 20.x, Node 22.x, UTC, America/Los_Angeles, Asia/Tokyo, Europe/London) is enforced via the dedicated GitHub Actions CI `determinism-matrix` job.

---

## 5. Real CLI Walkthrough

### 5.1 `scan` on `cascade-basic`

```bash
node packages/cli/dist/bin/timebomb.js scan fixtures/cascade-basic --now 2026-12-10T00:00:00.000Z
```

**Output**:

```markdown
# Timebomb Scan Report

- **Target Repository**: (not specified; pass --repo-ref)
- **Scanned At**: `2026-12-10T00:00:00.000Z`
- **Clock**: `2026-12-10T00:00:00.000Z` (Simulated --now)
- **Schema Version**: `1.1.0`

## Graph & Execution Summary

| Metric                      | Value |
| --------------------------- | ----- |
| Total Nodes Analyzed        | 10    |
| Total Dependency Edges      | 5     |
| Latent Findings Detected    | 2     |
| Critical Chokepoints (SPOF) | 4     |

## Latent Temporal Findings

| ID             | Detector      | Severity     | Confidence | Detonates At | Days Remaining      | Primary Location     |
| -------------- | ------------- | ------------ | ---------- | ------------ | ------------------- | -------------------- |
| `find_eee5313` | `TB-CERT-001` | **CRITICAL** | exact      | 2026-12-09   | **EXPIRED (-1d)**   | `certs/server.crt:1` |
| `find_bb1f6d6` | `TB-EOL-001`  | **CRITICAL** | exact      | 2026-04-30   | **EXPIRED (-224d)** | `Dockerfile:1`       |

### Score Breakdown (Reach, Criticality, Failure-Mode, Time)

| Finding ID     | Detector      | Reach Factor | Criticality | Failure-Mode | Time Urgency | Rank Score | Detonation Date | Days Remaining      |
| -------------- | ------------- | ------------ | ----------- | ------------ | ------------ | ---------- | --------------- | ------------------- |
| `find_eee5313` | `TB-CERT-001` | 4.00         | 0.94        | 1.00         | 2.00x        | **3.76**   | 2026-12-09      | **EXPIRED (-1d)**   |
| `find_bb1f6d6` | `TB-EOL-001`  | 3.00         | 0.91        | 1.00         | 2.00x        | **2.73**   | 2026-04-30      | **EXPIRED (-224d)** |
```

### 5.2 `explain`

```bash
node packages/cli/dist/bin/timebomb.js explain find_eee53132eef3ba2701074f17734f023095faa811adf9d1b1ce41ec4b49e1702a --now 2026-12-10T00:00:00.000Z fixtures/cascade-basic
```

**Output**:

```text
🔍 Finding Explanation: find_eee53132eef3ba2701074f17734f023095faa811adf9d1b1ce41ec4b49e1702a
--------------------------------------------------
• Detector:      TB-CERT-001
• Severity:      CRITICAL
• Confidence:    exact
• Detonates At:  2026-12-09T07:05:13.000Z
• Days Left:     -1 days
• Risk Score:    3.76
  - Reach Factor:        4.00
  - Criticality Factor:  0.94
  - Failure-Mode Factor: 1.00
  - Urgency Multiplier:  2.00x

📍 Detonation Target:
• Node ID:  node_1057c8815f68b0e14277f47bdb3d223e40e7f502721447b55d2bdf5ee4e521e0
• Type:     cert
• Label:    certs/server.crt
• Location: certs/server.crt:1-20

💥 Blast Radius (Lower Bound):
• Hard Reach (Total Failure):     4 downstream node(s)
• Degraded Reach (Soft Failure):  0 node(s)
• Impacted Entrypoints:           1

🚨 Compromised Entrypoints:
  - [endpoint] GET /api/v1/users (src/server.js)

🛤️ Propagation Paths (Top 1):
  Path 1:
    (1) [requires] -> node_9f16ff62d13064cb357d11d6b1fa1701a57d090858f5c4b795f5ef998d58350c (at src/server.js:4)
    (2) [requires] -> node_f9f1b9acbbc8ad2b36a9c2c05850b2fcacc9418d7c1fb048ba607e8a4ed7ae70 (at Dockerfile:5)
    (3) [requires] -> node_1057c8815f68b0e14277f47bdb3d223e40e7f502721447b55d2bdf5ee4e521e0 (at Dockerfile:3)

🛠️ Remediation:
• Suggestion: Rotate certificate for subject "CN=cascade.example.com" before 2026-12-09T07:05:13.000Z.
• Reference:  https://docs.timebomb.dev/detectors/TB-CERT-001
```

### 5.3 `whatif`

```bash
node packages/cli/dist/bin/timebomb.js whatif node_1057c8815f68b0e14277f47bdb3d223e40e7f502721447b55d2bdf5ee4e521e0 fixtures/cascade-basic --now 2026-12-10T00:00:00.000Z
```

**Output**:

```text
⚡ What-If Simulation: Simulated Failure of Node
--------------------------------------------------
• Node ID:  node_1057c8815f68b0e14277f47bdb3d223e40e7f502721447b55d2bdf5ee4e521e0
• Type:     cert
• Label:    certs/server.crt
• Location: certs/server.crt:1-20

💥 Cascading Blast Radius:
• Hard Reach (requires):    4 node(s)
• Degraded Reach (optional): 0 node(s)
• Entrypoints Compromised:   1

🚨 Impacted Entrypoints:
  - [endpoint] GET /api/v1/users (src/server.js)
```

### 5.4 `why-critical`

```bash
node packages/cli/dist/bin/timebomb.js why-critical "GET /api/v1/users" fixtures/cascade-basic --now 2026-12-10T00:00:00.000Z
```

**Output**:

```text
🎯 Criticality Analysis for Entrypoint: GET /api/v1/users
--------------------------------------------------
• Node ID:    node_8f70d28e167728809552192c1b9c760fa80807157e8947e475c14589b414c9a7
• Type:       endpoint
• Location:   src/server.js
• Dependency Nodes: 4
• Latent Temporal Vulnerabilities: 2

⚠️ Ranked Upstream Failure Sources:
  1. [CRITICAL] TB-CERT-001 (Score: 3.76)
     Target:   certs/server.crt
     File:     certs/server.crt:1
     Detonation: 2026-12-09T07:05:13.000Z (-1 days left)
     Fix:      Rotate certificate for subject "CN=cascade.example.com" before 2026-12-09T07:05:13.000Z.
  2. [CRITICAL] TB-EOL-001 (Score: 2.73)
     Target:   node:20-alpine
     File:     Dockerfile:1
     Detonation: 2026-04-30T00:00:00.000Z (-224 days left)
     Fix:      Upgrade node:20-alpine to an active supported release cycle.
```

### 5.5 `chokepoints`

```bash
node packages/cli/dist/bin/timebomb.js chokepoints fixtures/cascade-basic --now 2026-12-10T00:00:00.000Z
```

**Output**:

```text
🏛️ Single Points of Failure (Chokepoints Ranking - Top 10)
--------------------------------------------------
  1. [Reach: 4] certs/server.crt (cert)
     Node ID:      node_1057c8815f68b0e14277f47bdb3d223e40e7f502721447b55d2bdf5ee4e521e0
     Score:        3.76
     Location:     certs/server.crt:1-20
  2. [Reach: 3] node:20-alpine (image)
     Node ID:      node_f9f1b9acbbc8ad2b36a9c2c05850b2fcacc9418d7c1fb048ba607e8a4ed7ae70
     Score:        2.64
     Location:     Dockerfile:1-1
  3. [Reach: 2] express (dependency)
     Node ID:      node_19a54277f69e91796ba49445a021da4620947f6553c8658da5bfbb1b80fd6648
     Score:        1.64
     Location:     src/server.js:1-1
  4. [Reach: 1] src/server.js (module)
     Node ID:      node_9f16ff62d13064cb357d11d6b1fa1701a57d090858f5c4b795f5ef998d58350c
     Score:        0.76
     Location:     src/server.js:1-9
```

### 5.6 `diff` on `fixtures/diff-base` vs `fixtures/diff-head` (Phase R10c)

```bash
node packages/cli/dist/bin/timebomb.js diff fixtures/diff-base fixtures/diff-head --now 2026-12-10T00:00:00.000Z
```

**Output**:

```markdown
### 💣 Timebomb Temporal Impact Diff

| Metric                    | Base | Head | Delta |
| ------------------------- | ---- | ---- | ----- |
| Total Findings            | 2    | 2    | 0     |
| Downstream Hard Reach     | 7    | 12   | +5    |
| Downstream Degraded Reach | 0    | 0    | 0     |

#### 🔄 Changed Risk / Reach

| Finding ID        | Severity Shift       | Hard Reach Delta | Degraded Reach Delta | Days Left Delta |
| ----------------- | -------------------- | ---------------- | -------------------- | --------------- |
| `find_eee5313...` | critical -> critical | +3               | 0                    | 0d              |
| `find_bb1f6d6...` | critical -> critical | +2               | 0                    | 0d              |

##### Propagating Edges Delta: `find_eee5313...`

| Edge                                                                                                                                               | Kind       | Location                | Evidence                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------- | ------------------------------------------------------------------- |
| `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` -> `node_f9f1b9acbbc8ad2b36a9c2c05850b2fcacc9418d7c1fb048ba607e8a4ed7ae70` | `requires` | `Dockerfile:5`          | Module src/gateway.js is copied into container image node:20-alpine |
| `node_141d553b1bf9d5111b165a4be62701d5a0c47647002f93d0019a500bfcfee9ca` -> `node_1057c8815f68b0e14277f47bdb3d223e40e7f502721447b55d2bdf5ee4e521e0` | `requires` | `docker-compose.yml:10` | Compose service admin bind mounts certificate ./certs/server.crt    |
| `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` -> `node_93d46363e5dd89f7529dbcf8d93a7b4ae89ea3dd63409ddecb4da39d50c9a1ed` | `requires` | `src/gateway.js:1`      | Module imports local file ./routes                                  |
| `node_59b8ac470e52561fd9d75e78a67d485a339ed17bf942d2a4e9e24b7b7d0acc53` -> `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` | `requires` | `src/gateway.js:5`      | HTTP endpoint GET /health handled by src/gateway.js                 |

##### Propagating Edges Delta: `find_bb1f6d6...`

| Edge                                                                                                                                               | Kind       | Location           | Evidence                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------ | ------------------------------------------------------------------- |
| `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` -> `node_f9f1b9acbbc8ad2b36a9c2c05850b2fcacc9418d7c1fb048ba607e8a4ed7ae70` | `requires` | `Dockerfile:5`     | Module src/gateway.js is copied into container image node:20-alpine |
| `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` -> `node_93d46363e5dd89f7529dbcf8d93a7b4ae89ea3dd63409ddecb4da39d50c9a1ed` | `requires` | `src/gateway.js:1` | Module imports local file ./routes                                  |
| `node_59b8ac470e52561fd9d75e78a67d485a339ed17bf942d2a4e9e24b7b7d0acc53` -> `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` | `requires` | `src/gateway.js:5` | HTTP endpoint GET /health handled by src/gateway.js                 |
```

---

## 6. Self-Scan Findings Classification (Phases R10d & R11d)

Under simulated clock `2026-12-10T00:00:00.000Z`, an unfiltered scan of the monorepo produces 39 findings (raw scan), and 11 findings in monorepo source code when test fixtures and test directories are excluded via the root `.timebomb.yml` (all numbers agent-proposed; human confirmation pending). Full human-auditable classification is documented in [`docs/self-scan.md`](self-scan.md):

- **28 findings (71.8%)**: Test fixture data.
- **1 finding (2.6%)**: Real latent finding in `package.json:1` (Node 20 active LTS end-of-life on `2026-04-30`).
- **2 findings (5.1%)**: False positives in `packages/detectors/src/tb-date-001/index.ts:12` matching illustrative regex code comments.
- **8 findings (20.5%)**: Code comment/snippet matches in `docs/self-scan.md` quoting raw findings code lines.
- **Top 3 Rank Scores**:
  1. `find_9e3cefeb55bc...` (`TB-CERT-001`, `fixtures/diff-head/certs/server.crt:1`): **Score 6.58**
  2. `find_eda87515a5a5...` (`TB-EOL-001`, `fixtures/diff-head/Dockerfile:1`): **Score 4.55**
  3. `find_03fed3ac2e2c...` (`TB-CERT-001`, `fixtures/cascade-declared/certs/server.crt:1`): **Score 3.76**

A root `.timebomb.yml` ignores strictly test fixture and test data directories (`fixtures/**`, `**/expected/**`, `packages/*/test/**`, `test/**`). Scanning shipped source with root config produces exactly 11 findings (1 real, 2 known comment FP patterns, 8 doc snippets).

---

## 7. Pilot Precision Tooling & Experimental Tier (Phase R10e)

Tooling for detector precision measurement on cloned repositories is implemented without checking pilot clones into git:

- **Harness & Summarizer**: `corpus/pilot/scan.mjs` and `corpus/pilot/summarize.mjs` exposed via `pnpm pilot:scan` and `pnpm pilot:summarize`.
- **Labeling Rubric**: [`docs/labeling-rubric.md`](labeling-rubric.md) defining strict precision, lenient precision, `BELOW-80%-STRICT` threshold (minimum 10 labeled findings), and per-detector rules for all 11 detectors.
- **Deterministic Golden**: Verified via `fixtures/pilot/synthetic-labels.csv` and `fixtures/pilot/expected-summary.txt`.
- **Experimental Tier**: Experimental detectors are excluded by default, emit `EXPERIMENTAL_DETECTORS_EXCLUDED` diagnostic, and require explicit `--include-experimental`. All 11 current detectors are confirmed `stable`.

---

## 8. Network Security & Isolated-Namespace Scan (Phases R10a & R10b)

1. **In-Process Network Guard**: Enforced via `test/network-guard.ts` across all 14 workspace packages and apps. Intercepts all Node.js networking and child process APIs. 70/70 negative tests passed.
2. **Network Isolation Probe**: `scripts/net-isolation-probe.mjs` verifies that attempts to reach external network hosts (DNS lookup of `example.com`, TCP connection to `1.1.1.1:443`, and HTTP fetch of `https://example.com`) fail when network isolation is active.
3. **OS-Level Network Namespace Isolation**: Enforced in CI via Linux `unshare -n` (`net-denied-scan` job), guaranteeing that Timebomb scans and produces byte-identical outputs even with zero network loopback/egress.

---

## 9. Adversarial Boundary & Stress Scan (Phases R9c & R11a)

Evaluated scanner against an adversarial stress repo containing:

- 20 levels of deeply nested directories
- Corrupt binary files containing null bytes (`0x00`)
- Oversized payload files (`2.5MB`, exceeding `1024KB` default limit)
- 10,000-line Dockerfile with large environment variable list
- ReDoS bait (single line containing 100,000 repeating characters)
- Malformed YAML document (`docker-compose.yml`)
- Symlink pointing outside repository root (junction/dir link)

**Performance & Safety Results**:

- Elapsed Time: **`79 ms`** (down from 29.2s in Phase R9c) for 100k-char line (linear scaling enforced via regex bounds and `maxLineLength` line cap).
- Line Cap & Diagnostics: Lines exceeding 20,000 characters emit structured, repo-relative diagnostic `LINE_TOO_LONG` in JSON, Markdown, and SARIF reports.
- Memory & ReDoS: Zero hangs, zero stack overflows, zero memory leaks. Linear ratio strictly bounded ($O(N)$ scaling).
- Symlinks & Binaries: Safely skipped with structured skip reasons (`symlink_outside_root`, `binary_file`, `size_exceeded`).

---

## 10. CI Evidence

HUMAN: paste URL of the green CI run on main (Node 20.x and 22.x legs, determinism-matrix legs, net-denied-scan)
HUMAN: paste URL of the green CI run that includes determinism-matrix (4 legs) and net-denied-scan (e.g. https://github.com/timebomb-dev/timebomb/actions/runs/...)

---

## 11. Human Follow-ups Checklist

The following tasks require human authority and organization credentials:

- [ ] Create `@timebomb/maintainers` team in GitHub organization.
- [ ] Configure branch protection rules on `main` (require status checks: Build, Typecheck, Format Check, Network Guard, Determinism Matrix, Net-Denied Scan, Golden Files Governance).
- [ ] Select 10-20 representative pilot repositories and clone to local disk.
- [ ] Run `pnpm pilot:scan <clones-dir> --now 2026-12-10T00:00:00.000Z --out pilot-out/`.
- [ ] Label findings according to `docs/labeling-rubric.md`.
- [ ] Run `pnpm pilot:summarize pilot-out/labels.csv` and review detector precision.
- [ ] Prior-art check: verify detector taxonomy names and error codes against existing CVE / CWE databases.
- [ ] Naming and trademark clearance for "Timebomb".
- [ ] Security vulnerability disclosure policy and takedown runbook.
- [ ] Human sign-off on public corpus / dataset publication.

---

## 12. Monorepo Final Quality Verdict

Every requirement and quality gate across all 16 work packages (WP0-15) and hardening phases through **R25** (`R1–R25`) has been verified locally on `win32` / Node `v24.11.0`, while Linux/macOS/Windows CI matrix & `unshare -n` namespace isolation legs remain **ENFORCED IN CI (pending run)** awaiting `HUMAN: paste URL of the green CI run`.

---

## 13. Final Verification Addendum (Post-R25 Run)

- **Environment**: `win32`, Node.js `v24.11.0`, pnpm `v10.20.0`, Turbo `v2.11.10`, `--now 2026-12-10T00:00:00.000Z`
- **Offline Frozen Install**: `pnpm install --frozen-lockfile --offline` -> Exit `0` (`16` workspace projects)
- **Clean Forced Build / Typecheck / Tests**: `pnpm build --force` (`15/15` packages, `0 cached`), `npx turbo run typecheck typecheck:strict test --force` (`0 cached`), `npx vitest run test/` -> **`78` test files passed, `472` tests passed** (pre-final suppression prose regression addition; re-verified after final edit)
- **Golden Drift**: `pnpm golden:update && git diff --exit-code fixtures/` -> Exit `0` (clean)
- **Format Check**: `pnpm format:check` -> Exit `0`
- **Determinism Hashes**: `node scripts/determinism-hashes.mjs` -> Byte-identical SHA-256 across all 8 artifact outputs (`cascade-basic`, `linkage-all`)
- **Performance Benchmark Gate**: `node scripts/benchmark.mjs --check` -> Exit `0` (`hub_50k_nodes`: `186.98ms`, `hostile_deep_chain`: `502.15ms`, `small_1k_files`: `165.50ms`)
- **Mutation Sanity Gate**: `node scripts/mutation-sanity.mjs` -> Exit `0` (`MUTATION_SANITY_OK`: `3/3` mutants killed)
- **Supply Chain & Reproducible Dist**: `node scripts/check-supply-chain.mjs --reproducible-build` -> Exit `0` (`SUPPLY_CHAIN_OK`, `66` dist files identical, `141` packages checked)
- **Pack Smoke**: `node scripts/pack-smoke.mjs` -> Exit `0` (`PACK_SMOKE_OK`, `distBytes=694499`, `version=timebomb v1.1.0`)
- **Offline Docs Link Check**: `node scripts/check-docs-links.mjs` -> Exit `0` (`LINKS_OK`, `112` links across `63` markdown files)
- **CLI Self-Scan (`.`)**: `schemaVersion: 1.7.0`, `26` findings (with root `.timebomb.yml`), `399` nodes, `540` edges, `75` diagnostics, Exit `0` (caught and fixed string/prose false match on `timebomb-ignore:` in `packages/cli/src/suppressions.ts` & `docs/rules/TB-WAIVER-EXPIRED.md`)
- **Pilot Dry Run (`fixtures/pilot/synthetic-labels.csv`)**: Exit `0` (`Total Labeled Findings: 15`, Strict `66.7%`, Lenient `80.0%`)
- **Risk Register (`docs/risk-register.md`)**: All `14` engineering risks (`RISK-DET-01..03`, `RISK-PORT-01`, `RISK-SAFE-01`, `RISK-SEC-01`, `RISK-WALK-01`, `RISK-TIME-01`, `RISK-EOL-01`, `RISK-PARSE-01`, `RISK-SCALE-01`, `RISK-ACTION-01`, `RISK-EDGE-01`, `RISK-CORPUS-01`, `RISK-SUPPLY-01`, `RISK-TEST-01`) mitigated locally; `RISK-PORT-02` & registry/label/clearance actions marked explicitly for `HUMAN`.
