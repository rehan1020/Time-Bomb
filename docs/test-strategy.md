# Timebomb Test Strategy & CI Matrix

This document defines the verification tiers, CI matrix coverage, seeded fuzzing suite, synthetic real-world benchmark fixtures, and flaky-test quarantine policy.

## 1. Test Pyramid & Tiers

1. **Workspace Unit & Security Guard Suites (`pnpm test`)**:
   - Executed in every workspace (`packages/*`, `apps/*`, `corpus/`) with `test/network-guard.ts` throwing unconditionally on `fetch`, `http`, `https`, `net`, `dns`, and `child_process.spawn`.
   - Zero arbitrary sleeps or wall-clock waits (`no-sleep-gate`).
2. **Root Integration & Contract Suites (`npx vitest run test/`)**:
   - Invariant enforcement: `DET-1/2/3`, `PORT-1`, `NET-1`, `EXEC-1`, `EVID-1`, `CONF-1`, `LOWER-1`, `SAFE-1`, `SEC-1/2`, `COMPAT-1`.
   - Seeded property/fuzzing tests (`test/fuzz-properties.test.ts` using deterministic Mulberry32 PRNG).
   - Differential diff verification (`differential-requires-explained-diffs`) and realistic stack fixtures (`fixtures/realworld-*`).
   - Supply-chain, SBOM, license allowlist, pack smoke (`test/supply-chain-compat.test.ts`), and doc link checks.
3. **Mutation Sanity Gate (`scripts/mutation-sanity.mjs`)**:
   - Injects seeded bugs into isolated scratch copies of `@rehan-shashi/timebomb-redact`, `@rehan-shashi/timebomb-graph`, and `@rehan-shashi/timebomb-scoring` to verify critical invariant tests fail when core guarantees are broken.
4. **Performance Benchmarks (`scripts/benchmark.mjs --check`)**:
   - Tracks 5,000-file synthetic scan and 50,000-node fan-in propagation scaling against `fixtures/benchmark-baseline.json`.

## 2. CI Execution Matrix (`.github/workflows/ci.yml` & `.github/workflows/nightly.yml`)

- **`gate` (`ubuntu-latest` × Node `20.x`, `22.x`)**: Build, clean-tree check, typecheck, Prettier check, workspace tests, root integration tests, golden drift check, golden PR description check.
- **`unit-cross-os` (`ubuntu-latest`, `windows-latest`, `macos-latest` × Node `20.x`, `22.x`)**: Runs workspace and root Vitest suites on all target OSes and Node LTS legs.
- **`determinism-matrix` + `determinism-cross-os` + compares**: Process-launch timezone/locale legs + cross-OS byte-hash verification against stored goldens.
- **`net-denied-scan`**: Isolated Linux network namespace (`sudo env "PATH=$PATH" unshare -n`) verification of probe, CLI, Action entry import, and fixture goldens.
- **`pack-smoke` (`ubuntu-latest`, `windows-latest`, `macos-latest` × Node `20.x`, `22.x`)**: Verifies `.npmrc`, licenses, packed `@rehan-shashi/timebomb` smoke execution, and doc link checks.
- **`nightly.yml` (Scheduled Nightly)**: Benchmarks, mutation sanity, EOL snapshot freshness check, self-scan artifact upload, and offline doc links.

## 3. Flaky Test & Quarantine Policy

- Arbitrary sleeps (`sleep()`, `Atomics.wait()`, bare `setTimeout()`) are banned in tests (`no-sleep-gate`).
- Temporary quarantine of any test requires an entry in [Test Quarantine Registry](test-quarantine.json) containing `test`, `owner`, `issue`, and ISO `expires`. Any expired quarantine entry fails CI (`quarantine-expiry-gate`). Current quarantined count: **`0`**.
