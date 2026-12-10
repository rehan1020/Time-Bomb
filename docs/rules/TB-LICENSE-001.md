# TB-LICENSE-001: Trial or License Expiration

- **Rule ID**: `TB-LICENSE-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `heuristic`
- **Tier**: `experimental` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Detects hardcoded trial, beta, or commercial license expiration dates inside application configuration files and source literals using line-based keyword + date matching. Flagged tokens are redacted prior to output (`SEC-1`).

## Known Limitations

- Experimental tier (`--include-experimental` required unless enabled in `.timebomb.yml`).

## Remediation

Move license keys/expiries to external configuration and set renewal reminders before the expiration cutoff.
