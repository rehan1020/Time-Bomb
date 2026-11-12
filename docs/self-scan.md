# Timebomb Self-Scan Classification & Baseline

> **Status**: agent-proposed; human confirmation pending
> **Simulated Clock**: `2026-12-10T00:00:00.000Z`
> **Monorepo Target**: `timebomb` root (`.`)

---

## 1. Executive Summary

A full static analysis self-scan of the repository root with simulated clock `--now 2026-12-10T00:00:00.000Z` detects **39 latent temporal findings** prior to test-data ignore configuration (raw scan), and **11 latent temporal findings** in monorepo source code when test fixtures and test directories are excluded via the root `.timebomb.yml` (all numbers agent-proposed; human confirmation pending).

| Scan Scope                                   | Total Findings | Real     | Fixture / Test Data | False Positive / Doc Snippets | Unsure |
| -------------------------------------------- | -------------- | -------- | ------------------- | ----------------------------- | ------ |
| **Raw Root Scan (No ignore config)**         | 39             | 1 (2.6%) | 28 (71.8%)          | 10 (25.6%)                    | 0      |
| **Shipped Code (With root `.timebomb.yml`)** | 11             | 1 (9.1%) | 0 (0.0%)            | 10 (90.9%)                    | 0      |

---

## 2. Top-3 Findings by Multi-Factor Rank Score

The top 3 ranked latent findings by blast-radius composite score (Reach × Criticality × FailureMode):

1. **#1 Rank Score: 6.58** — `find_9e3cefeb55bc...` (`TB-CERT-001`)
   - **Location**: `fixtures/diff-head/certs/server.crt:1`
   - **Severity / Confidence**: **CRITICAL** / `exact`
   - **Classification**: `fixture/test-data` (expired X.509 server certificate in test fixture)
   - **Blast Radius**: 7 downstream reachable nodes (hardReach: 7, degradedReach: 0)

2. **#2 Rank Score: 4.55** — `find_eda87515a5a5...` (`TB-EOL-001`)
   - **Location**: `fixtures/diff-head/Dockerfile:1`
   - **Severity / Confidence**: **CRITICAL** / `exact`
   - **Classification**: `fixture/test-data` (Node.js 20 Alpine base image past EOL under simulated clock)
   - **Blast Radius**: 5 downstream reachable nodes (hardReach: 5, degradedReach: 0)

3. **#3 Rank Score: 3.76** — `find_03fed3ac2e2c...` (`TB-CERT-001`)
   - **Location**: `fixtures/cascade-declared/certs/server.crt:1`
   - **Severity / Confidence**: **CRITICAL** / `exact`
   - **Classification**: `fixture/test-data` (expired X.509 certificate in declared cascade fixture)
   - **Blast Radius**: 5 downstream reachable nodes (hardReach: 5, degradedReach: 0)

---

## 3. Shipped Code Findings & Open Follow-ups

When scanning monorepo code with test data ignored, 11 findings remain (agent-proposed; human confirmation pending): 1 real finding in `package.json:1`, 2 false positives in `packages/detectors/src/tb-date-001/index.ts:12`, and 8 illustrative documentation snippets in `docs/self-scan.md` quoting raw code lines. Each primary real or false-positive pattern is tracked below:

### Follow-up TB-FOLLOWUP-01: Root Node.js Engine Target EOL (Real)

- **Finding ID**: `find_8a44a2c62c28...`
- **Detector**: `TB-EOL-001`
- **Location**: `package.json:1`
- **Evidence**: `"node": ">=20.0.0"`
- **Agent Classification**: **REAL** (agent-proposed; human confirmation pending)
- **Reasoning**: Under simulated clock `2026-12-10`, Node.js 20.x reached official end-of-life on `2026-04-30` (which is 224 days in the past relative to the simulated project clock). The engine requirement in root `package.json` permits `"node": ">=20.0.0"`.
- **Recommended Action**: See ADR 004 (`docs/decisions/004-supported-runtimes.md`) for proposed runtime policy options: (1) bump root `package.json` engines to `>=22.0.0` and drop 20.x from CI matrix, (2) keep 20.x as a courtesy leg with documented EOL status, or (3) keep current behavior. Note that Node 20 EOL is already in the past relative to the project clock. Do not alter repo content now to hide findings.

### Follow-up TB-FOLLOWUP-02: Comment Regex Example Matching in Detector (False Positive)

- **Finding IDs**: `find_0b081b1881ac...` (2 matches)
- **Detector**: `TB-DATE-001`
- **Location**: `packages/detectors/src/tb-date-001/index.ts:11`
- **Evidence**: `// Matches comparisons with hardcoded ISO dates: e.g. < new Date('2026-12-31')`
- **Agent Classification**: **FALSE-POSITIVE** (agent-proposed; human confirmation pending)
- **Reasoning**: The detector's line scanner heuristic matches date literals inside code comment documentation explaining regex behavior.
- **Recommended Action**: Documented in `docs/taxonomy.md` under Known False-Positive Patterns. Consider comment-stripping or AST awareness in future scanner enhancements.

---

## 4. Complete Findings Classification Table (All 47 Findings)

