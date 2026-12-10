# Troubleshooting and Diagnostics Guide

## Exit Codes (`COMPAT-1`)

| Exit Code | Meaning                                                                                                      | Resolution                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`       | Success (no matching failure under `--fail-on`)                                                              | No action needed.                                                                                                                                               |
| `1`       | `--fail-on` policy gate matched active findings                                                              | Inspect the emitted findings, fix expired assets, or apply a justified time-bounded waiver in `.timebomb.yml`.                                                  |
| `2`       | Usage error, invalid `.timebomb.yml`, bad `--now`, invalid waiver, or writing output inside the scanned repo | Check the printed `TBE-2xxx` error with `file:line:col`, verify `.timebomb.yml`, or write `-o` outside the scanned directory (or pass `--allow-write-in-repo`). |
| `3`       | Internal error (`TBE-3xxx`)                                                                                  | Re-run with `--debug` to inspect internal stack trace (sanitized) and file a bug report.                                                                        |
| `4`       | Outer wall-clock watchdog aborted (`TBE-0004`)                                                               | Increase `--watchdog-ms` (default `300000`) or disable with `--watchdog-ms 0`. Partial reports are never committed.                                             |
| `5`       | Incomplete scan with `--fail-on-incomplete`                                                                  | Check `incompleteReasons` and `diagnostics` in the report (e.g., `MAX_FILES` or graph truncation cap hit).                                                      |

## Error Codes (`TBE-*`)

- `TBE-2001`: Malformed YAML syntax or duplicate keys in `.timebomb.yml`.
- `TBE-2002`: Unknown top-level or nested configuration key (strict schema).
- `TBE-2003`: Invalid field type or range (e.g. negative `maxLineLength`, invalid `horizon`).
- `TBE-2004`: Waiver missing required fields (`id`, `reason`, `owner`, or valid ISO `expires`).
- `TBE-2005`: Invalid CLI `--fail-on` grammar or unrecognized `--now` timestamp format.
- `TBE-0004`: Watchdog timeout kill-switch triggered before completion.

## Common Scan Diagnostics

| Code                                                            | Meaning                                                                                        | How to Address                                                                                |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `LINE_TOO_LONG`                                                 | Line exceeded `maxLineLength` (default `20,000` chars) and was skipped by line-based detectors | Expected on minified bundles (`*.min.js`); structured YAML/JSON/X.509 parsers are unaffected. |
| `UNSUPPORTED_CERT_CONTAINER`                                    | Binary keystore (`.p12`, `.pfx`, `.jks`, `.keystore`) detected                                 | Convert public cert chain to PEM/DER so `TB-CERT-001` can inspect validity dates offline.     |
| `UNSUPPORTED_TECH_DETECTED`                                     | Terraform/Pulumi/Bicep/Nix/Bazel files present (not modeled in topology graph)                 | Add `declaredEdges` in `.timebomb.yml` if critical resources depend on modeled services.      |
| `DECLARED_EDGE_UNRESOLVED`                                      | Selector in `declaredEdges` matched zero extracted nodes                                       | Verify `<type>:<repo-relative-path>[#<label>]` against graph node IDs.                        |
| `SYMLINK_OUTSIDE_ROOT` / `BINARY_SKIPPED` / `SIZE_CAP_EXCEEDED` | Safety boundary skipped an unsafe or non-text file                                             | Normal protective behavior; inspect `diagnostics` in JSON/Markdown/SARIF.                     |
