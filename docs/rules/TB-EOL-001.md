# TB-EOL-001: End-of-Life Runtime / Base Image

- **Rule ID**: `TB-EOL-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `exact` (structured vendored EOL snapshot matching)
- **Tier**: `stable` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Matches pinned container base images (`Dockerfile` `FROM`), `.nvmrc`, `package.json` `engines.node`, Python version specifiers, and Kubernetes/Compose runtimes against the offline vendored EOL snapshot inside `@rehan-shashi/timebomb-eol-data`.

## Known Limitations

- When `--now` exceeds the vendored snapshot's freshness window, unrecognized future dates degrade to unknown rather than guessing support (`eol-unknown-when-stale`).

## Remediation

Upgrade base images, `engines.node` constraints, and runtime versions to actively supported LTS releases before security support ends.
