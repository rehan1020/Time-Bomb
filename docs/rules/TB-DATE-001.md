# TB-DATE-001: Hardcoded Date Cutoff Conditional

- **Rule ID**: `TB-DATE-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `heuristic`
- **Tier**: `stable` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Identifies hardcoded date literals in conditional checks or feature-flag cutoffs via line-based pattern matching (see [ADR 001](../decisions/001-parser-architecture.md)).

## Known Limitations

- Uses bounded line scanning (subject to `maxLineLength`). May match illustrative dates inside code comments or documentation strings ([Known Limitations](../limitations.md)).

## Remediation

Replace hardcoded calendar cutoffs with managed feature flags or explicit configuration, or suppress verified illustrative comments using fingerprint-bound inline waivers.
