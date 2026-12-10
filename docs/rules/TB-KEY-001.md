# TB-KEY-001: Expiring Token or Key Claim

- **Rule ID**: `TB-KEY-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `heuristic`
- **Tier**: `stable` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Decodes Base64URL JWT payloads in fixtures/config/code purely to extract claim names and the `exp` epoch timestamp without ever emitting token bodies or signatures (`SEC-1`).

## Known Limitations

- Short-lived test fixtures with synthetic tokens require waivers if intentionally expired for automated unit tests.

## Remediation

Remove committed tokens from version control and inject credentials cleanly via runtime secret management.
