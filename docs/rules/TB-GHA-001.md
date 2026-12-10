# TB-GHA-001: Deprecated GitHub Action or Runner

- **Rule ID**: `TB-GHA-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `exact` (YAML workflow parse + vendored deprecation snapshot)
- **Tier**: `stable` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Inspects `.github/workflows/*.yml` for deprecated runner images (e.g., retired `ubuntu-*` or `macos-*` runners) and major action versions scheduled for deprecation using structured YAML positions and vendored deprecation metadata.

## Known Limitations

- Reusable workflows hosted in external repositories are not fetched over the network (`NET-1`).

## Remediation

Upgrade workflow `runs-on` labels and `uses:` action tags (pinned to commit SHAs) to supported versions.
