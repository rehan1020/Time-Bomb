# ADR 005: `.gitignore` Handling Policy

- **Status**: Accepted
- **Date**: 2026-12-10
- **Phase**: R14 (Input Robustness)

## Context

Gitignored files often include build artifacts, local caches, or environment secrets (`.env`) that exist in a developer working directory but are absent from a fresh CI checkout. Conversely, analyzing `.gitignore` implicitly by default can cause local scans to differ from CI scans when untracked files or global/info exclude rules vary, and naive implementations often diverge from Git's negation/anchoring rules.

## Decision

1. **Default Off (`respectGitignore: false`)**: By default, Timebomb uses its deterministic built-in directory/file ignore globs (`node_modules`, `.git`, `.venv`, `venv`, `__pycache__`, `target`, `.gradle`, `.next`, `.nuxt`, `coverage`, `.cache`, `site-packages`, `.terraform`, `Pods`, `dist`, `build`, `*.min.js`, `*.bundle.js`, etc.) plus `.timebomb.yml` `ignore` entries. This guarantees consistent scans across local clones and CI checkouts for tracked content.
2. **Opt-In Mode (`respectGitignore: true` / `--respect-gitignore`)**: When explicitly enabled and a `.git` file or directory exists at the repository root, the walker parses the root `.gitignore` using an in-repo Git-compatible matcher (`matchesGitignore`) supporting `#` comments, `!` negation, `/` root anchoring, trailing `/` directory-only rules, `**` wildcards, and escaped characters.
3. **Never Execute `.git/config`**: Timebomb never invokes `git` or parses `.git/config` hooks/filters/core.excludesfile during walking (`SEC-2`).

## Consequences

- Deterministic default behavior across developer laptops and fresh CI runners.
- Full conformance-tested opt-in `.gitignore` support when requested.
