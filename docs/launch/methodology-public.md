# DRAFT (agent-prepared; requires human review before use)

# Timebomb Public Methodology: Static Temporal Analysis & Blast-Radius Propagation

Timebomb is a static analysis engine designed to detect latent temporal failures—code, certificates, tokens, or infrastructure configurations that function correctly today but fail deterministically when the clock advances—and calculate their cascading downstream impact across a software repository.

## 1. Static Analysis Philosophy

Traditional runtime testing and integration testing frequently miss temporal defects because systems are tested under today's wall clock. Timebomb operates exclusively through **static inspection**:

- **EXEC-1 (Zero Execution)**: Scanned code is never executed, evaluated, or spawned in subprocesses.
- **NET-1 (Zero Network)**: The engine operates entirely offline without external API lookups, telemetry, or network access.
- **Injected Clock (`--now`)**: All analysis simulates a designated point in time, enabling teams to evaluate "what happens on Date D" deterministically.

## 2. Blast-Radius Propagation & Lower-Bound Reach

When a temporal failure is detected (e.g. an expiring TLS certificate, an EOL runtime, or a deprecated GitHub Action), Timebomb extracts structural dependency graphs (Docker container copies, Compose service mounts, source module imports, and route entrypoints) and propagates failure impact backwards to public endpoints.

### Lower-Bound Contract (LOWER-1)

- **Hard Reach vs. Degraded Reach**: A hard dependency failure completely halts downstream dependents. An optional dependency failure degrades functionality without taking down the service. These are strictly partitioned in reports.
- **Observational Edges**: Read-only or non-blocking monitoring edges never propagate reach.
- **Origin Exclusion**: The origin node of a failure is strictly excluded from reach counts (`reach >= 0`).
- **Lower Bound Guarantee**: Because static analysis cannot prove all dynamic invocation paths, reach is always a mathematical **lower bound**: the actual impact is guaranteed to be at least the reported reach.

## 3. Strict Determinism (DET-1)

Timebomb guarantees byte-identical reports, SARIF artifacts, markdown summaries, and graph files given identical repository contents and identical simulated clock `--now`.

- Codepoint sorting is enforced across all tables and diagnostics with zero `localeCompare` usage.
- All file paths are strictly repository-relative with forward slashes (`/`), independent of host OS, drive letters, or working directory location.

## 4. Empirical Evaluation & Precision Metrics

Timebomb is evaluated against real-world open-source repositories using a standardized labeling rubric.

- Publication & statistical gate criteria are defined in [Corpus Publication Gate](../corpus-publication-gate.md) (`HUMAN: link published pilot summary once completed`).
- Target strict precision benchmark: `HUMAN: target strict precision percentage (e.g. >= 80%)`.
- Pilot study findings and verified confusion matrices: `HUMAN: cite official pilot benchmark run once completed`.

## 5. Scope & Known Limitations

- **Dynamic Dispatch**: Highly dynamic runtime reflection or dynamically assembled import strings are not statically traced and do not contribute to downstream reach.
- **Unstructured Comments**: Heuristic detectors scanning regex patterns in single-line comments may flag illustrative examples in documentation (see `docs/taxonomy.md` under Known False-Positive Patterns).