> Note: All classifications below are **agent-proposed; human confirmation pending**.

| Finding ID        | Detector         | Location                                               | Severity | Confidence | Evidence Snippet                                     | Agent Classification  | Reasoning                                                                                                  |
| ----------------- | ---------------- | ------------------------------------------------------ | -------- | ---------- | ---------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------- |
| `find_03fed3a...` | `TB-CERT-001`    | `fixtures/cascade-declared/certs/server.crt:1`         | critical | exact      | `Subject: CN=cascade.example.com Valid To: Dec  9 0` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_0b081b1...` | `TB-DATE-001`    | `packages/detectors/src/tb-date-001/index.ts:11`       | high     | heuristic  | `// Matches comparisons with hardcoded ISO dates: e` | **false-positive**    | Code comment in detector implementation matching regex pattern                                             |
| `find_0b081b1...` | `TB-DATE-001`    | `packages/detectors/src/tb-date-001/index.ts:11`       | high     | heuristic  | `// Matches comparisons with hardcoded ISO dates: e` | **false-positive**    | Code comment in detector implementation matching regex pattern                                             |
| `find_0f3f9e2...` | `TB-CERT-001`    | `fixtures/cascade-optional/certs/server.crt:1`         | critical | exact      | `Subject: CN=cascade.example.com Valid To: Dec  9 0` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_13734ec...` | `TB-LEAP-001`    | `packages/detectors/test/detectors-batch2.test.ts:66`  | low      | heuristic  | `const code = parseFile('calc.ts', 'const secondsIn` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_13bdf5f...` | `TB-TODO-001`    | `fixtures/wp2-parsers/sample.py:4`                     | medium   | heuristic  | `# FIXME(2027): remove sunset grace period`          | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_1a31077...` | `TB-EOL-001`     | `fixtures/wp2-parsers/Dockerfile:1`                    | critical | exact      | `FROM node:18.19.0-alpine AS build`                  | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_1f2452e...` | `TB-DST-001`     | `fixtures/linkage-all/src/index.js:18`                 | low      | heuristic  | `const nextDay = Date.now() + 86400000;`             | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_1f630c1...` | `TB-TODO-001`    | `packages/detectors/test/detectors-batch2.test.ts:131` | high     | heuristic  | `'// TODO(2026-12-01): task a\n// TODO(2026-12-02):` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_2adc711...` | `TB-EOL-001`     | `fixtures/linkage-all/Dockerfile:1`                    | critical | exact      | `FROM node:20-alpine`                                | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_361f39a...` | `TB-GHA-001`     | `fixtures/linkage-all/.github/workflows/ci.yml:9`      | critical | exact      | `- uses: actions/checkout@v2`                        | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_37ee836...` | `TB-KEY-001`     | `packages/detectors/test/detectors-batch2.test.ts:80`  | high     | heuristic  | `JWT exp claim: 1798761600 (2027-01-01T00:00:00.000` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_3a0f3b6...` | `TB-CRON-001`    | `packages/detectors/test/detectors-batch1.test.ts:69`  | high     | heuristic  | `const cronFile = parseFile('cron.yaml', 'schedule:` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_3e9983a...` | `TB-Y2038-001`   | `fixtures/linkage-all/src/index.js:15`                 | medium   | heuristic  | `// CREATE TABLE sessions (expires_at INT NOT NULL)` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_3f73e75...` | `TB-EOL-001`     | `fixtures/linkage-all/package.json:1`                  | critical | exact      | `"node": ">=20.0.0"`                                 | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_404c286...` | `TB-TODO-001`    | `fixtures/wp2-parsers/sample.js:4`                     | high     | heuristic  | `// TODO(2026-11-30): migrate legacy token validati` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_435d295...` | `TB-TODO-001`    | `fixtures/linkage-all/src/index.js:9`                  | high     | heuristic  | `// TODO(2026-11-30): migrate legacy token validati` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_4e8e339...` | `TB-CRON-001`    | `test/confidence.test.ts:73`                           | high     | heuristic  | `const file = parseFile('cron.ts', 'cron.schedule("` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_58b08e7...` | `TB-TODO-001`    | `test/diagnostics-and-confidence.test.ts:101`          | medium   | heuristic  | `else if (detector.id === 'TB-TODO-001') sampleCont` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_5a24701...` | `TB-DST-001`     | `packages/detectors/test/detectors-batch2.test.ts:55`  | low      | heuristic  | `const code = parseFile('date-util.ts', 'const tomo` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_600b9e1...` | `TB-TODO-001`    | `test/confidence.test.ts:93`                           | high     | heuristic  | `const crlfContent = 'line 1\r\nline 2\r\n// TODO(2` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_6bf9535...` | `TB-TODO-001`    | `test/confidence.test.ts:82`                           | high     | heuristic  | `const file = parseFile('todo.ts', '// TODO(2026-03` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_6cece3a...` | `TB-CERT-001`    | `fixtures/cascade-observes/certs/server.crt:1`         | critical | exact      | `Subject: CN=cascade.example.com Valid To: Dec  9 0` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_702b68c...` | `TB-CERT-001`    | `fixtures/diff-base/certs/server.crt:1`                | critical | exact      | `Subject: CN=cascade.example.com Valid To: Dec  9 0` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_823cbb3...` | `TB-DATE-001`    | `test/diagnostics-and-confidence.test.ts:96`           | high     | heuristic  | `if (detector.id === 'TB-DATE-001') sampleContent =` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_89a7ab7...` | `TB-DATE-001`    | `fixtures/linkage-all/src/index.js:4`                  | high     | heuristic  | `if (Date.now() < new Date('2026-12-31')) {`         | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_8a44a2c...` | `TB-EOL-001`     | `package.json:1`                                       | critical | exact      | `"node": ">=20.0.0"`                                 | **real**              | Root package.json engines.node specifies >=20.0.0; Node 20 reached EOL on 2026-04-30 under simulated clock |
| `find_8a95fd0...` | `TB-LICENSE-001` | `packages/detectors/test/detectors-batch2.test.ts:94`  | high     | heuristic  | `const config = parseFile('license.yaml', 'license_` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_919b82b...` | `TB-DATE-001`    | `packages/detectors/test/detectors-batch2.test.ts:26`  | high     | heuristic  | `'if (new Date() < new Date("2026-12-31")) { return` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_9d1be49...` | `TB-CERT-001`    | `fixtures/linkage-all/certs/server.crt:1`              | critical | exact      | `Subject: CN=cascade.example.com Valid To: Dec  9 0` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_9d60008...` | `TB-EOL-001`     | `fixtures/cascade-declared/Dockerfile:1`               | critical | exact      | `FROM node:20-alpine`                                | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_9e3cefe...` | `TB-CERT-001`    | `fixtures/diff-head/certs/server.crt:1`                | critical | exact      | `Subject: CN=cascade.example.com Valid To: Dec  9 0` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_a7ee543...` | `TB-KEY-001`     | `fixtures/linkage-all/src/index.js:25`                 | critical | heuristic  | `JWT exp claim: 1789123456 (2026-09-11T10:44:16.000` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_b1d936f...` | `TB-CRON-001`    | `fixtures/linkage-all/.github/workflows/ci.yml:4`      | high     | heuristic  | `- cron: '0 0 31 2 *'`                               | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_bb92ba3...` | `TB-CERT-001`    | `test/cascade.test.ts:29`                              | critical | exact      | `Subject: CN=cascade.example.com Valid To: Dec  9 0` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_c615777...` | `TB-LICENSE-001` | `fixtures/linkage-all/src/index.js:12`                 | high     | heuristic  | `const license_expiry = '2026-12-31';`               | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_cf8e1e1...` | `TB-LEAP-001`    | `fixtures/linkage-all/src/index.js:21`                 | low      | heuristic  | `const leapDate = '2028-02-29';`                     | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_d2ea1d4...` | `TB-EOL-001`     | `fixtures/cascade-basic/Dockerfile:1`                  | critical | exact      | `FROM node:20-alpine`                                | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_d5385c0...` | `TB-CERT-001`    | `fixtures/cascade-basic/certs/server.crt:1`            | critical | exact      | `Subject: CN=cascade.example.com Valid To: Dec  9 0` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_da0f708...` | `TB-EOL-001`     | `fixtures/cascade-unresolved/Dockerfile:1`             | critical | exact      | `FROM node:20-alpine`                                | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_eda8751...` | `TB-EOL-001`     | `fixtures/diff-head/Dockerfile:1`                      | critical | exact      | `FROM node:20-alpine`                                | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_f07bc21...` | `TB-EOL-001`     | `fixtures/cascade-observes/Dockerfile:1`               | critical | exact      | `FROM node:20-alpine`                                | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_f0e78f6...` | `TB-EOL-001`     | `fixtures/cascade-optional/Dockerfile:1`               | critical | exact      | `FROM node:20-alpine`                                | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_f3d190a...` | `TB-EOL-001`     | `fixtures/diff-base/Dockerfile:1`                      | critical | exact      | `FROM node:20-alpine`                                | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_f411099...` | `TB-TODO-001`    | `packages/detectors/test/detectors-batch1.test.ts:90`  | high     | heuristic  | `'// TODO(2026-11-30): deprecate old api\nconst x =` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_fae8174...` | `TB-DATE-001`    | `packages/detectors/test/detectors-batch2.test.ts:106` | high     | heuristic  | `const code = parseFile('app.ts', 'if (new Date() <` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |
| `find_ffc687f...` | `TB-Y2038-001`   | `packages/detectors/test/detectors-batch2.test.ts:42`  | medium   | heuristic  | `'CREATE TABLE sessions (\n  id VARCHAR(64),\n  exp` | **fixture/test-data** | Test fixture or unit test data designed to verify detector behavior                                        |

---

## 5. Test Data Ignore Governance (`.timebomb.yml`)

Because **44 of 47 findings (93.6%)** originate from test fixtures, goldens, and test files specifically engineered to trigger detectors, a root `.timebomb.yml` is introduced ignoring strictly test data:

- `fixtures/**`
- `**/expected/**`
- `packages/*/test/**`
- `test/**`

No shipped source code or production paths are ignored.
