# TB-DST-001: Daylight Saving Time Transition Sensitivity

- **Rule ID**: `TB-DST-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `heuristic`
- **Tier**: `stable` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Flags fixed 24-hour (`86400s` / `86400000ms`) day-arithmetic assumptions and local-time schedule patterns that shift or skip hours across DST transitions ([Time Semantics](../time-semantics.md)).

## Known Limitations

- Heuristic detection cannot verify whether callers exclusively process UTC timestamps via external invariants.

## Remediation

Perform date/calendar arithmetic in UTC or use an IANA-timezone-aware calendar library rather than adding `86400` seconds.
