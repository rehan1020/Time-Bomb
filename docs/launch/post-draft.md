# DRAFT (agent-prepared; requires human review before use)

# Announcement Blog Post: Introducing Timebomb

## Subtitle

A static analysis engine for latent temporal failures and cascading blast-radius propagation.

---

Every engineering team has experienced the 2:00 AM incident caused not by bad code deployed minutes prior, but by time itself quietly advancing:

- An internal root CA certificate quietly expired over the weekend.
- A base container image reached End-of-Life, breaking CI docker builds.
- A hardcoded date condition or trial token silently triggered a cutoff path.
- A cron job scheduled for the 31st of the month skipped February entirely.
- A 32-bit timestamp field in a database migration is ticking toward the Year 2038 epoch rollover.

None of these bugs are caught by conventional unit testing because your test suite always runs against the current wall clock.

Today, we are announcing **Timebomb**, a deterministic static analyzer that uncovers latent temporal failures and calculates their cascading downstream reach before they detonate in production.

---

## The Architecture: Detection + Graph Propagation

Timebomb operates in two distinct, decoupled phases:

### 1. Pure Temporal Detection

Timebomb scans files using deterministic parsers (X.509 certificates, offline EOL catalogs, cron grammar, and bounded line heuristics). All time calculations use an injected clock (`--now`), meaning you can evaluate your repository under next quarter's date today.

### 2. Multi-Layer Dependency Extraction & Reach Propagation

Finding a latent failure is only half the problem. The critical question is: _what actually breaks downstream?_

Timebomb extracts multi-layer topologies:

- Docker container `COPY` instructions and base image dependencies.
- Docker Compose service volume bind mounts and networking links.
- Node.js, TypeScript, and Python module imports.
- Express, Fastify, and Flask HTTP route entrypoints.

Using reverse graph traversal, Timebomb computes the **blast radius**:

- **Hard Reach**: Downstream services and public endpoints that completely halt when the dependency fails.
- **Degraded Reach**: Services that rely on optional or fallback dependencies.
- **Lower-Bound Guarantee**: Reach is provably a mathematical lower bound, strictly excluding the origin node itself.

---

## The Six Invariants (Product Contract)

We designed Timebomb under six strict architectural invariants:

1. **DET-1 (Determinism)**: Identical repository content + identical `--now` produces byte-identical report JSON, dependency graphs, SARIF, and Markdown across Linux, macOS, and Windows.
2. **NET-1 (Zero Network)**: Zero network access at scan time. All evaluations are self-contained.
3. **EVID-1 (Evidence Integrity)**: Every finding and edge carries a real repository-relative path and line range. No synthetic or phantom evidence.
4. **CONF-1 (Honest Confidence)**: Every edge and finding is tagged `static-exact`, `static-heuristic`, or `declared`. Anything derived from regex or line matching is strictly `static-heuristic`.
5. **LOWER-1 (Lower-Bound Reach)**: Reach is strictly a lower bound. Hard and degraded reach are never combined into an opaque sum.
6. **EXEC-1 (Zero Execution)**: Scanned repository code is never executed, evaluated, or spawned in child processes.

---

## Empirical Benchmark & Pilot Results

To evaluate real-world precision and false-positive rates, we conducted a pilot study across diverse public repositories using our standardized labeling rubric:

- Overall Strict Precision: `HUMAN: insert strict precision percentage (e.g. >= 80%)`
- Overall Lenient Precision: `HUMAN: insert lenient precision percentage (e.g. >= 90%)`
- Detailed confusion matrices and pilot publication gates are governed by [Corpus Publication Gate](../corpus-publication-gate.md) (`HUMAN: link published corpus pilot summary once completed`).

---

## Getting Started

Run a scan against your repository right now with zero installation:

```bash
npx timebomb scan . --now 2026-12-31T00:00:00Z --format markdown -o report.md
```

To integrate Timebomb into your pull request workflow:

```yaml
name: Temporal Failure Gate
on: [pull_request]
jobs:
  timebomb:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: timebomb-dev/timebomb-action@v1
        with:
          now: '2026-12-31T00:00:00Z'
          failOn: 'critical'
```

- **GitHub Repository**: `HUMAN: GitHub repository link`
- **Documentation**: `HUMAN: documentation link`
- **Community Chat**: `HUMAN: Discord or Slack community link`

Timebomb is open-source under Apache-2.0 / MIT. We welcome contributions, new detectors, and feedback on GitHub.
