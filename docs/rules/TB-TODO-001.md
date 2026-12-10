# TB-TODO-001: Temporal Comment Marker (`TODO` / `FIXME` with Date)

- **Rule ID**: `TB-TODO-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `heuristic`
- **Tier**: `experimental` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Detects temporal comment markers containing target dates or years (e.g., `TODO(2026-06-01)`, `FIXME(before 2027)`) that have passed or fall inside the scan horizon.

## Known Limitations

- Comment syntax matching is strictly heuristic; prose years in explanatory notes can trigger false positives unless suppressed.

## Remediation

Resolve the overdue cleanup item or update tracking metadata in your issue tracker instead of stale date comments.
