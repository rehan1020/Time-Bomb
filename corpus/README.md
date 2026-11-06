# Timebomb Corpus Runner

Batch analysis harness for evaluating temporal vulnerability prevalence across large sets of repositories.

## Components

- **Batch Runner (`runCorpusBatch`)**: Runs full scan pipeline over a list of repo targets, aggregates finding counts by detector & severity, measures survival time distribution, and computes reach percentiles ($p_{50}, p_{90}, \max$).
- **Opt-Out Registry (`opt-out.txt`)**: Strict maintained opt-out list honoring community requests.
- **Methodology Guide (`docs/methodology.md`)**: Full scientific methodology on sampling, determinism, injected clock validation, and blast radius lower bound semantics.
