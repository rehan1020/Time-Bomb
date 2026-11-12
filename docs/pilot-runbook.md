# DRAFT (agent-prepared; requires human review before use)

# Operational Runbook: Executing the Multi-Repository Pilot Evaluation

This runbook guides a human operator through executing, labeling, and summarizing a pilot precision evaluation of Timebomb detectors across 20–30 diverse public open-source repositories.

## Human Operators & Prerequisites

- **Lead Evaluator**: `HUMAN: lead operator name / handle`
- **Second Reviewer (Dual-Labeling)**: `HUMAN: second reviewer name / handle`
- **Local Storage**: Minimum 10 GB free disk space for cloned repositories under `corpus/pilot/repos/`.
- **Node.js Environment**: Node.js 20.x or 22.x with pnpm installed (`pnpm --version >= 10.0.0`).

---

## Step 1: Clone Diverse Pilot Repositories

Create the local cloning directory (ignored by git):

```bash
mkdir -p corpus/pilot/repos
```

Clone 20 to 30 public repositories spanning diverse ecosystems (Node.js/TypeScript, Python, Go, Docker-heavy, microservices, CLI tools). Do NOT commit these clones into the Timebomb monorepo git repository.

Suggested diverse sample criteria:

- 5–8 TypeScript / JavaScript web services (Express, Fastify, Next.js).
- 5–8 Python repositories (Django, Flask, FastAPI).
- 5–8 Docker / Kubernetes-heavy deployment repos (containing Helm charts, multi-stage Dockerfiles, Compose setups).
- 5 older repositories with pinned legacy dependencies.

Record the list of cloned repositories in `HUMAN: list of pilot repo URLs`.

## Step 2: Run Automated Pilot Scans

Run the pilot scanning harness against all cloned repositories:

```bash
pnpm pilot:scan
```

This scans each directory under `corpus/pilot/repos/` with the pinned simulated clock (`2026-12-10T00:00:00.000Z`) and outputs finding records to `corpus/pilot/findings-raw.json` or `corpus/pilot/findings.csv`.

## Step 3: Human Labeling via the Rubric

Open `corpus/pilot/labels.csv` (initialized from the scan output) and label each detected finding according to [`docs/labeling-rubric.md`](labeling-rubric.md).

### Rubric Quick-Reference

For each finding, assign a label:

| Label                 | Meaning                                              | Criteria                                                                                                                                                                                        |
| --------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tp` (True Positive)  | Genuine latent temporal failure                      | Code or artifact will genuinely fail, error, or malfunction on or after the specified timestamp.                                                                                                |
| `fp` (False Positive) | False detection                                      | Code will not fail (e.g. illustrative code comments, inactive test mocks, dead branches).                                                                                                       |
| `benign-tp`           | Technically true, but low/no operational consequence | An expired certificate in an unmounted test directory or a deprecated action in an un-run workflow. Counts as true positive in lenient precision; counts as false positive in strict precision. |
| `unsure`              | Ambiguous / needs maintainer review                  | Requires deeper domain knowledge to confirm.                                                                                                                                                    |

### Labeling Invariants

- Minimum labeled sample: At least 10 findings per active detector.
- Detectors falling below `80%` strict precision (`tp / (tp + fp + benign-tp) < 0.80`) must be flagged for algorithmic refinement or downgraded to `experimental` tier.

## Step 4: Generate Benchmark Summary

Once labeling is complete, run the summary aggregator:

```bash
pnpm pilot:summarize
```

This updates:

1. `corpus/pilot/summary.txt`: Plaintext confusion matrix and precision breakdown per detector.
2. `docs/corpus-pilot-summary.md`: Documented table and markdown evaluation report.

## Step 5: Review & Publication Gate

Ensure all requirements in [`docs/corpus-publication-gate.md`](corpus-publication-gate.md) are satisfied before citing benchmark numbers publicly.

- Operator Sign-off: `HUMAN: operator sign-off signature and date`.
