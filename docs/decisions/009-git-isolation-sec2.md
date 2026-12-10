# ADR 009: Untrusted PR Pipeline & Git Isolation Policy (SEC-2)

- **Status**: Accepted
- **Date**: 2026-12-10
- **Phase**: R21

## Context

Running CI workflows or GitHub Actions on pull requests from untrusted forks introduces two severe supply-chain/execution risks:

1. Checking out PR head code under `pull_request_target` or with write tokens exposes secrets/comment permissions to attacker-controlled repository files.
2. Invoking `git` against an untrusted repository checkout can trigger arbitrary execution via `.git/config` directives (`core.fsmonitor`, `core.hooksPath`, `diff.external`, `filter.*.clean/smudge`).

## Decision

1. **Two-workflow fork-safe PR pipeline**:
   - `pr-scan.yml` runs on `pull_request` with `permissions: { contents: read }` and zero write secrets/tokens. It runs the offline scanner on the base/head checkouts and uploads sanitized SARIF + Markdown diff artifacts.
   - `pr-comment.yml` runs on `workflow_run` from trusted base-branch workflow code with `permissions: { actions: read, pull-requests: write, security-events: write }`, never checking out untrusted PR head files, and posts the precomputed comment idempotently.
2. **Preferred base+head checkout separation**:
   Prefer two clean `actions/checkout` directories (`base/` and `head/`) scanned independently with zero `git` execution on scanned trees.
3. **Hardened `git` wrapper (`packages/action/src/git-safe.ts`)**:
   Any auxiliary `git` invocation MUST use `getHardenedGitArgs` (`-c core.hooksPath=/dev/null`, `-c core.fsmonitor=false`, `-c diff.external=`, `-c credential.helper=`, `-c protocol.ext.allow=never`) and `getHardenedGitEnv` (`GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_TERMINAL_PROMPT=0`), verified against an adversarial `.git/config` test (`hostile-gitconfig-not-executed`).
4. **Input & shell hygiene**:
   All GitHub Actions expressions (`${{ ... }}`) are passed through explicit `env:` bindings rather than direct interpolation inside `run:` shell commands.

## Risks

- Forks requiring custom `pull_request_target` immediate inline comments without `workflow_run` latency must wait ~10-30s for the trusted `workflow_run` commenter job; artifact-split guarantees fork secret isolation.
