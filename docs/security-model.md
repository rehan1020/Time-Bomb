# Timebomb Security Model

Timebomb is designed to scan untrusted repositories safely in local terminals, automated CI runners, and isolated containers.

## 1. Non-Execution & Network Isolation (`EXEC-1`, `NET-1`, `SEC-2`)

- **No Scanned Code Execution (`EXEC-1`)**: Scanned repository source files, configs, lockfiles, and workflows are never executed, `eval`'d, imported, or passed to build tools.
- **No Network Calls (`NET-1`)**: Zero network requests at scan time or in tests. Enforced across all packages via `test/network-guard.ts` and validated in CI inside an isolated Linux network namespace (`sudo unshare -n`).
- **Hardened Tool Invocation (`SEC-2`)**: The CLI and GitHub Action never run `git`, package managers, or shell commands against repo-controlled configuration (`GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, `-c protocol.ext.allow=never`; see [ADR 009](decisions/009-git-isolation-sec2.md)).
- **No Plugins in `0.x`**: Arbitrary third-party code plugins are disallowed ([ADR 011](decisions/011-plugin-policy-0x.md)).

## 2. Supply-Chain & Runtime Dependency Posture

Timebomb minimizes external supply-chain attack surface with **only two direct runtime npm dependencies** across all 13 publishable packages:

| Dependency | License | Justification & Resource Controls                                                                                                      | ADR                                             |
| ---------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `yaml`     | `ISC`   | Safe AST/position YAML parser with explicit node, depth, and alias expansion caps (`yaml-alias-budget`, zero custom tag instantiation) | [ADR 001](decisions/001-parser-architecture.md) |
| `zod`      | `MIT`   | Strict schema validation for reports (`1.0.0`–`1.7.0`), findings, edges, and YAML configs                                              | [Compatibility Policy](compatibility.md)        |

Additional supply-chain controls:

- `.npmrc` enforces `ignore-scripts=true` and `save-exact=true`; CI installs use `pnpm install --frozen-lockfile`.
- Licenses across installed packages are verified against an OSI allowlist (`scripts/check-supply-chain.mjs`) and documented in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
- Every publishable `@timebomb/*` package declares an explicit `"files": ["dist", "README.md", "LICENSE"]` whitelist and compiles with `sourceMap: false, declarationMap: false` so local machine paths never ship in tarballs.
- Deterministic CycloneDX 1.5 SBOM artifacts (`scripts/generate-sbom.mjs`) and npm provenance attestations (`id-token: write` in `.github/workflows/release.yml`) accompany releases.

## 3. Output Safety & Secret Protection (`SAFE-1`, `SEC-1`)

- **Redaction Before Every Sink (`SEC-1`)**: `@rehan-shashi/timebomb-redact` scrubs PEM private key blocks, OpenSSH keys, PKCS#8 keys, JWT bodies (exposing only header/claim names and numeric `exp`), and cloud/SaaS token patterns (`AWS`, `GitHub`, `Slack`, `Stripe`) into `[REDACTED:<kind>]` before emitting JSON, Markdown, SARIF, HTML, cards, logs, or corpus manifests.
- **Zero Telemetry**: Timebomb writes no metrics, analytics, or external beacons. See [Privacy Policy](../policies/PRIVACY.md).
- **Reporting Vulnerabilities**: See [SECURITY.md](../SECURITY.md) and [Security Report Runbook](runbooks/security-report.md).
