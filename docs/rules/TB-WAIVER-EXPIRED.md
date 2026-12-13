# TB-WAIVER-EXPIRED: Expired Suppression Waiver

- **Rule ID**: `TB-WAIVER-EXPIRED` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `exact` (clock-compared ISO waiver expiration)
- **Tier**: `stable` ([Compatibility Policy](../compatibility.md))

## Signal & Semantics

Emitted automatically when a configured `.timebomb.yml` waiver or an inline suppression comment has reached or passed its `expires` date relative to `--now`. Expired waivers automatically reactivate the underlying finding so suppressions cannot silently remain permanent.

## Known Limitations

- Applies strictly to configured repository waivers parsed by `@rehan-shashi/timebomb-core`.

## Remediation

Fix the reactivated underlying finding or review, re-justify, and extend the waiver `expires` date with explicit owner sign-off.
