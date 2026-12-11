# Timebomb

Static analyzer for latent temporal failures and derived blast-radius dependency graphs (`HUMAN: finalize project name after clearance` — see [Name Clearance](docs/launch/name-clearance.md)).

[![CI](https://github.com/rehan1020/Time-Bomb/actions/workflows/ci.yml/badge.svg)](https://github.com/rehan1020/Time-Bomb/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

**Status:** Pre-1.0 (`0.1.0` monorepo; report schema `1.7.0`), static line-based code scanners with YAML/X.509/JSON structured parses and module-level reach; zero runtime telemetry; `HUMAN: add npm package-registry install command after first publish` — see [Known Limitations](docs/limitations.md) and [ADR 004](docs/decisions/004-supported-runtimes.md) (`engines.node >=20.0.0`, Node 22+ recommended).

## Contents

[What It Does](#what-it-does) · [30-Second Quickstart](#30-second-quickstart) · [Example Output](#example-output) · [What It Detects](#what-it-detects) · [How the Impact Graph Works](#how-the-impact-graph-works) · [Guarantees](#guarantees) · [Commands and Exit Codes](#commands-and-exit-codes) · [CI Usage](#ci-usage) · [Configuration and Suppressions](#configuration-and-suppressions) · [Limitations and Known False-Positive Patterns](#limitations-and-known-false-positive-patterns) · [FAQ](#faq) · [Contributing, Security, and License](#contributing-security-and-license)

## What It Does

Timebomb inspects source files, containers, certificates, workflows, and lockfiles without running scanned code to detect latent temporal failures—code or configuration that works today but fails when a calendar date or expiration threshold passes. It pairs those findings with a derived dependency graph covering Dockerfiles, Compose services, Helm/Kubernetes manifests, imports, environment variables, and route entrypoints so you can see which endpoints or services break downstream. All analysis is static, offline, and deterministic for a given repository state, `--now` timestamp, and `--repo-ref`.

## 30-Second Quickstart

Requires `git`, Node.js `>=20.0.0` (per `package.json`; Node 22+ recommended per [ADR 004](docs/decisions/004-supported-runtimes.md)), and `pnpm >=9.0.0`. `HUMAN: add npm install command after first publish.`

```bash
# Linux / macOS / Windows PowerShell: clone, install offline-safe, and build
git clone https://github.com/rehan1020/Time-Bomb.git
cd Time-Bomb
pnpm install --frozen-lockfile
pnpm build
```

Run a deterministic scan against the bundled fixture [fixtures/cascade-basic](fixtures/cascade-basic):

```bash run
node packages/cli/dist/bin/timebomb.js scan ./fixtures/cascade-basic --now 2026-12-10T00:00:00.000Z --repo-ref cascade-basic
node packages/cli/dist/bin/timebomb.js explain find_eee53132eef3ba2701074f17734f023095faa811adf9d1b1ce41ec4b49e1702a ./fixtures/cascade-basic --now 2026-12-10T00:00:00.000Z
```

To write SARIF or Markdown reports to a file (the CLI refuses writing inside a scanned repo without `--allow-write-in-repo`), write to `/tmp` on POSIX (`-o /tmp/report.sarif`) or `$env:TEMP` on Windows PowerShell (`-o "$env:TEMP\report.sarif"`).

## Example Output

Excerpt from fixture output ([fixtures/cascade-basic/expected/report.md](fixtures/cascade-basic/expected/report.md) and `timebomb explain` at `--now 2026-12-10T00:00:00.000Z`, truncated with `...`):

```text
# Timebomb Scan Report
- Target Repository: cascade-basic | Clock: 2026-12-10T00:00:00.000Z (Simulated --now)
...
| ID | Detector | Severity | Confidence | Detonates At | Days Remaining | Primary Location |
| `find_eee5313` | `TB-CERT-001` | **CRITICAL** | exact | 2026-12-09 | **EXPIRED (-1d)** | `certs/server.crt:1` |
| `find_bb1f6d6` | `TB-EOL-001` | **CRITICAL** | exact | 2026-04-30 | **EXPIRED (-224d)** | `Dockerfile:1` |
...
Blast Radius (Lower Bound) for find_eee5313...:
- Hard Reach (Total Failure):     4 downstream node(s)
- Degraded Reach (Soft Failure):  0 node(s)
- Compromised Entrypoints:        [endpoint] GET /api/v1/users (src/server.js)
- Path 1: (1) [requires] -> node_9f16... (src/server.js:4) -> (2) [requires] -> node_f9f1... (Dockerfile:5) -> (3) [requires] -> node_1057... (Dockerfile:3)
```

## What It Detects

Synchronized with the detector registry ([registry.ts](packages/detectors/src/registry.ts)) and [docs/taxonomy.md](docs/taxonomy.md):

| ID                                               | Signal                                                 | Confidence  | Tier     |
| ------------------------------------------------ | ------------------------------------------------------ | ----------- | -------- |
| [`TB-CERT-001`](docs/rules/TB-CERT-001.md)       | Committed X.509 certificate expiry (`notAfter`)        | `exact`     | `stable` |
| [`TB-EOL-001`](docs/rules/TB-EOL-001.md)         | Pinned runtime, base image, or engine past/near EOL    | `exact`     | `stable` |
| [`TB-CRON-001`](docs/rules/TB-CRON-001.md)       | Nonexistent cron scheduled dates and dialect hazards   | `heuristic` | `stable` |
| [`TB-TODO-001`](docs/rules/TB-TODO-001.md)       | Temporal `TODO(date)` or `FIXME(year)` comment markers | `heuristic` | `stable` |
| [`TB-GHA-001`](docs/rules/TB-GHA-001.md)         | Deprecated GitHub Actions actions or runner images     | `exact`     | `stable` |
| [`TB-DATE-001`](docs/rules/TB-DATE-001.md)       | Hardcoded date cutoff literal in conditionals          | `heuristic` | `stable` |
| [`TB-Y2038-001`](docs/rules/TB-Y2038-001.md)     | Signed 32-bit Year 2038 epoch overflow hazards         | `heuristic` | `stable` |
| [`TB-DST-001`](docs/rules/TB-DST-001.md)         | Fixed 24h day math or DST transition sensitivity       | `heuristic` | `stable` |
| [`TB-LEAP-001`](docs/rules/TB-LEAP-001.md)       | Hardcoded 365-day arithmetic and Feb-29 sensitivity    | `heuristic` | `stable` |
| [`TB-KEY-001`](docs/rules/TB-KEY-001.md)         | Expiring JWT `exp` claim or token expiry metadata      | `heuristic` | `stable` |
| [`TB-LICENSE-001`](docs/rules/TB-LICENSE-001.md) | License or trial expiration literals in code/configs   | `heuristic` | `stable` |

Note: [`TB-WAIVER-EXPIRED`](docs/rules/TB-WAIVER-EXPIRED.md) is emitted by the waiver engine (not a detector) when a configured waiver reaches its `until` date.

## How the Impact Graph Works

- **Nodes**: Canonical repo-relative artifacts (`cert`, `key`, `image`, `dependency`, `runtime`, `module`, `service`, `workflow`, `cron`, `env`, `endpoint`, `config`, `resource`).
- **Edge Kinds & Direction**: Every edge `X -> Y` means **`X` requires `Y`**; failure of `Y` propagates in reverse to `X` for `requires`, lands separately under degraded reach for `optional`, and never propagates for `observes`.
- **Hard vs. Degraded Separation**: Total shock numbers are never combined into a single opaque count; optional or fallback-guarded dependencies reduce severity weights.
- **Lower-Bound Guarantee**: `lowerBound: true` on every impact because static analysis cannot observe dynamic runtime dispatch, and reported reach excludes the origin node itself.
- **Evidence on Every Edge**: Every edge and finding carries repo-relative file paths and positive line numbers (`EVID-1`); see [docs/graph-semantics.md](docs/graph-semantics.md).

## Guarantees

- **Byte-Identical Determinism (`DET-1`/`DET-2`/`DET-3`/`PORT-1`)**: Identical repo content + `--now` + `--repo-ref` produces identical JSON, Markdown, SARIF, HTML, and graph bytes across OSes, timezones, and locales using `TimebombClock`, `compareCodepoints`, integer arithmetic, and `stableStringify` ([test/determinism.test.ts](test/determinism.test.ts)).
- **Offline Zero-Network (`NET-1`)**: Performs zero network calls at scan time or in unit tests via vendored EOL snapshots; verified in CI inside `unshare -n` ([test/network-guard.ts](test/network-guard.ts), [docs/methodology.md](docs/methodology.md)).
- **Zero Execution (`EXEC-1`/`SEC-2`)**: Scanned repository code, package scripts, and `.git/config` files are never executed or evaluated ([docs/security-model.md](docs/security-model.md), [ADR 009](docs/decisions/009-git-isolation-sec2.md)).
- **Secret Redaction & Output Safety (`SEC-1`/`SAFE-1`)**: Private keys, JWT bodies, and token patterns are redacted (`[REDACTED:<kind>]`), terminal ANSI/bidi sequences are escaped, and HTML viewers enforce CSP `connect-src 'none'` ([test/safety-redaction.test.ts](test/safety-redaction.test.ts), [policies/PRIVACY.md](policies/PRIVACY.md)).

## Commands and Exit Codes

Run `node packages/cli/dist/bin/timebomb.js <command> [options]`:

| Command / Flag                                                                                      | Description                                                                          |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `scan [path]`                                                                                       | Scan repository, run detectors, compute reach, and write report                      |
| `explain <finding-id>`                                                                              | Trace blast radius and causal paths for a specific finding                           |
| `explain-rule <rule-id>`                                                                            | Show rule signal, confidence tier, limitations, and remediation                      |
| `whatif <node> [--date D]`                                                                          | Simulate hypothetical failure of a node or items expiring by date                    |
| `why-critical <entry>`                                                                              | Reverse traversal for ranked failure sources compromising an entry point             |
| `chokepoints [--top N]`                                                                             | Rank single points of failure (SPOFs) by downstream reach                            |
| `diff <base> <head>`                                                                                | Compare two reports or scans and show failure/reach deltas                           |
| `--now <date>`, `--date <date>`, `--horizon <duration>`                                             | Simulated clock (`YYYY-MM-DD` or ISO-8601), `whatif` cutoff, horizon (`730d`)        |
| `--format <fmt>`, `--output` / `-o <file>`                                                          | Formats (`markdown`, `json`, `sarif`, `html`) and atomic output target               |
| `--graph-out <file>`, `--allow-write-in-repo`, `--repo-ref <ref>`                                   | Opt-in graph JSON path, allow in-repo writes, explicit repo ref label                |
| `--config <path>`, `--baseline <path>`, `--min-confidence <conf>`                                   | Config file, accepted baseline JSON, confidence filter (`exact`/`heuristic`)         |
| `--fail-on <expr>`, `--fail-on-incomplete`, `--include-experimental`                                | Exit-1 predicate, exit-5 incomplete gate, experimental detector opt-in               |
| `--top <n>`, `--cache-dir <dir>`, `--no-cache`, `--workers <n>`                                     | SPOF count (`chokepoints`), external parse cache dir/disable, worker count           |
| `--quiet` / `-q`, `--debug`, `--timings`, `--watchdog-ms <ms>`, `--help` / `-h`, `--version` / `-v` | Stderr logging flags, outer watchdog kill-switch (`300000` ms default), help/version |

| Exit Code | Meaning                                                                | Documentation                                      |
| --------- | ---------------------------------------------------------------------- | -------------------------------------------------- |
| `0`       | Clean per `--fail-on` gate                                             | [docs/compatibility.md](docs/compatibility.md)     |
| `1`       | `--fail-on` gate matched unsuppressed active findings                  | [docs/troubleshooting.md](docs/troubleshooting.md) |
| `2`       | Usage, strict config (`TBE-2xxx`), waiver, or unsafe output-path error | [docs/troubleshooting.md](docs/troubleshooting.md) |
| `3`       | Internal error (`TBE-3xxx`)                                            | [docs/troubleshooting.md](docs/troubleshooting.md) |
| `4`       | Watchdog timeout abort (`TBE-0004`)                                    | [docs/troubleshooting.md](docs/troubleshooting.md) |
| `5`       | Incomplete scan with `--fail-on-incomplete`                            | [docs/compatibility.md](docs/compatibility.md)     |

## CI Usage

Example workflow step using [action.yml](action.yml) (`HUMAN: replace commit SHA placeholder after first release`; fork-safe `pull_request` + `workflow_run` pattern shown in [.github/workflows/pr-scan.yml](.github/workflows/pr-scan.yml) and [pr-comment.yml](.github/workflows/pr-comment.yml)):

```yaml
- uses: rehan1020/Time-Bomb@main # HUMAN: pin release commit SHA after first release
  with:
    repo-path: '.'
    now: '2026-12-10T00:00:00.000Z'
    fail-on: 'critical' # e.g., critical, high, confidence>=exact, none
    sarif-file: 'timebomb.sarif'
    post-comment: 'true'
```

Artifacts produced for CI integration include SARIF `2.1.0` with stable `partialFingerprints` (`sarif-file` output) and idempotent diff PR comments sanitized for Markdown limits; no remote upload or telemetry occurs inside `timebomb` itself.

## Configuration and Suppressions

Configure strictly validated `.timebomb.yml` keys ([.timebomb.example.yml](.timebomb.example.yml)): `version`, `repoRef`, `horizonDays`, `eolStaleDays`, `maxLineLength`, `respectGitignore`, `skipGenerated`, `envRules`, `limits`, `ignore` (segment-aware globs), `detectors` (`minConfidence`, `failOn`, `disabled`, `includeExperimental`), `declaredEdges` (`from`, `to` selectors `<type>:<path>[#<label>]`, `kind`), and `waivers` (`findingId` / `detectorId`, `reason`, `owner`, `until`). Inline comments (`// timebomb-ignore: <ID> reason="..." owner="..." until=YYYY-MM-DD`) and `--baseline <path>` suppress known items; expired waivers reactivate findings via `TB-WAIVER-EXPIRED`. **Not implemented in `0.x`:** executable custom rule plugins ([ADR 011](docs/decisions/011-plugin-policy-0x.md)) and inter-procedural AST call-graph extraction ([ADR 007](docs/decisions/007-parsing-and-module-reach.md)).

## Limitations and Known False-Positive Patterns

Line-based code detectors (`ADR 001`) can match illustrative dates inside code comments or prose snippets (`TB-DATE-001`), lines longer than `maxLineLength` (`20,000` chars) emit `LINE_TOO_LONG` without backtracking, encrypted keystores (`.p12`, `.pfx`, `.jks`) emit `UNSUPPORTED_CERT_CONTAINER`, module reach operates at file granularity without inferring cross-service HTTP calls unless modeled via `declaredEdges`, and Terraform/Pulumi/Bicep/Nix/Bazel emit `UNSUPPORTED_TECH_DETECTED`. See [docs/limitations.md](docs/limitations.md) and [docs/taxonomy.md](docs/taxonomy.md).

## FAQ

- **Does it run my code?** No (`EXEC-1`). Repositories are parsed statically without executing build scripts, git hooks, or scanned files.
- **Does it need network?** No (`NET-1`). EOL and Action deprecation data live in vendored snapshots (`packages/eol-data`).
- **Why is reach a "lower bound"?** Static imports cannot prove dynamic runtime dispatch (`import(var)`), so reported casualties are guaranteed at-or-below actual runtime blast radius, excluding the origin node.
- **Why "heuristic"?** Regex and line-based detectors or non-YAML path extractors cannot prove runtime semantics without full AST/execution ([ADR 001](docs/decisions/001-parser-architecture.md)).
- **How do I suppress a finding or opt a repo out of a published corpus?** Add a time-bounded waiver in `.timebomb.yml`, `--baseline`, or inline comment waiver. To opt out of any published corpus, follow [policies/TAKEDOWN.md](policies/TAKEDOWN.md) (_DRAFT — maintainer contact pending human setup_).

## Contributing, Security, and License

See [CONTRIBUTING.md](CONTRIBUTING.md) (detector rules live under [docs/rules/](docs/rules/TB-CERT-001.md)), [SECURITY.md](SECURITY.md), [SUPPORT.md](SUPPORT.md), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Licensed under the **Apache License 2.0** ([LICENSE](LICENSE)).
