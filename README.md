# Timebomb

**Timebomb** is a deterministic, zero-network static analyzer for latent temporal failures (expiring X.509 certificates, EOL runtimes/containers, deprecated GitHub Actions, calendar/DST/Y2038 hazards, JWT/license expiries) paired with a blast-radius dependency graph propagator.

## Core Guarantees

- **Offline & Zero Network (`NET-1`)**: Never opens sockets or fetches remote data during scans. EOL snapshots are vendored in-repo.
- **Zero Execution (`EXEC-1`)**: Never executes, evaluates, or spawns tools using scanned repository files or repo-controlled git/npm configs.
- **Byte-Identical Determinism (`DET-1` / `DET-2` / `DET-3` / `PORT-1`)**: Identical repo content + `--now` produces byte-identical JSON, Markdown, SARIF, HTML, and graph outputs across Linux, Windows, macOS, timezones, and locales.
- **Honest Lower-Bound Reach (`LOWER-1`)**: Blast-radius reach excludes the origin, separates hard `requires` from degraded `optional` paths, and never propagates `observes` edges.
- **Secret Redaction (`SEC-1`)**: Private keys, JWT tokens, and credentials are never emitted in reports, SARIF, SVG cards, or logs.
- **Zero Telemetry**: Collects and transmits zero analytics, usage pings, or phone-home telemetry. See [Privacy Policy](policies/PRIVACY.md).

## 30-Second Quickstart

Requires **Node.js `>= 20.0.0`** and **pnpm `>= 9.0.0`**.

```bash
# Build workspace packages
pnpm install --frozen-lockfile
pnpm build

# Scan a repository at an explicit clock timestamp
node packages/cli/dist/bin/timebomb.js scan ./fixtures/cascade-basic --now 2026-12-10T00:00:00.000Z

# Generate SARIF for CI code scanning
node packages/cli/dist/bin/timebomb.js scan ./path/to/repo --now 2026-12-10T00:00:00.000Z --format sarif -o /tmp/timebomb.sarif

# Inspect a specific rule
node packages/cli/dist/bin/timebomb.js explain-rule TB-CERT-001
```

> By default, CLI commands refuse to write report/graph files inside the scanned repository directory (`--allow-write-in-repo` overrides explicitly).

## What Timebomb Finds (and Does Not Find)

- **Finds**: X.509 cert expiry (`TB-CERT-001`), runtime & base-image EOL (`TB-EOL-001`), GitHub Action deprecation (`TB-GHA-001`), nonexistent cron dates (`TB-CRON-001`), hardcoded date cutoffs (`TB-DATE-001`), DST/leap-year/Y2038 code hazards (`TB-DST-001`, `TB-LEAP-001`, `TB-Y2038-001`), expiring JWT/license claims (`TB-KEY-001`, `TB-LICENSE-001`), `TODO(date)` markers (`TB-TODO-001`), and expired suppression waivers (`TB-WAIVER-EXPIRED`).
- **Does Not Find**: Runtime network-only state, dynamic plugin/reflection call graphs, encrypted keystores (`.p12`/`.pfx`/`.jks`, flagged via diagnostic), or inter-procedural runtime execution paths. See [Known Limitations](docs/limitations.md) and [Detector Taxonomy](docs/taxonomy.md).

## Documentation

- [Architecture](docs/architecture.md) & [Graph Semantics](docs/graph-semantics.md)
- [Compatibility & Stability (`COMPAT-1`)](docs/compatibility.md)
- [Security Model](docs/security-model.md) & [Threat Model](docs/threat-model.md)
- [Frequently Asked Questions](docs/FAQ.md) & [Troubleshooting](docs/troubleshooting.md)
- [Contributing](CONTRIBUTING.md), [Security Policy](SECURITY.md), [Support](SUPPORT.md), & [Third-Party Notices](THIRD_PARTY_NOTICES.md)
