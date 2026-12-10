# TB-LEAP-001: Leap-Year Date Arithmetic Sensitivity

- **Rule ID**: `TB-LEAP-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `heuristic`
- **Tier**: `stable` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Detects hardcoded `365`-day year multipliers, naive `Feb 29` literals, and year-offset calendar mutations that fail or wrap across leap years.

## Known Limitations

- Heuristic matching cannot prove whether domain logic intentionally models fixed `365`-day financial day-count conventions.

## Remediation

Use explicit date libraries (`addYears`, calendar deltas) or domain-specific day-count conventions (`ACT/365`) rather than naive millisecond/365 division.
