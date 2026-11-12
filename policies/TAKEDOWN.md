# DRAFT (agent-prepared; requires human review before use)

# Timebomb Corpus & Pilot Repository Takedown Policy

This policy governs the process for repository owners, authors, and maintainers to request removal of their repository analysis, findings, or artifacts from Timebomb pilot corpora, public benchmarks, and published evaluation datasets.

## 1. Contact & Takedown Channel

To request removal of a repository or its analysis results from Timebomb public corpora, please contact:

- **Removal Channel**: `HUMAN: contact email or intake URL (e.g. takedown@timebomb.dev)`
- **Target Response Time**: `HUMAN: target response time in business hours (e.g. 48 business hours)`
- **Escalation Path**: `HUMAN: maintainer escalation contact`

Please include the repository URL, proof of maintainer authority (e.g. email from a domain associated with the project, commit signature, or issue opened from a project owner account), and specify the desired removal scope.

## 2. Removal Scope

Upon receipt and verification of a valid takedown request, the maintainers will execute the following within the target SLA:

1. **Active Corpora Removal**: The repository clone and analysis outputs will be purged from all active and staging pilot directories (`corpus/pilot/` and future evaluation datasets).
2. **Aggregated Summaries**: Summary statistics, precision benchmarks, and confusion matrices will be recomputed to omit the removed repository's data points.
3. **Release Artifacts & Git History**: If individual findings or repository names appear in stored artifacts or git commits, maintainers will follow the procedure in [`docs/runbooks/takedown-request.md`](../docs/runbooks/takedown-request.md) to purge references or issue amended releases.
4. **Permanent Exclusion**: The repository URL will be added to the internal blocklist to ensure it is never re-scanned in future evaluation rounds.

## 3. Automated Opt-Out Mechanism

Repositories may opt out of all automated Timebomb scanning and pilot evaluation ahead of time by placing an opt-out marker file in the repository root.

Timebomb's corpus scanner automatically detects and respects either of the following opt-out files:

- `.timebomb-pilot-opt-out`
- `opt-out.txt` (containing the directive `timebomb: opt-out` or `timebomb: no-scan`)

When either file is detected during corpus ingestion or batch evaluation, the repository is immediately skipped with zero findings recorded or retained.
